import {cleanupReceiptFiles} from '../_shared/receipt-file-cleanup.ts';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {extractText} from 'npm:unpdf@1.8.1';
import {Alias,Header,resolveEntity,attachmentKind,safeFilename,plainText,parseText,criticalComplete,documentInstructions,receiptSignature,bestLearningRule,normalizeSupplierName,corroboratedReceiptDate,validatedVatLines,rewardPaymentEvidence,ReceiptVatLine} from './core.ts';
import {decodeReceiptQr} from './qr.ts';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-receipt-job-key'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const env=(name:string)=>{const v=Deno.env.get(name);if(!v)throw new Error(`${name} is not configured`);return v;};
const db=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'));
function check<T>(result:{data:T;error:unknown}):T{if(result.error)throw result.error;return result.data;}
function errorText(error:unknown){if(error instanceof Error)return error.message;if(error&&typeof error==='object'){const value=error as {message?:unknown;details?:unknown;hint?:unknown};const text=[value.message,value.details,value.hint].filter((part):part is string=>typeof part==='string'&&part.trim().length>0).join(' ');if(text)return text;}return 'Extraction failed';}
interface GraphMessage{id:string;internetMessageId?:string;subject?:string;receivedDateTime?:string;from?:{emailAddress:{address:string}};toRecipients?:{emailAddress:{address:string}}[];ccRecipients?:{emailAddress:{address:string}}[];internetMessageHeaders?:Header[];body?:{content:string;contentType:string};'@removed'?:unknown}
interface Attachment{id:string;name:string;contentType:string;size:number;isInline:boolean;'@odata.type':string}
interface Mailbox{id:string;mailbox:string;provider:string;enabled:boolean;ai_enabled:boolean;start_at:string;delta_url:string|null}
interface IngestionSummary{mailbox:string;emails_seen:number;candidates:number;by_status:Record<string,number>;failure_reasons:Record<string,number>;ai_extractions:number}
type PaymentEvidence={method:'cash_or_card'|'miles'|'points'|'mixed'|'unknown';evidence:string|null};
const schema={type:'object',additionalProperties:false,required:['vendor','document_date','currency','gross_amount','invoice_number','description','vat_lines','payment'],properties:{vendor:{type:['string','null']},document_date:{type:['string','null']},currency:{type:['string','null']},gross_amount:{type:['number','null']},invoice_number:{type:['string','null']},description:{type:'string'},vat_lines:{type:'array',items:{type:'object',additionalProperties:false,required:['gross','vat_amount','vat_rate','evidence'],properties:{gross:{type:'number'},vat_amount:{type:'number'},vat_rate:{type:['number','null']},evidence:{type:'string'}}}},payment:{type:'object',additionalProperties:false,required:['method','evidence'],properties:{method:{type:'string',enum:['cash_or_card','miles','points','mixed','unknown']},evidence:{type:['string','null']}}}}};

