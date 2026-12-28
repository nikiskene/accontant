import {createClient} from 'npm:@supabase/supabase-js@2';
import {cleanupReceiptFiles} from '../_shared/receipt-file-cleanup.ts';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json'}});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});if(req.method!=='POST')return json({error:'POST required'},405);
 try{
  const auth=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')||''}}});
  const {data:{user},error}=await auth.auth.getUser();if(error||!user)return json({error:'Sign in before deleting a receipt'},401);
  const {id,revision}=await req.json();if(typeof id!=='string'||!Number.isInteger(revision)||revision<0)return json({error:'Receipt ID and current revision required'},400);
  const removed=await auth.rpc('delete_unbooked_receipt',{p_id:id,p_revision:revision});if(removed.error)return json({error:removed.error.message},400);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try{return json({deleted:true,cleanup_pending:await cleanupReceiptFiles(db,id,user.id)});}
  catch{return json({deleted:true,cleanup_pending:true});}
 }catch(error){return json({error:error instanceof Error?error.message:'Receipt could not be deleted'},500);}
});
