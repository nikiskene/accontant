import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ready,reply,transactionRecord,verifyApple } from '../_shared/samly-apple.ts';
Deno.serve(async req=>{
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 if(!ready())return reply({error:'Apple notifications are not configured'},503);
 try{
  if(Number(req.headers.get('content-length')||0)>100000)return reply({error:'Request too large'},413);
  const {signedPayload}=await req.json();if(typeof signedPayload!=='string'||signedPayload.length>90000)return reply({error:'Invalid notification'},400);
  const apple=await verifyApple(signedPayload,true);const notification=apple.decoded as any;
  if(notification.notificationType==='TEST')return reply({received:true});
  if(!notification.data?.signedTransactionInfo)return reply({received:true});
  const tx=await apple.verifier.verifyAndDecodeTransaction(notification.data.signedTransactionInfo);
  const record=transactionRecord(tx,apple.environment);
  const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const {error}=await admin.rpc('record_samly_apple_entitlement',{...record,p_allow_create:false});if(error)throw error;
  return reply({received:true});
 }catch(error){console.error('Samly Apple notification rejected',error instanceof Error?error.name:'Error');return reply({error:'Notification could not be verified'},503);}
});