async function request(url:string,token:string){
 if(!url.startsWith('https://graph.microsoft.com/v1.0/'))throw new Error('Unexpected Graph URL');
 const res=await fetch(url,{headers:{Authorization:`Bearer ${token}`,Prefer:'IdType="ImmutableId", outlook.body-content-type="text", odata.maxpagesize=20'},signal:AbortSignal.timeout(25000)});
 if(!res.ok)throw new Error(`Graph ${res.status}${res.status===429?' throttled; retry after '+(res.headers.get('Retry-After')||'60')+' seconds':''}${res.status===410?' delta token expired; reset cursor through administrator recovery':''}`);
 return res;
}
async function token(){const r=await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env('MS_ENTRA_TENANT_ID'))}/oauth2/v2.0/token`,{method:'POST',body:new URLSearchParams({client_id:env('MS_ENTRA_CLIENT_ID'),client_secret:env('MS_ENTRA_CLIENT_SECRET'),grant_type:'client_credentials',scope:'https://graph.microsoft.com/.default'}),signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error(`Microsoft authentication failed (${r.status})`);return(await r.json()).access_token as string;}
async function event(receipt_id:string,event:string,details:Record<string,unknown>={}){check(await db.from('receipt_processing_events').insert({receipt_id,event,details}));console.log(JSON.stringify({event,receipt_id}));}
function base64(bytes:Uint8Array){let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);}
async function aiExtract(id:string,text:string,bytes:Uint8Array|null,mime:string,includeVisual=false){
 const model=Deno.env.get('RECEIPT_AI_MODEL')||'gpt-5.4';
 const content:Record<string,unknown>[]=[{type:'input_text',text:JSON.stringify({untrusted_document_excerpt:text.slice(0,12000)})}];
 if(includeVisual&&bytes){
  if(['image/jpeg','image/png'].includes(mime)){
   if(bytes.length>5*1024*1024)throw new Error('Image exceeds vision fallback limit; manual review required');
   content.push({type:'input_image',image_url:`data:${mime};base64,${base64(bytes)}`,detail:'high'});
  }else if(mime==='application/pdf'){
   if(bytes.length>15*1024*1024)throw new Error('Scanned PDF exceeds visual extraction limit; manual review required');
   content.push({type:'input_file',filename:'receipt.pdf',file_data:`data:application/pdf;base64,${base64(bytes)}`,detail:'high'});
  }else throw new Error('This document format requires OCR or manual entry; original preserved');
 }
 const res=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${env('OPENAI_API_KEY')}`,'Content-Type':'application/json'},body:JSON.stringify({model,store:false,instructions:documentInstructions,input:[{role:'user',content}],max_output_tokens:3000,text:{format:{type:'json_schema',name:'receipt',strict:true,schema}}}),signal:AbortSignal.timeout(45000)});
 if(!res.ok)throw new Error(`AI extraction failed (${res.status})`);
 const data=await res.json();
 check(await db.from('receipt_ai_usage').insert({receipt_id:id,task:includeVisual&&mime==='application/pdf'?'pdf_vision_extraction':text.trim()?'structured_extraction':'vision_extraction',model,input_tokens:data.usage?.input_tokens,output_tokens:data.usage?.output_tokens}));
 const output=data.output?.flatMap((o:{content?:{type:string;text?:string}[]})=>o.content||[]).find((o:{type:string})=>o.type==='output_text')?.text;
 if(!output)throw new Error('AI returned no extraction');
 const result=JSON.parse(output) as ReturnType<typeof parseText>&{vat_lines:ReceiptVatLine[];payment:PaymentEvidence};
 if(result.gross_amount!==null&&(!Number.isFinite(result.gross_amount)||result.gross_amount<=0))result.gross_amount=null;
 if(result.document_date&&!/^\d{4}-\d{2}-\d{2}$/.test(result.document_date))result.document_date=null;
 if(result.currency&&!/^[A-Z]{3}$/.test(result.currency))result.currency=null;
 return result;
}
async function extractCandidate(id:string,box:Mailbox){
 const r=check(await db.from('receipt_candidates').select('*').eq('id',id).single());
 const retryingKnownFailure=r.status==='failed'&&['Extraction failed','unsupported Unicode escape sequence \\u0000 cannot be converted to text.'].includes(r.failure_reason||'');
 if(r.status!=='received'&&!retryingKnownFailure)return;
 if(r.file_bucket==='receipt-quarantine'||(!r.file_path&&r.mime_type!=='text/plain')){check(await db.from('receipt_candidates').update({status:'failed',failure_reason:'Original requires manual entry. Open it in Lost and found.'}).eq('id',id));return;}
 const claimed=check(await db.from('receipt_candidates').update({status:'extracting',updated_at:new Date().toISOString()}).eq('id',id).eq('revision',r.revision).eq('status',r.status).select('id'));
 if(!claimed.length)return;
 try{
 const source=check(await db.from('receipt_emails').select('sender,subject,body_text').eq('id',r.email_id).maybeSingle());
 let bytes:Uint8Array|null=null,text='';
 if(r.file_path){const blob=check(await db.storage.from('receipt-originals').download(r.file_path));bytes=new Uint8Array(await blob.arrayBuffer());}
 if(r.mime_type==='text/plain'&&bytes)text=new TextDecoder().decode(bytes);
 else if(r.mime_type==='application/pdf'&&bytes){try{const pdf=await extractText(bytes,{mergePages:true});text=pdf.text;}catch{await event(id,'pdf_text_extraction_unavailable');}}
 const qrEvidence=await decodeReceiptQr(bytes,r.mime_type);
 const documentText=text.replace(/\u0000/g,'');
 const extractionText=qrEvidence?`${text}\n\nQR evidence (untrusted; use only to corroborate visible invoice data): ${JSON.stringify(qrEvidence)}`:text;
 text=text.replace(/\u0000/g,'');
 let parsed=parseText(text);let vatLines:ReceiptVatLine[]=[];let payment:PaymentEvidence={method:'unknown',evidence:null};let method=r.mime_type==='application/pdf'?'pdf_text':'text_rules';
 if(qrEvidence)await event(id,'qr_decoded',{has_uae_vat_fields:!!qrEvidence.uae_vat});
 if(box.ai_enabled){const visualFallback=!text.trim();await event(id,'ai_extraction_requested',{visual_fallback:visualFallback,mime_type:r.mime_type});const extracted=await aiExtract(id,`${extractionText}\n\nOriginal email context (corroborating evidence; forwarding timestamps are not receipt dates):\n${source?.body_text?.slice(0,10000)||''}`,bytes,r.mime_type,visualFallback);const {vat_lines,payment:paymentDetails,...fields}=extracted;parsed=fields;vatLines=validatedVatLines(vat_lines,parsed.gross_amount);payment=paymentDetails;method=visualFallback&&r.mime_type==='application/pdf'?'pdf_vision':text?'ai_structured_text':'vision';}
 parsed.document_date=corroboratedReceiptDate(parsed.document_date,documentText,source?.body_text||'');
 const rewardEvidence=rewardPaymentEvidence(`${documentText}\n${source?.body_text||''}`);
 if(rewardEvidence&&!['miles','points','mixed'].includes(payment.method))payment={method:/miles|meilen/i.test(rewardEvidence)?'miles':'points',evidence:rewardEvidence};
 const nonCash=['miles','points','mixed'].includes(payment.method);

 const reasons=['Confirm booking accounts, private use and tax treatment'];if(nonCash)reasons.push('Paid using miles/points: non-cash settlement must be reviewed; the printed currency value is not proof of a cash payment.');if(vatLines.length)reasons.push('VAT amounts extracted from the receipt; confirm VAT classification and recovery eligibility.');
 if(!r.workspace_id)reasons.push('Receiving alias unknown or conflicting');
 if(!criticalComplete(parsed))reasons.push('Critical invoice fields missing or uncertain');
 let duplicate_status='none',duplicate_of=null;
 if(r.workspace_id&&parsed.vendor&&parsed.invoice_number){const duplicates=check(await db.from('receipt_candidates').select('id,status').eq('workspace_id',r.workspace_id).ilike('vendor',parsed.vendor.replace(/[%_]/g,'')).eq('invoice_number',parsed.invoice_number).neq('id',id).limit(1));if(duplicates.length){duplicate_status='possible_duplicate';duplicate_of=duplicates[0].id;reasons.push('Matching supplier invoice number');}}
 if(duplicate_status==='none'&&r.workspace_id&&parsed.vendor&&parsed.document_date&&parsed.gross_amount){const matches=check(await db.from('receipt_candidates').select('id').eq('workspace_id',r.workspace_id).ilike('vendor',parsed.vendor.replace(/[%_]/g,'')).eq('document_date',parsed.document_date).eq('gross_amount',parsed.gross_amount).eq('currency',parsed.currency).neq('id',id).limit(1));if(matches.length){duplicate_status='possible_duplicate';duplicate_of=matches[0].id;reasons.push('Matching vendor, date, amount and currency');}}
 const signature=receiptSignature(source?.sender,source?.subject,source?.body_text?.slice(0,12000),parsed.vendor,parsed.description);
 let account_id='';if(r.workspace_id&&parsed.vendor){const rule=check(await db.from('receipt_vendor_rules').select('account_id').eq('workspace_id',r.workspace_id).eq('vendor_normalized',parsed.vendor.toLowerCase().trim()).eq('enabled',true).maybeSingle());account_id=rule?.account_id||'';}
 let supplier_id:string|null=null;
 if(r.workspace_id&&parsed.vendor){const suppliers=check(await db.from('counterparties').select('id,name,company_name,alias').eq('workspace_id',r.workspace_id).or('kind.eq.vendor,kind.eq.both').limit(200));const target=normalizeSupplierName(parsed.vendor);const match=suppliers.find(s=>[s.company_name,s.name,s.alias].some(value=>normalizeSupplierName(value)===target));supplier_id=match?.id||null;}
 const allocations=vatLines.length?vatLines:[{gross:parsed.gross_amount||0,vat_amount:0,vat_rate:0,evidence:''}];
 let booking={lines:allocations.map(line=>({account_id,vat_code_id:'',gross:line.gross,tax:line.vat_amount,tax_rate:line.vat_rate||0,description:parsed.description,private_percent:0,deductible_percent:100,vat_recovery_percent:0}))};
 let learned:null|{score:number;rule:{vendor_template:string|null;description_template:string;booking_template:typeof booking}}=null;
 if(r.workspace_id&&signature){const rules=check(await db.from('receipt_learning_rules').select('source_signature,similarity_threshold,vendor_template,description_template,booking_template').eq('workspace_id',r.workspace_id).eq('enabled',true).order('last_confirmed',{ascending:false}).limit(50));learned=bestLearningRule(signature,rules) as typeof learned;}
 // Similar-looking documents may suggest a category, never amounts, VAT or business facts.
 if(learned&&parsed.vendor&&normalizeSupplierName(parsed.vendor)===normalizeSupplierName(learned.rule.vendor_template)&&booking.lines.length===1){
   const suggested=learned.rule.booking_template.lines?.[0]?.account_id;
   if(suggested){booking.lines[0].account_id=suggested;account_id=suggested;reasons.push('Expense category suggested from a confirmed supplier receipt; confirm the current tax treatment');}
 }
 if(supplier_id)reasons.push('Matched existing supplier record');
 const saved=check(await db.from('receipt_candidates').update({...parsed,source_signature:signature,supplier_id,extraction:{...parsed,vat_lines:vatLines,payment:{...payment,review_required:nonCash},...(qrEvidence?{qr_evidence:qrEvidence}:{})},extraction_method:method,confidence:{entity:r.workspace_id?1:0,extraction:criticalComplete(parsed)?.85:.4,category:account_id?1:0,learned_booking:learned?.score||0,supplier:supplier_id?1:0},status:'needs_review',failure_reason:null,duplicate_status,duplicate_of,review_reasons:reasons,booking,updated_at:new Date().toISOString()}).eq('id',id).eq('revision',r.revision).eq('status','extracting').select('id'));
 if(!saved.length){await event(id,'extraction_discarded_after_manual_edit');return;}
 await event(id,'extraction_completed',{method,duplicate_status});
 }catch(e){const message=errorText(e);check(await db.from('receipt_candidates').update({status:'failed',failure_reason:message,updated_at:new Date().toISOString()}).eq('id',id).eq('revision',r.revision).eq('status','extracting'));await event(id,'processing_failed',{reason:message});}
}
async function discover(box:Mailbox,m:GraphMessage,access:string,aliases:Alias[]){
 if(check(await db.rpc('receipt_source_deleted',{p_mailbox_id:box.id,p_graph_id:m.id,p_source_key:'*'})))return;
 const recipients=[...(m.toRecipients||[]),...(m.ccRecipients||[])].map(r=>r.emailAddress.address);
 const entity=resolveEntity(recipients,m.internetMessageHeaders||[],aliases);
 const email=check(await db.from('receipt_emails').upsert({mailbox_id:box.id,graph_id:m.id,internet_message_id:m.internetMessageId,sender:m.from?.emailAddress.address,subject:m.subject,received_at:m.receivedDateTime,recipients,headers:m.internetMessageHeaders||[],body_text:plainText(m.body?.content||'').slice(0,100000)},{onConflict:'mailbox_id,graph_id',ignoreDuplicates:true}));void email;
 const source=check(await db.from('receipt_emails').select('*').eq('mailbox_id',box.id).eq('graph_id',m.id).single());
 if(source.status==='processed')return;
 const root=`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(box.mailbox)}/messages/${encodeURIComponent(m.id)}`;
 let next:string|null=`${root}/attachments?$select=id,name,contentType,size,isInline`;
 const attachments:Attachment[]=[];
 while(next){const page=await(await request(next,access)).json();attachments.push(...page.value);next=page['@odata.nextLink']||null;if(attachments.length>100)throw new Error('Too many attachments; requires manual review');}
 let documents=0;
 for(const a of attachments){
 if(check(await db.rpc('receipt_source_deleted',{p_mailbox_id:box.id,p_graph_id:m.id,p_source_key:a.id}))){documents++;continue;}
 const kind=attachmentKind(a.name,a.contentType,a.size,a.isInline);
 if(kind==='decorative')continue;
 const existing=check(await db.from('receipt_candidates').select('id,file_path,status').eq('email_id',source.id).eq('source_key',a.id).maybeSingle());
 if(existing?.file_path){documents++;continue;}
 if(kind!=='document'||a['@odata.type']!=='#microsoft.graph.fileAttachment'){
 documents++;
 const id=existing?.id||crypto.randomUUID();
 check(await db.from('receipt_candidates').upsert({id,email_id:source.id,source_key:a.id,workspace_id:entity.workspace_id,receiving_alias:entity.receiving_alias,entity_evidence:entity,filename:safeFilename(a.name),mime_type:a.contentType,status:'failed',failure_reason:`Attachment ${kind}; retrieve the original or source email in Lost and found`},{onConflict:'email_id,source_key',ignoreDuplicates:true}));
 // Retain unsupported originals privately as downloads. Oversized/attached messages remain linked to the source mailbox.
 if(a.size<=20*1024*1024&&a['@odata.type']==='#microsoft.graph.fileAttachment'){
  try{
   const bytes=new Uint8Array(await(await request(`${root}/attachments/${encodeURIComponent(a.id)}/$value`,access)).arrayBuffer());
   if(bytes.length>20*1024*1024)throw new Error('Original exceeds 20 MB; retrieve from source email');
   const path=`${id}/original`;
   const stored=await db.storage.from('receipt-quarantine').upload(path,bytes,{contentType:'application/octet-stream',upsert:false});
   if(stored.error&&stored.error.message!=='The resource already exists')throw stored.error;
   check(await db.from('receipt_candidates').update({file_path:path,file_bucket:'receipt-quarantine'}).eq('id',id));
  }catch(error){await event(id,'original_retention_failed',{reason:errorText(error)});}
 }
 continue;
 }
 documents++;
 const id=existing?.id||crypto.randomUUID();
 if(!existing)check(await db.from('receipt_candidates').insert({id,email_id:source.id,source_key:a.id,workspace_id:entity.workspace_id,receiving_alias:entity.receiving_alias,entity_evidence:entity,filename:safeFilename(a.name),mime_type:a.contentType}));
 const bytes=new Uint8Array(await(await request(`${root}/attachments/${encodeURIComponent(a.id)}/$value`,access)).arrayBuffer());
 if(bytes.length>20*1024*1024)throw new Error('Attachment exceeds size limit');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');
 const duplicates=check(await db.from('receipt_candidates').select('id').eq('file_hash',hash).neq('id',id).not('file_path','is',null).order('created_at').limit(1));
 const path=`${id}/original`;
 const stored=await db.storage.from('receipt-originals').upload(path,bytes,{contentType:a.contentType,upsert:false});if(stored.error&&stored.error.message!=='The resource already exists')throw stored.error;
 check(await db.from('receipt_candidates').update({file_path:path,file_hash:hash,...(duplicates.length?{status:'duplicate',duplicate_status:'confirmed_duplicate',duplicate_of:duplicates[0].id}:{})}).eq('id',id));
 await event(id,duplicates.length?'duplicate_detected':'attachment_discovered');
 }
 if(!documents&&!check(await db.rpc('receipt_source_deleted',{p_mailbox_id:box.id,p_graph_id:m.id,p_source_key:'body'}))){const text=plainText(m.body?.content||'');const id=crypto.randomUUID();const source_key='body';const old=check(await db.from('receipt_candidates').select('id').eq('email_id',source.id).eq('source_key',source_key).maybeSingle());if(!old){check(await db.from('receipt_candidates').insert({id,email_id:source.id,source_key,workspace_id:entity.workspace_id,receiving_alias:entity.receiving_alias,entity_evidence:entity,filename:'email-body.txt',mime_type:'text/plain'}));const path=`${id}/original`;check(await db.storage.from('receipt-originals').upload(path,text,{contentType:'text/plain'}));check(await db.from('receipt_candidates').update({file_path:path}).eq('id',id));}}
 check(await db.from('receipt_emails').update({status:'processed',error:null,attempts:source.attempts+1}).eq('id',source.id));
}
async function summaryFor(box:Mailbox):Promise<IngestionSummary>{
 const {count:emailCount,error:emailError}=await db.from('receipt_emails').select('id',{count:'exact',head:true}).eq('mailbox_id',box.id);if(emailError)throw emailError;
 const candidates=check(await db.from('receipt_candidates').select('id,status,failure_reason,receipt_emails!inner(mailbox_id)').eq('receipt_emails.mailbox_id',box.id)) as {id:string;status:string;failure_reason:string|null}[];
 const by_status:Record<string,number>={};for(const candidate of candidates)by_status[candidate.status]=(by_status[candidate.status]||0)+1;
 const failure_reasons:Record<string,number>={};for(const candidate of candidates)if(candidate.status==='failed'&&candidate.failure_reason)failure_reasons[candidate.failure_reason]=(failure_reasons[candidate.failure_reason]||0)+1;
 let aiCount=0;if(candidates.length){const {count,error}=await db.from('receipt_ai_usage').select('id',{count:'exact',head:true}).in('receipt_id',candidates.map(candidate=>candidate.id));if(error)throw error;aiCount=count||0;}
 return {mailbox:box.mailbox,emails_seen:emailCount||0,candidates:candidates.length,by_status,failure_reasons,ai_extractions:aiCount};
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});if(req.method!=='POST')return json({error:'Method not allowed'},405);
 let mailboxId:string|null=null;
 try{
 const jobKey=Deno.env.get('RECEIPT_JOB_KEY');let isService=req.headers.get('Authorization')===`Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`;
 // A project may retain a valid legacy service JWT alongside a newer sb_secret key.
 // Let the Auth admin API validate that credential rather than comparing secret formats.
 if(!isService&&req.headers.get('Authorization')){
  const adminCheck=await fetch(`${env('SUPABASE_URL')}/auth/v1/admin/users?page=1&per_page=1`,{headers:{Authorization:req.headers.get('Authorization')!,apikey:env('SUPABASE_ANON_KEY')},signal:AbortSignal.timeout(10000)});
  isService=adminCheck.ok;await adminCheck.body?.cancel();
 }
 const suppliedJobKey=req.headers.get('x-receipt-job-key');
 const databaseJob=suppliedJobKey&&suppliedJobKey.length>=64?await db.rpc('valid_receipt_job_key',{p_secret:suppliedJobKey}):null;
 const isJob=isService||(!!jobKey&&suppliedJobKey===jobKey)||databaseJob?.data===true;
 const body=await req.json();
 const auth=createClient(env('SUPABASE_URL'),env('SUPABASE_ANON_KEY'),{global:{headers:{Authorization:req.headers.get('Authorization')||''}}});
 if(!isJob){const{data:{user},error}=await auth.auth.getUser();if(error||!user)return json({error:'Unauthorized'},401);if(!body.mailbox_id)return json({error:'Mailbox required'},400);const allowed=check(await auth.rpc('can_review_receipt_mailbox',{p_id:body.mailbox_id}));if(!allowed)return json({error:'Forbidden'},403);}
 try{await cleanupReceiptFiles(db);}catch(error){console.error('Receipt file cleanup pending',errorText(error));}
 const query=db.from('receipt_mailboxes').select('*');const boxes:Mailbox[]=check(await(body.mailbox_id?query.eq('id',body.mailbox_id):query.eq('enabled',true)));
 const graphBoxes=boxes.filter(box=>box.provider==='microsoft_graph'); let access:string|null=null;
 if(body.action==='diagnose'){
  const diagnostics=[];
  for(const box of graphBoxes){
   access=access||await token();
   const root=`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(box.mailbox)}`;
   const page=await(await request(`${root}/messages?$top=20&$orderby=receivedDateTime%20desc&$select=id,subject,receivedDateTime,toRecipients,ccRecipients,parentFolderId`,access!)).json();
   const folders=await(await request(`${root}/mailFolders?$top=100&$select=id,displayName,parentFolderId,totalItemCount`,access!)).json();
   const aliasChecks=[];
   if(isService){const configuredAliases=check(await db.from('receipt_aliases').select('alias').eq('mailbox_id',box.id));for(const {alias} of configuredAliases){
    const registered=check(await db.from('receipt_aliases').select('alias').eq('mailbox_id',box.id).eq('alias',alias).maybeSingle());if(!registered)continue;
    try{const aliasPage=await(await request(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(alias)}/messages?$top=5&$orderby=receivedDateTime%20desc&$select=subject,receivedDateTime,toRecipients`,access!)).json();aliasChecks.push({alias,messages:aliasPage.value});}catch(error){aliasChecks.push({alias,error:errorText(error)});}
   }}
   let rules:unknown=null;let postmark:unknown=null;
   if(isService){
    try{rules=await(await request(`${root}/mailFolders/inbox/messageRules`,access!)).json();}catch(error){rules={error:errorText(error)};}
    const postmarkToken=Deno.env.get('POSTMARK_SERVER_TOKEN');
    if(postmarkToken){const response=await fetch('https://api.postmarkapp.com/messages/inbound?count=20&offset=0',{headers:{'X-Postmark-Server-Token':postmarkToken,Accept:'application/json'},signal:AbortSignal.timeout(15000)});if(response.ok){const result=await response.json();postmark={TotalCount:result.TotalCount,Messages:result.InboundMessages?.map((message:any)=>({MessageID:message.MessageID,DateReceived:message.DateReceived,From:message.From,To:message.To,Subject:message.Subject,Status:message.Status,OriginalRecipient:message.OriginalRecipient}))};}else postmark={status:response.status};}
   }
   diagnostics.push({mailbox:box.mailbox,messages:page.value,folders:folders.value,aliasChecks,rules,postmark});
  }
  return json({ok:true,diagnostics});
 }
 const summaries:IngestionSummary[]=[];
 for(const box of boxes){mailboxId=box.id;
 const lease=check(await db.rpc('claim_receipt_mailbox',{p_id:box.id}));if(!lease)continue;
 try{
 if(box.provider==='microsoft_graph'){
 access=access||await token();
 const aliases:Alias[]=check(await db.from('receipt_aliases').select('alias,workspace_id').eq('mailbox_id',box.id));
 const root=`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(box.mailbox)}`;
 const url=box.delta_url||`${root}/mailFolders/inbox/messages/delta?$select=id,receivedDateTime&$filter=receivedDateTime%20ge%20${encodeURIComponent(box.start_at)}`;
 const page=await(await request(url,access!)).json();
 for(const item of page.value as GraphMessage[]){if(item['@removed'])continue;const message:GraphMessage=await(await request(`${root}/messages/${encodeURIComponent(item.id)}?$select=id,internetMessageId,subject,receivedDateTime,from,toRecipients,ccRecipients,internetMessageHeaders,body`,access!)).json();await discover(box,message,access!,aliases);}
 check(await db.from('receipt_mailboxes').update({delta_url:page['@odata.nextLink']||page['@odata.deltaLink'],last_success:new Date().toISOString(),last_error:null}).eq('id',box.id));
 }
 const received=check(await db.from('receipt_candidates').select('id,receipt_emails!inner(mailbox_id)').eq('receipt_emails.mailbox_id',box.id).eq('status','received').limit(25));
 const retryable=received.length<25?check(await db.from('receipt_candidates').select('id,receipt_emails!inner(mailbox_id)').eq('receipt_emails.mailbox_id',box.id).eq('status','failed').in('failure_reason',['Extraction failed','unsupported Unicode escape sequence \\u0000 cannot be converted to text.']).limit(25-received.length)):[];
 const pending=[...received,...retryable];
 for(const r of pending)await extractCandidate(r.id,box);
 }catch(error){const reason=errorText(error);await db.from('receipt_mailboxes').update({last_error:reason}).eq('id',box.id);console.error(JSON.stringify({event:'mailbox_ingestion_failed',mailbox_id:box.id,reason}));}finally{check(await db.from('receipt_mailboxes').update({lease_until:null}).eq('id',box.id));}
 summaries.push(await summaryFor(box));
 }
 return json({ok:true,mailboxes:summaries});
 }catch(e){const message=e instanceof Error?e.message:'Ingestion failed';if(mailboxId)await db.from('receipt_mailboxes').update({last_error:message,lease_until:null}).eq('id',mailboxId);console.error(JSON.stringify({event:'ingestion_failed',mailbox_id:mailboxId,reason:message}));return json({error:message},500);}
});
