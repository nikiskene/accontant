import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { productID,ready,reply,transactionRecord,verifyApple } from '../_shared/samly-apple.ts';
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return reply({});if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const authorization=req.headers.get('authorization')||'';
  if(!authorization.startsWith('Bearer '))return reply({error:'Sign in required'},401);
  const auth=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}}});
  const {data:{user},error:authError}=await auth.auth.getUser();if(authError||!user)return reply({error:'Sign in again to check your plan.'},401);
  if(Number(req.headers.get('content-length')||0)>25000)return reply({error:'Request too large'},413);
  const body=await req.json();
  if(body.action==='delete-account'){const {data,error}=await auth.rpc('request_samly_account_deletion');if(error)return reply({error:'Account deletion is not configured yet. Contact admin@iacy.com.'},503);return reply(data);}
  const {data:plan,error:planError}=await auth.rpc('samly_native_plan_status');
  if(planError)return reply({error:'Your plan could not be checked. Try again shortly.'},503);
  if(!plan)return reply({error:'Finish setting up your Samly company before choosing a plan.'},409);
  if(body.action==='status')return reply({...plan,ready:ready(),productId:productID});
  if(body.action!=='verify'||typeof body.signedTransaction!=='string'||body.signedTransaction.length>20000)return reply({error:'Invalid purchase request'},400);
  if(!ready())return reply({error:'The Apple upgrade is not configured yet. You can continue free.'},503);
  const apple=await verifyApple(body.signedTransaction);
  const record=transactionRecord(apple.decoded,apple.environment);
  if(record.p_account_id!==plan.accountId.toLowerCase())return reply({error:'This purchase belongs to another Samly account.'},403);
  const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const {error}=await admin.rpc('record_samly_apple_entitlement',{...record,p_allow_create:true});if(error)throw error;
  const {data:updated,error:refreshError}=await auth.rpc('samly_native_plan_status');if(refreshError)throw refreshError;
  return reply({...updated,ready:true,environment:apple.environment});
 }catch(error){console.error('Samly Apple verification failed',error instanceof Error?error.name:'Error');return reply({error:'Could not verify the purchase with Apple. Please retry or restore purchases.'},503);}
});
