import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const w1='00000000-0000-0000-0000-000000000001',w2='00000000-0000-0000-0000-000000000002';
const user='00000000-0000-0000-0000-000000000010',customer='00000000-0000-0000-0000-000000000020',invoice='00000000-0000-0000-0000-000000000030';
async function database(){
 const db=new PGlite();
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create table workspaces(id uuid primary key,country text,legal_name text,vat_trn text,ct_trn text);
 create table accounts(id uuid primary key,workspace_id uuid,is_active boolean,type text,code text,name text);create table vat_codes(id uuid primary key,workspace_id uuid,category text,applies_to text);
 create table counterparties(id uuid primary key,workspace_id uuid,name text,kind text);
 create table bank_transactions(id uuid primary key);
 create table transactions(id uuid primary key);create table cost_centers(id uuid primary key);create table attachments(id uuid primary key);
 create table audit_events(id uuid default gen_random_uuid(),workspace_id uuid,entity_type text,entity_id uuid,action text,created_by uuid,details jsonb);
 create function is_workspace_member(w uuid) returns boolean language sql stable as $$select auth.uid()='${user}'::uuid and w='${w1}'::uuid$$;
 create function can_write(w uuid) returns boolean language sql stable as $$select is_workspace_member(w)$$;
 create function can_admin(w uuid) returns boolean language sql stable as $$select is_workspace_member(w)$$;
 create function samly_assert_free_setup_capacity(w uuid,t text) returns void language sql as $$select$$;
 insert into auth.users values('${user}');
 insert into workspaces values('${w1}','AE','Seller LLC','100123456700003',null),('${w2}','AE','Other LLC',null,null);
 insert into counterparties values('${customer}','${w1}','Buyer LLC','both');
 select set_config('test.user','${user}',false);
 `);
 for(const name of ['011_add_commercial_documents.sql','012_add_quote_invoice_workflow.sql','014_add_company_legal_profiles.sql','016_add_supplier_invoices.sql','085_add_uae_einvoicing_preparation.sql','086_fix_credit_note_issuance.sql','087_add_einvoice_queue_and_inbox_review.sql','089_add_docflow_sandbox_setup.sql','090_recognize_docflow_validation_evidence.sql','091_distinguish_confirmed_non_vat_status.sql']) await db.exec(await readFile(new URL(`../supabase/manual/${name}`,import.meta.url),'utf8'));
 await db.exec(`update company_legal_profiles set address_line_1='One street',city='Dubai';insert into sales_documents(id,workspace_id,document_type,document_number,customer_id,issue_date,currency,status,subtotal,tax_total,total) values('${invoice}','${w1}','invoice','INV-1','${customer}','2026-10-28','AED','draft',100,5,105);insert into sales_document_lines(workspace_id,document_id,line_no,description,quantity,unit_price,net_amount,vat_amount,gross_amount) values('${w1}','${invoice}',1,'Service',1,100,100,5,105);grant usage on schema public,auth to authenticated;`);
 return db;
}
test('preparation migration and context enforce company access and cannot activate',async()=>{
 const db=await database();try {
 await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,JSON.stringify({vat_registered:true,tin:'1001234567',revenue_band:'below_50m',mode:'production'})]);
 const settings=(await db.query('select mode,target_date from einvoice_settings')).rows[0];assert.equal(settings.mode,'preparation');assert.equal(settings.target_date,null);
 await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,JSON.stringify({target_date:'2027-01-01'})]);
 assert.equal((await db.query("select target_date::text as date from einvoice_settings")).rows[0].date,'2027-01-01');
 const c=(await db.query('select einvoice_preparation_context($1) as c',[invoice])).rows[0].c;assert.equal(c.workspace.id,w1);assert.equal(c.lines.length,1);
 await assert.rejects(db.query('select save_einvoice_settings($1,$2::jsonb)',[w2,'{}']),/Not authorized/);
 await db.exec("select set_config('test.user','',false)");
 await assert.rejects(db.query('select einvoice_preparation_context($1)',[invoice]),/Not authorized/);
 }finally{await db.close();}
});
test('RLS hides other companies and clients cannot forge submission receipts',async()=>{
 const db=await database();try{
 await db.exec(`insert into einvoice_settings(workspace_id)values('${w1}'),('${w2}');set role authenticated;`);
 const rows=(await db.query('select workspace_id from einvoice_settings')).rows;assert.deepEqual(rows,[{workspace_id:w1}]);
 await assert.rejects(db.exec(`insert into einvoice_submissions(workspace_id,document_id,environment,provider,idempotency_key,payload) values('${w1}','${invoice}','production','fake','fake','{}')`),/permission denied/);
 }finally{await db.close();}
});
test('credit notes issue, preserve original identity and prevent excess credits',async()=>{
 const db=await database();try{
 await assert.rejects(db.query('select create_credit_note($1,1,$2)',[invoice,'2026-10-28']),/Invoice not found/);
 await db.query('select issue_sales_document($1)',[invoice]);
 const original=(await db.query('select issuer_snapshot from sales_documents where id=$1',[invoice])).rows[0].issuer_snapshot;
 const id=(await db.query('select create_credit_note($1,0.5,$2) as id',[invoice,'2026-10-28'])).rows[0].id;
 await db.exec("update workspaces set legal_name='Changed Seller';");
 await db.query('select issue_sales_document($1)',[id]);
 const credit=(await db.query('select * from sales_documents where id=$1',[id])).rows[0];assert.equal(credit.status,'sent');assert.equal(Number(credit.total),-52.50);assert.deepEqual(credit.issuer_snapshot,original);
 await assert.rejects(db.query('select create_credit_note($1,0.6,$2)',[invoice,'2026-10-28']),/exceeds/);
 await db.query('select create_credit_note($1,0.5,$2)',[invoice,'2026-10-28']);
 await assert.rejects(db.query('select create_credit_note($1,0.1,$2)',[invoice,'2026-10-28']),/exceeds/);
 }finally{await db.close();}
});
test('production submission freezes invoice and lines while allowing payments',async()=>{
 const db=await database();try{
 await db.query('select issue_sales_document($1)',[invoice]);
 await assert.rejects(db.query("insert into einvoice_submissions(workspace_id,document_id,environment,provider,idempotency_key,payload)values($1,$2,'production','p','bad','{}')",[w2,invoice]),/mismatch/);
 await db.query("insert into einvoice_submissions(workspace_id,document_id,environment,provider,idempotency_key,payload)values($1,$2,'production','p','good','{}')",[w1,invoice]);
 await assert.rejects(db.query("update sales_documents set total=1 where id=$1",[invoice]),/credit note/);
 await assert.rejects(db.query("update sales_documents set status='void' where id=$1",[invoice]),/credit note/);
 await assert.rejects(db.query('delete from sales_document_lines where document_id=$1',[invoice]),/cannot be changed/);
 await assert.rejects(db.query("insert into sales_document_lines(workspace_id,document_id,line_no,description,unit_price,net_amount,gross_amount)values($1,$2,2,'extra',1,1,1)",[w1,invoice]),/Cannot add/);
 await assert.rejects(db.query('select save_einvoice_metadata($1,$2)',[invoice,'{}']),/immutable/);
 await db.query("update sales_documents set amount_paid=105,status='paid' where id=$1",[invoice]);
 assert.equal((await db.query('select status from sales_documents where id=$1',[invoice])).rows[0].status,'paid');
 }finally{await db.close();}
});
const expense='00000000-0000-0000-0000-000000000040';
const incomingPayload={documentType:'invoice',number:'SUP-1',currency:'AED',issueDate:'2026-10-28',lines:[{description:'Service',net:'100.00',tax:'5.00',gross:'105.00'}],totals:{net:'100.00',tax:'5.00',gross:'105.00'}};
async function incoming(db,delivery='delivery-1',payload=incomingPayload,environment='production'){
 return (await db.query("insert into einvoice_inbox(workspace_id,provider,environment,provider_document_id,payload,original_xml)values($1,'test',$2,$3,$4,'<Invoice/>') returning id",[w1,environment,delivery,JSON.stringify(payload)])).rows[0].id;
}
test('incoming review is atomic, creates a draft, and deduplicates redelivery',async()=>{
 const db=await database();try{
 await db.query("insert into accounts values($1,$2,true,'expense','6000','Services')",[expense,w1]);
 const id=await incoming(db);const coding=JSON.stringify([{account_id:expense}]);
 const bill=(await db.query('select import_reviewed_einvoice($1,$2,$3) as id',[id,customer,coding])).rows[0].id;
 const row=(await db.query('select status,total from supplier_invoices where id=$1',[bill])).rows[0];assert.equal(row.status,'draft');assert.equal(Number(row.total),105);
 const again=(await db.query('select import_reviewed_einvoice($1,$2,$3) as id',[id,customer,coding])).rows[0].id;assert.equal(again,bill);
 const redelivery=await incoming(db,'delivery-2');assert.equal((await db.query('select import_reviewed_einvoice($1,$2,$3) as id',[redelivery,customer,coding])).rows[0].id,bill);
 assert.equal((await db.query('select count(*)::int as n from supplier_invoice_lines')).rows[0].n,1);
 const different=await incoming(db,'different-lines',{...incomingPayload,lines:[{...incomingPayload.lines[0],description:'Different service'}]});
 await assert.rejects(db.query('select import_reviewed_einvoice($1,$2,$3)',[different,customer,coding]),/different lines/);
 await assert.rejects(db.query('update einvoice_inbox set supplier_invoice_id=null where id=$1',[id]),/immutable/);
 await assert.rejects(db.query("update einvoice_inbox set original_xml='changed' where id=$1",[id]),/immutable/);
 }finally{await db.close();}
});
test('incoming review rejects sandbox, cross-company coding and mismatched totals',async()=>{
 const db=await database();try{
 await db.query("insert into accounts values($1,$2,true,'expense','6000','Services')",[expense,w2]);
 const coding=JSON.stringify([{account_id:expense}]);const id=await incoming(db);
 await assert.rejects(db.query('select import_reviewed_einvoice($1,$2,$3)',[id,customer,coding]),/Invalid account/);
 await db.query('update accounts set workspace_id=$1',[w1]);
 const sandbox=await incoming(db,'sandbox',incomingPayload,'sandbox');await assert.rejects(db.query('select import_reviewed_einvoice($1,$2,$3)',[sandbox,customer,coding]),/Sandbox/);
 const bad=await incoming(db,'bad',{...incomingPayload,totals:{...incomingPayload.totals,gross:'106'}});await assert.rejects(db.query('select import_reviewed_einvoice($1,$2,$3)',[bad,customer,coding]),/totals/);
 assert.equal((await db.query('select count(*)::int as n from supplier_invoices')).rows[0].n,0);
 await db.exec("select set_config('test.user','',false)");await assert.rejects(db.query('select import_reviewed_einvoice($1,$2,$3)',[id,customer,coding]),/Not authorized/);
 }finally{await db.close();}
});
test('queue leases reject stale workers and require reconciliation after uncertainty',async()=>{
 const db=await database();try{
 const s=(await db.query("insert into einvoice_submissions(workspace_id,document_id,environment,provider,idempotency_key,payload)values($1,$2,'sandbox','test','queue-test','{}')returning id",[w1,invoice])).rows[0].id;
 await db.query('insert into einvoice_jobs(workspace_id,submission_id)values($1,$2)',[w1,s]);
 const first=(await db.query('select claim_einvoice_job() as value')).rows[0].value;assert.equal(first.must_reconcile,false);
 assert.equal((await db.query('select claim_einvoice_job() as value')).rows[0].value,null);
 await assert.rejects(db.query("select finish_einvoice_job($1,$2,'accepted')",[first.job.id,user]),/stale/);
 await db.query("select finish_einvoice_job($1,$2,'reconcile','Timeout')",[first.job.id,first.job.lease_token]);
 await db.exec("update einvoice_jobs set available_at=now()-interval '1 second'");
 const second=(await db.query('select claim_einvoice_job() as value')).rows[0].value;assert.equal(second.must_reconcile,true);assert.notEqual(first.job.lease_token,second.job.lease_token);
 await assert.rejects(db.query("select finish_einvoice_job($1,$2,'accepted')",[first.job.id,first.job.lease_token]),/stale/);
 await db.query("select finish_einvoice_job($1,$2,'accepted')",[second.job.id,second.job.lease_token]);
 await db.exec('set role authenticated');await assert.rejects(db.query('select claim_einvoice_job()'),/permission denied/);
 }finally{await db.close();}
});

test('customer profiles are reusable and sandbox credentials have no browser read grant',async()=>{
 const db=await database();try{
 await db.exec(`update counterparties set einvoice_profile='{"tin":"1007654321","scheme":"0235"}';`);
 assert.equal((await db.query('select einvoice_profile from counterparties')).rows[0].einvoice_profile.tin,'1007654321');
 await db.exec(`insert into docflow_connections(workspace_id,provider_company_id,tin,vat_trn,encrypted_access_token)values('${w1}','${customer}','1001234567','100123456700003','ciphertext');set role authenticated;`);
 await assert.rejects(db.query('select encrypted_access_token from docflow_connections'),/permission denied/);
 await assert.rejects(db.query(`update docflow_connections set encrypted_access_token='fake'`),/permission denied/);
 }finally{await db.close();}
});
test('reference fields persist, and connection cannot be switched to production',async()=>{
 const db=await database();try{
 await db.query('select save_einvoice_metadata($1,$2::jsonb)',[invoice,JSON.stringify({buyer_reference:'FINANCE',purchase_order:'PO-1'})]);
 assert.equal((await db.query('select buyer_reference from einvoice_document_metadata')).rows[0].buyer_reference,'FINANCE');
 await assert.rejects(db.query(`insert into docflow_connections(workspace_id,provider_company_id,tin,vat_trn,encrypted_access_token,environment)values('${w1}','${customer}','1001234567','100123456700003','cipher','production')`),/check constraint/);
 await assert.rejects(db.query(`insert into docflow_validations(workspace_id,document_id,payload,provider_response,environment)values('${w1}','${invoice}','{}','{}','production')`),/check constraint/);
 }finally{await db.close();}
});
test('issuing a new document freezes the company e-invoice settings',async()=>{
 const db=await database();try{
 await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,JSON.stringify({tin:'1001234567',vat_registered:true})]);
 await db.query('select issue_sales_document($1)',[invoice]);
 const snapshot=(await db.query('select issuer_snapshot from sales_documents where id=$1',[invoice])).rows[0].issuer_snapshot;
 assert.equal(snapshot.einvoice_settings.tin,'1001234567');
 await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,JSON.stringify({tin:'1000000000',vat_registered:true})]);
 assert.equal((await db.query('select issuer_snapshot from sales_documents where id=$1',[invoice])).rows[0].issuer_snapshot.einvoice_settings.tin,'1001234567');
 }finally{await db.close();}
});
test('confirmed non-registration stays distinct from an unconfirmed VAT status',async()=>{const db=await database();try{await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,JSON.stringify({tin:'1050487162',vat_status:'not_registered',vat_registered:true})]);const s=(await db.query('select vat_status,vat_registered from einvoice_settings where workspace_id=$1',[w1])).rows[0];assert.equal(s.vat_status,'not_registered');assert.equal(s.vat_registered,false);}finally{await db.close();}});
const readinessSql=async()=> (await readFile(new URL('../supabase/manual/092_require_new_uae_invoice_data.sql',import.meta.url),'utf8'))+'\n'+(await readFile(new URL('../supabase/manual/093_extend_uae_invoice_acceptance.sql',import.meta.url),'utf8'));
const commercialContext=()=>({workspace:{country:'AE',legal_name:'Seller LLC'},profile:{address_line_1:'One Street',city:'Dubai',state_region:'DXB',trade_licence_number:'TL-1',licensing_authority:'DIEZ',corporate_tax_number:'105048716200001'},settings:{vat_status:'not_registered',vat_registered:false,tin:'1050487162',registration_type:'TL'},document:{document_type:'invoice',currency:'AED',due_date:'2027-01-15',subtotal:100,tax_total:0,total:100},customer:{company_name:'Foreign Buyer GmbH',street_address:'Two Street',city:'Vienna',country:'AT',einvoice_profile:{type:'business',registration_number:'FN-12345',registration_type:'foreign_business',routing:'export_fallback'}},metadata:{supply_date:'2027-01-01',payment_means:'10',buyer_reference:'FINANCE',transaction_type:'00000001',details:{delivery:{line1:'Two Street',city:'Vienna',countrySubdivision:'Vienna',countryCode:'AT'}}},lines:[{id:'line',description:'Consulting',unit:'hour',quantity:1,unit_price:100,discount_percent:0,net_amount:100,vat_amount:0,gross_amount:100,vat_rate:0}]});
test('new non-VAT commercial invoice completeness does not require a VAT number or Docflow credentials',async()=>{const db=await database();try{await db.exec(await readinessSql());const r=await db.query('select check_uae_invoice_data($1::jsonb) as findings',[JSON.stringify(commercialContext())]);assert.deepEqual(r.rows[0].findings,[]);}finally{await db.close();}});
test('required UAE fields include buyer identity, dates, payment, routing and reconciled amounts',async()=>{const db=await database();try{await db.exec(await readinessSql());for(const change of [c=>c.profile.trade_licence_number='',c=>c.customer.einvoice_profile.registration_number='',c=>c.metadata.supply_date='',c=>c.metadata.payment_means='',c=>c.metadata.transaction_type='00000000',c=>c.customer.einvoice_profile.routing='',c=>c.lines[0].gross_amount=101,c=>c.lines[0].vat_amount=5]){const c=commercialContext();change(c);const r=await db.query('select check_uae_invoice_data($1::jsonb) as findings',[JSON.stringify(c)]);assert.ok(r.rows[0].findings.length>0);}}finally{await db.close();}});
test('new UAE invoices cannot bypass required fields by calling issue or updating status directly',async()=>{const db=await database();try{await db.exec(await readinessSql());const id='00000000-0000-0000-0000-000000000091';await db.exec(`insert into sales_documents(id,workspace_id,document_type,customer_id,issue_date,currency,status,subtotal,tax_total,total)values('${id}','${w1}','invoice','${customer}','2027-01-01','AED','draft',100,5,105);insert into sales_document_lines(workspace_id,document_id,line_no,description,quantity,unit_price,net_amount,vat_amount,gross_amount)values('${w1}','${id}',1,'Service',1,100,100,5,105);`);assert.equal((await db.query('select einvoice_data_required from sales_documents where id=$1',[id])).rows[0].einvoice_data_required,true);await assert.rejects(db.query('select issue_sales_document($1)',[id]),/Complete UAE invoice details/);await assert.rejects(db.query("update sales_documents set status='sent',document_number='BYPASS',issuer_snapshot='{}',customer_snapshot='{}' where id=$1",[id]),/Complete UAE invoice details/);await db.query('update sales_documents set einvoice_data_required=false where id=$1',[id]);assert.equal((await db.query('select einvoice_data_required from sales_documents where id=$1',[id])).rows[0].einvoice_data_required,true);assert.equal((await db.query('select einvoice_data_required from sales_documents where id=$1',[invoice])).rows[0].einvoice_data_required,false);}finally{await db.close();}});
test('new Austrian invoices and quotes do not acquire UAE requirements',async()=>{const db=await database();try{await db.exec(await readinessSql());await db.exec(`update workspaces set country='AT' where id='${w1}';insert into sales_documents(workspace_id,document_type,customer_id,issue_date,currency,status)values('${w1}','invoice','${customer}','2027-01-01','EUR','draft');`);assert.equal((await db.query('select count(*)::integer as n from sales_documents where einvoice_data_required=true')).rows[0].n,0);}finally{await db.close();}});
test('a complete new non-VAT invoice issues and freezes its evidence without a provider connection',async()=>{const db=await database();try{await db.exec(await readinessSql());await db.exec(`alter table counterparties add column company_name text,add column street_address text,add column city text,add column country text;update counterparties set company_name='Buyer GmbH',street_address='Two Street',city='Vienna',country='AT',einvoice_profile='{"type":"business","registration_number":"FN123","registration_type":"foreign_business","routing":"export_fallback"}';update company_legal_profiles set state_region='DXB',trade_licence_number='TL-1',licensing_authority='DIEZ',tax_identification_number=null,vat_number=null,corporate_tax_number='105048716200001';`);await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,JSON.stringify({vat_status:'not_registered',tin:'1050487162'})]);const id='00000000-0000-0000-0000-000000000092';await db.exec(`insert into sales_documents(id,workspace_id,document_type,customer_id,issue_date,due_date,currency,status,subtotal,tax_total,total)values('${id}','${w1}','invoice','${customer}','2027-01-01','2027-01-15','AED','draft',100,0,100);insert into sales_document_lines(workspace_id,document_id,line_no,description,quantity,unit,unit_price,net_amount,vat_amount,gross_amount)values('${w1}','${id}',1,'Consulting',1,'hour',100,100,0,100);`);await db.query('select save_einvoice_metadata($1,$2::jsonb)',[id,JSON.stringify(commercialContext().metadata)]);assert.equal((await db.query('select einvoice_issue_readiness($1) as data',[id])).rows[0].data.ready,true);await db.query('select issue_sales_document($1)',[id]);const issued=(await db.query('select * from sales_documents where id=$1',[id])).rows[0];assert.equal(issued.status,'sent');assert.equal(issued.einvoice_data_snapshot.provider_validated,false);assert.equal(issued.issuer_snapshot.profile.vat_number,null);assert.equal(issued.issuer_snapshot.profile.corporate_tax_number,'105048716200001');await assert.rejects(db.query("update sales_documents set total=999 where id=$1",[id]),/frozen/);await assert.rejects(db.query("update sales_document_lines set description='Changed' where document_id=$1",[id]),/frozen/);await assert.rejects(db.query('select save_einvoice_metadata($1,$2::jsonb)',[id,'{}']),/frozen/);await db.query("update sales_documents set status='paid',amount_paid=100 where id=$1",[id]);assert.equal((await db.query('select status from sales_documents where id=$1',[id])).rows[0].status,'paid');}finally{await db.close();}});
test('conditional scenario fields persist and cannot be bypassed with print preferences',async()=>{const db=await database();try{await db.exec(await readinessSql());const c=commercialContext();c.metadata.details={print_hidden:{buyer_reference:true,purchase_order:true}};let f=(await db.query('select check_uae_invoice_data($1::jsonb) as f',[JSON.stringify(c)])).rows[0].f;assert.ok(f.some(x=>x.field.startsWith('delivery.')));c.metadata.details.delivery={line1:'Two Street',city:'Vienna',countrySubdivision:'Vienna',countryCode:'AT'};f=(await db.query('select check_uae_invoice_data($1::jsonb) as f',[JSON.stringify(c)])).rows[0].f;assert.deepEqual(f,[]);await db.query('select save_einvoice_metadata($1,$2::jsonb)',[invoice,JSON.stringify(c.metadata)]);assert.deepEqual((await db.query('select details from einvoice_document_metadata where document_id=$1',[invoice])).rows[0].details,c.metadata.details);for(const change of [x=>{x.metadata.transaction_type='10000001';},x=>{x.metadata.transaction_type='00001001';},x=>{x.metadata.payment_means='54';},x=>{x.document.document_type='credit_note';x.metadata.credit_reason='Cancellation';},x=>{x.document.currency='USD';x.metadata.exchange_rate='3.1234567';}]){const v=structuredClone(c);change(v);assert.ok((await db.query('select check_uae_invoice_data($1::jsonb) as f',[JSON.stringify(v)])).rows[0].f.length>0);}}finally{await db.close();}});
test('non-VAT connection cannot retain a VAT number or enable production',async()=>{const db=await database();try{await db.exec(await readinessSql());await db.query("insert into docflow_connections(workspace_id,provider_company_id,tin,vat_registered,vat_trn,encrypted_access_token)values($1,$2,'1050487162',false,null,'cipher')",[w1,customer]);await assert.rejects(db.exec("update docflow_connections set vat_trn='105048716200001'"),/check constraint/);await assert.rejects(db.exec("update docflow_connections set environment='production'"),/check constraint/);}finally{await db.close();}});

test('database validates signed deductions and lets a credit note reverse a mixed invoice', async () => {
  const db = await database();
  try {
    await db.exec(await readinessSql());
    await db.exec(await readFile(new URL('../supabase/migrations/20261116120000_allow_invoice_deduction_lines.sql', import.meta.url), 'utf8'));
    const c = commercialContext();
    c.lines.push({...c.lines[0], id:'deduction', quantity:-1, unit_price:30, net_amount:-30, gross_amount:-30});
    Object.assign(c.document, {subtotal:70,total:70});
    const findings = async () => (await db.query('select check_uae_invoice_data($1::jsonb) as f',[JSON.stringify(c)])).rows[0].f;
    assert.deepEqual(await findings(), []);
    Object.assign(c.lines[1], {net_amount:30,gross_amount:30});
    assert.ok((await findings()).some(f=>f.field==='lines.2.amounts'));

    // Use a non-UAE workspace to exercise credit issuance without UAE metadata.
    await db.query("update workspaces set country='AT' where id=$1",[w1]);
    await db.query("insert into sales_document_lines(workspace_id,document_id,line_no,description,quantity,unit_price,net_amount,vat_amount,gross_amount) values($1,$2,2,'Deduction',-1,30,-30,-1.5,-31.5)",[w1,invoice]);
    await db.query('update sales_documents set subtotal=70,tax_total=3.5,total=73.5 where id=$1',[invoice]);
    await db.query('select issue_sales_document($1)',[invoice]);
    const credit = (await db.query("select create_credit_note($1,1,'2027-02-01') as id",[invoice])).rows[0].id;
    await db.query('select issue_sales_document($1)',[credit]);
    const reversed = (await db.query('select quantity, gross_amount from sales_document_lines where document_id=$1 and line_no=2',[credit])).rows[0];
    assert.equal(Number(reversed.quantity), 1);
    assert.equal(Number(reversed.gross_amount), 31.5);
  } finally {
    await db.close();
  }
});

test('linked deductions must match the source invoice scope and amounts at issuance', async () => {
  const db = await database();
  try {
    await db.exec(await readinessSql());
    await db.exec(await readFile(new URL('../supabase/migrations/20261116120000_allow_invoice_deduction_lines.sql', import.meta.url), 'utf8'));
    await db.query("update workspaces set country='AT' where id=$1",[w1]);
    await db.query('select issue_sales_document($1)',[invoice]);
    const {id} = (await db.query(
      "insert into sales_documents(workspace_id,document_type,customer_id,issue_date,currency,subtotal,tax_total,total) values($1,'invoice',$2,'2027-02-01','EUR',110,5.5,115.5) returning id",
      [w1,customer],
    )).rows[0];
    await db.query(
      "insert into sales_document_lines(workspace_id,document_id,line_no,description,quantity,unit_price,net_amount,vat_amount,gross_amount,deduction_invoice_id) values($1,$2,1,'Services',1,200,200,10,210,null),($1,$2,2,'Prior invoice',-1,90,-90,-4.5,-94.5,$3)",
      [w1,id,invoice],
    );
    await assert.rejects(db.query('select issue_sales_document($1)',[id]), /same currency/);
    await db.query("update sales_documents set currency='AED' where id=$1",[id]);
    await assert.rejects(db.query('select issue_sales_document($1)',[id]), /earlier invoice totals/);
    await db.query("update sales_document_lines set unit_price=100,net_amount=-100,vat_amount=-5,gross_amount=-105 where document_id=$1 and line_no=2",[id]);
    await db.query("update sales_documents set subtotal=100,tax_total=5,total=105 where id=$1",[id]);
    await db.query('select issue_sales_document($1)',[id]);
    assert.equal((await db.query('select status from sales_documents where id=$1',[id])).rows[0].status,'sent');
  } finally {
    await db.close();
  }
});

test('linked UAE credit drafts reuse original metadata and issue with their signed total', async () => {
  const db = await database();
  try {
    await db.exec(await readinessSql());
    await db.exec(await readFile(new URL('../supabase/manual/029_move_terms_and_header_to_documents.sql',import.meta.url),'utf8'));
    for (const name of ['20261116120000_allow_invoice_deduction_lines.sql','20261118120000_reuse_original_invoice_credit_details.sql','20261202120000_credit_invoice_in_full.sql']) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'));
    }
    await db.exec(`alter table counterparties add column company_name text,add column street_address text,add column city text,add column country text;
      update counterparties set company_name='Buyer GmbH',street_address='Two Street',city='Vienna',country='Austria',
        einvoice_profile='{"type":"business","registration_number":"FN123","registration_type":"foreign_business","routing":"export_fallback"}';
      update company_legal_profiles set state_region='DXB',trade_licence_number='TL-1',licensing_authority='DIEZ',
        tax_identification_number=null,vat_number=null,corporate_tax_number='105048716200001';`);
    await db.query('select save_einvoice_settings($1,$2::jsonb)',[w1,'{"vat_status":"not_registered","tin":"1050487162"}']);
    const original=(await db.query(`insert into sales_documents(workspace_id,document_type,customer_id,issue_date,due_date,currency,subtotal,tax_total,total)
      values($1,'invoice',$2,'2027-01-01','2027-01-15','AED',100,0,100) returning id`,[w1,customer])).rows[0].id;
    const line=(await db.query(`insert into sales_document_lines(workspace_id,document_id,line_no,description,quantity,unit,unit_price,net_amount,vat_amount,gross_amount)
      values($1,$2,1,'Consulting',1,'hour',100,100,0,100) returning id`,[w1,original])).rows[0].id;
    const metadata=commercialContext().metadata;
    metadata.lines={[line]:{unit_code:'HUR'}};
    metadata.details.delivery.countryCode=' at ';
    await db.query('select save_einvoice_metadata($1,$2::jsonb)',[original,JSON.stringify(metadata)]);
    await db.query('select issue_sales_document($1)',[original]);
    const credit=(await db.query("select create_credit_note($1,1,'2027-01-02') as id",[original])).rows[0].id;
    await db.query('select save_einvoice_metadata($1,$2::jsonb)',[credit,
      JSON.stringify({buyer:{country:' AT '},details:{delivery:{countryCode:'AT'}}})]);
    await assert.rejects(db.query('select credit_invoice_in_full($1,$2,$3,$4)',[original,'invalid','Supply cancelled','2027-01-02']),/Choose a credit reason/);
    const full=(await db.query('select credit_invoice_in_full($1,$2,$3,$4) as id',[original,'DL8.61.1.A','Supply cancelled','2027-01-02'])).rows[0].id;
    assert.equal(full,credit,'reuse the existing full-credit draft');
    const retry=(await db.query('select credit_invoice_in_full($1,$2,$3,$4) as id',[original,'DL8.61.1.A','Supply cancelled','2027-01-02'])).rows[0].id;
    assert.equal(retry,credit,'retry must not create another credit');
    const balance=(await db.query('select amount_due,credited_amount,settlement_status from v_invoice_balances where invoice_id=$1',[original])).rows[0];
    assert.equal(Number(balance.amount_due),0);
    assert.equal(Number(balance.credited_amount),100);
    assert.equal(balance.settlement_status,'Fully credited');
    await db.exec(`alter table workspaces add column base_currency text default 'AED';
      alter table transactions add column workspace_id uuid,add column status text,add column currency text,add column txn_date date,add column invoice_number text,add column counterparty_id uuid;
      create table transaction_lines(transaction_id uuid,workspace_id uuid,account_id uuid,amount numeric);
      create table workspace_settings(workspace_id uuid,default_revenue_account_id uuid);
      create table fx_rates(base_currency text,quote_currency text,rate_date date,rate numeric);
      insert into accounts values('00000000-0000-0000-0000-000000000099','${w1}',true,'income','4000','Revenue');`);
    await db.exec(await readFile(new URL('../supabase/migrations/20261202121000_include_credits_in_profit_and_loss.sql',import.meta.url),'utf8'));
    const income=async(from,to)=>Number((await db.query("select coalesce(sum(amount),0) as n from profit_and_loss($1,$2,$3) where type='income'",[w1,from,to])).rows[0].n);
    assert.equal(await income('2027-01-01','2027-01-02'),0,'full credit offsets revenue');
    assert.equal(Number((await db.query("select amount from profit_and_loss_layout($1,'2027-01-01','2027-01-02') where label='Total for Income'",[w1])).rows[0].amount),0,'layout P/L also offsets the full credit');
    assert.equal(await income('2027-01-01','2027-01-01'),-100,'original period retains the invoice');
    assert.equal(await income('2027-01-02','2027-01-02'),100,'credit appears on its issue date');
    await db.query(`insert into email_outbox(workspace_id,document_id,from_address,to_address,subject,body_html,status,full_credit_delivery) values($1,$2,'sender@example.com','buyer@example.com','Credit','Credit','sending',true)`,[w1,credit]);
    await assert.rejects(db.query(`insert into email_outbox(workspace_id,document_id,from_address,to_address,subject,body_html,status,full_credit_delivery) values($1,$2,'sender@example.com','buyer@example.com','Credit','Credit','sending',true)`,[w1,credit]),/unique/);
    const originalState=(await db.query('select status,amount_paid from sales_documents where id=$1',[original])).rows[0];
    assert.equal(originalState.status,'sent');
    assert.equal(Number(originalState.amount_paid),0);
    assert.equal(Number((await db.query('select invoiced_revenue from v_sales_analysis_monthly')).rows[0].invoiced_revenue),0);
    await db.exec("select set_config('test.user','',false)");
    await assert.rejects(db.query('select credit_invoice_in_full($1,$2,$3,$4)',[original,'DL8.61.1.A','Supply cancelled','2027-01-02']),/Not authorized/);
    await db.exec(`select set_config('test.user','${user}',false)`);
    const copied=(await db.query("select m.buyer_reference,m.details->'delivery' as delivery,m.lines->l.id::text as item from einvoice_document_metadata m join sales_document_lines l on l.document_id=m.document_id where m.document_id=$1",[credit])).rows[0];
    assert.equal(copied.buyer_reference,'FINANCE');
    assert.equal(copied.item.unit_code,'HUR');
    assert.equal(copied.delivery.line1,'Two Street');
    assert.equal(copied.delivery.countryCode,'AT');

    const issued=(await db.query('select status,total from sales_documents where id=$1',[credit])).rows[0];
    assert.equal(issued.status,'sent');
    assert.equal(Number(issued.total),-100);
    const replacement=(await db.query('select duplicate_invoice_as_draft($1) as id',[original])).rows[0].id;
    const replacementMeta=(await db.query('select supply_date,buyer_reference from einvoice_document_metadata where document_id=$1',[replacement])).rows[0];
    assert.equal(replacementMeta.supply_date,null);
    assert.equal(replacementMeta.buyer_reference,'FINANCE');
  } finally { await db.close(); }
});
