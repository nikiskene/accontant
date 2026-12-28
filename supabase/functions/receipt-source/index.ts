import {createClient} from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const env=(key:string)=>{const value=Deno.env.get(key);if(!value)throw new Error(`${key} is not configured`);return value;};
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 try{
  const auth=createClient(env('SUPABASE_URL'),env('SUPABASE_ANON_KEY'),{global:{headers:{Authorization:req.headers.get('Authorization')||''}}});
  const {data:{user},error:authError}=await auth.auth.getUser();
  if(authError||!user)return json({error:'Unauthorized'},401);
  const {id,action='original'}=await req.json();
  if(typeof id!=='string'||!['original','email','preview'].includes(action))return json({error:'Receipt and source action required'},400);
  const access=await auth.rpc('can_read_receipt',{p_id:id});
  if(access.error||!access.data)return json({error:'Receipt not accessible'},403);
  const db=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'));
  const {data:receipt,error}=await db.from('receipt_candidates').select('id,email_id,source_key,file_path,file_bucket,filename,revision').eq('id',id).single();
  if(error)throw error;
  const signed=async(path:string,bucket:string)=>{
   const {data,error}=await db.storage.from(bucket).createSignedUrl(path,120,action==='preview'?{}:{download:receipt.filename||'receipt-original'});
   if(error)throw error;return json({url:data.signedUrl,filename:receipt.filename});
  };
  if((action==='original'||action==='preview')&&receipt.file_path)return await signed(receipt.file_path,receipt.file_bucket);
  if(!receipt.email_id)return json({error:'No source email. Open the saved receipt or enter its details manually.'},404);
  const {data:email,error:emailError}=await db.from('receipt_emails').select('mailbox_id,graph_id').eq('id',receipt.email_id).single();
  if(emailError)throw emailError;
  const {data:mailbox,error:boxError}=await db.from('receipt_mailboxes').select('mailbox,provider').eq('id',email.mailbox_id).single();
  if(boxError)throw boxError;
  if(action==='preview'&&receipt.source_key==='body'){
   const allowed=await auth.rpc('can_review_receipt_mailbox',{p_id:email.mailbox_id});
   if(allowed.error||!allowed.data)return json({error:'Mailbox review access required to preview the source email'},403);
   const body=await db.from('receipt_emails').select('body_text,subject').eq('id',receipt.email_id).single();
   if(body.error)throw body.error;
   return json({text:(body.data.body_text||'').slice(0,200000),filename:body.data.subject||'Source email'});
  }
  if(mailbox.provider!=='microsoft_graph')return json({error:'Open the original in your receiving mailbox or enter its details manually.'},409);
  const tokenRes=await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env('MS_ENTRA_TENANT_ID'))}/oauth2/v2.0/token`,{method:'POST',body:new URLSearchParams({client_id:env('MS_ENTRA_CLIENT_ID'),client_secret:env('MS_ENTRA_CLIENT_SECRET'),grant_type:'client_credentials',scope:'https://graph.microsoft.com/.default'}),signal:AbortSignal.timeout(20000)});
  if(!tokenRes.ok)throw new Error(`Microsoft authentication failed (${tokenRes.status})`);
  const token=(await tokenRes.json()).access_token;
  const root=`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox.mailbox)}/messages/${encodeURIComponent(email.graph_id)}`;
  const graph=async(url:string)=>{const response=await fetch(url,{headers:{Authorization:`Bearer ${token}`,Prefer:'IdType="ImmutableId"'},signal:AbortSignal.timeout(25000)});if(!response.ok)throw new Error(`Source mailbox returned ${response.status}. The receipt remains in Lost and found for manual resolution.`);return response;};
  if(action==='email'){
   const emailAccess=await auth.rpc('can_review_receipt_mailbox',{p_id:email.mailbox_id});
   if(emailAccess.error||!emailAccess.data)return json({error:'Mailbox review access required to open the full source email'},403);
   const {webLink}=await(await graph(`${root}?$select=webLink`)).json();
   if(typeof webLink!=='string'||!/^https:\/\/(outlook\.office(365)?\.com|outlook\.live\.com)\//i.test(webLink))throw new Error('No supported source email link available');
   return json({url:webLink});
  }
  if(receipt.source_key==='body')return json({error:'Use Open source email for this email-body receipt'},409);
  const attachmentUrl=`${root}/attachments/${encodeURIComponent(receipt.source_key)}`;
  const metadata=await(await graph(`${attachmentUrl}?$select=id,name,size`)).json();
  if(metadata['@odata.type']!=='#microsoft.graph.fileAttachment')return json({error:'This is an attached message or external item. Use Open source email to retrieve it.'},409);
  if(metadata.size>20*1024*1024)return json({error:'This original exceeds 20 MB. Use Open source email to retrieve it.'},413);
  const bytes=new Uint8Array(await(await graph(`${attachmentUrl}/$value`)).arrayBuffer());
  if(bytes.length>20*1024*1024)return json({error:'Original exceeds 20 MB. Use Open source email.'},413);
  const path=`${receipt.id}/${crypto.randomUUID()}/original`;
  const upload=await db.storage.from('receipt-quarantine').upload(path,bytes,{contentType:'application/octet-stream'});
  if(upload.error)throw upload.error;
  const update=await db.from('receipt_candidates').update({file_path:path,file_bucket:'receipt-quarantine'}).eq('id',receipt.id).eq('revision',receipt.revision).is('file_path',null).select('id');
  if(update.error||!update.data?.length){await db.storage.from('receipt-quarantine').remove([path]);throw new Error('Receipt changed. Reopen it before downloading the original.');}
  const event=await db.from('receipt_processing_events').insert({receipt_id:id,event:'original_recovered',details:{bucket:'receipt-quarantine'}});
  if(event.error)throw event.error;
  return await signed(path,'receipt-quarantine');
 }catch(error){return json({error:error instanceof Error?error.message:'Could not retrieve the source. It remains available for manual resolution.'},500);}
});
