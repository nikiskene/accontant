import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const w='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002',user='00000000-0000-0000-0000-000000000003',customer='00000000-0000-0000-0000-000000000004',invoice='00000000-0000-0000-0000-000000000005';
const beforeCustomer={company_name:'Original legal name',vat_trn:'ATU11111111',einvoice_profile:{scheme:'9914',electronic_address:'ATU11111111'},street_address:'Old street',city:'Old city',state:'Old region',zip:'1234',country:'AT',email:'original@example.test'};
async function setup(){
 const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function can_write(w uuid) returns boolean language sql as $$select auth.uid()='${user}'::uuid and w='${w}'::uuid$$;
 create table workspaces(id uuid primary key,country text);
 create table counterparties(id uuid primary key,workspace_id uuid,company_name text,vat_trn text,street_address text,city text,state text,zip text,country text);
 create table sales_documents(id uuid primary key,workspace_id uuid,customer_id uuid,document_type text,status text,customer_snapshot jsonb,issuer_snapshot jsonb,tax_total numeric default 0,einvoice_data_required boolean default false,einvoice_data_snapshot jsonb,revision_number integer default 0,correction_pending_resend boolean default false,corrected_at timestamptz,updated_at timestamptz,document_number text,currency text,header_text text,issue_date date,total numeric,amount_paid numeric);
 create table sales_document_lines(document_id uuid,line_no integer,description text,quantity numeric,net_amount numeric);
 create table sales_document_revisions(workspace_id uuid,document_id uuid,revision_number integer,reason text,document_snapshot jsonb,lines_snapshot jsonb,corrected_by uuid);
 create table audit_events(workspace_id uuid,entity_type text,entity_id uuid,action text,created_by uuid,details jsonb);
 create table einvoice_submissions(document_id uuid,environment text);
 insert into workspaces values('${w}','AT'),('${other}','AT');
 insert into counterparties values('${customer}','${w}','Changed legal name','ATU11111111','New street','New city',null,'5678','DE');
 insert into sales_documents(id,workspace_id,customer_id,document_type,status,document_number,currency,header_text,issue_date,total,amount_paid)values('${invoice}','${w}','${customer}','invoice','sent','INV-42','EUR','Keep header','2026-12-01',100,20);
 insert into sales_document_lines values('${invoice}',1,'Keep description',2,100);
 select set_config('test.user','${user}',false);`);
 await db.query('update sales_documents set customer_snapshot=$1',[JSON.stringify(beforeCustomer)]);
 const guardSql=await readFile(new URL('../supabase/manual/092_require_new_uae_invoice_data.sql',import.meta.url),'utf8');
 const guard=guardSql.slice(guardSql.indexOf('create function public.guard_new_uae_invoice_data()'),guardSql.indexOf('create or replace function public.issue_sales_document'));
 await db.exec(guard);
 const sql=await readFile(new URL('../supabase/manual/096_refresh_invoice_customer_address.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);return db;
}
const refresh=db=>db.query('select refresh_invoice_customer_address($1) as result',[invoice]);
test('refresh changes only postal fields, preserves invoice content and old revision, and sends nothing',async()=>{
 const db=await setup();try{
 const before=(await db.query('select * from sales_documents')).rows[0];
 const lines=(await db.query('select * from sales_document_lines')).rows;
 assert.equal((await refresh(db)).rows[0].result.changed,true);
 const after=(await db.query('select * from sales_documents')).rows[0];
 assert.deepEqual(after.customer_snapshot,{...beforeCustomer,street_address:'New street',city:'New city',state:null,zip:'5678',country:'DE'});
 for(const field of ['document_number','currency','header_text','issue_date','total','amount_paid','status','customer_id'])assert.deepEqual(after[field],before[field]);
 assert.deepEqual((await db.query('select * from sales_document_lines')).rows,lines);
 const revisions=(await db.query('select * from sales_document_revisions')).rows;assert.equal(revisions.length,1);assert.deepEqual(revisions[0].document_snapshot.customer_snapshot,beforeCustomer);assert.equal(after.correction_pending_resend,true);
 assert.equal((await refresh(db)).rows[0].result.changed,false);assert.equal((await db.query('select count(*)::int as n from sales_document_revisions')).rows[0].n,1);
 }finally{await db.close();}
});
test('issued UAE, frozen and production-submitted invoices cannot refresh; UAE drafts can',async()=>{
 const db=await setup();try{
 await db.query("update workspaces set country='AE' where id=$1",[w]);await assert.rejects(refresh(db),/Confirm the same legal entity/);
 await db.exec("update sales_documents set status='draft'");assert.equal((await refresh(db)).rows[0].result.changed,true);assert.equal((await db.query('select count(*)::int as n from sales_document_revisions')).rows[0].n,0);
 await db.query("update workspaces set country='AT' where id=$1",[w]);await db.exec("update sales_documents set status='sent',einvoice_data_snapshot='{}'");await assert.rejects(refresh(db),/Confirm the same legal entity/);
 await db.exec('update sales_documents set einvoice_data_snapshot=null');await db.query("insert into einvoice_submissions values($1,'production')",[invoice]);await assert.rejects(refresh(db),/Submitted invoices/);
 }finally{await db.close();}
});
test('authorization, company isolation and missing original identity fail without modifications',async()=>{
 const db=await setup();try{
 await db.query("select set_config('test.user','',false)");await assert.rejects(refresh(db),/Not authorized/);
 await db.query("select set_config('test.user',$1,false)",[user]);await db.query('update sales_documents set workspace_id=$1',[other]);await assert.rejects(refresh(db),/Not authorized/);
 await db.query('update sales_documents set workspace_id=$1',[w]);await db.query('update counterparties set workspace_id=$1',[other]);await assert.rejects(refresh(db),/Customer not found/);
 await db.query('update counterparties set workspace_id=$1',[w]);await db.exec('update sales_documents set customer_snapshot=null');await assert.rejects(refresh(db),/Original customer identity/);
 assert.equal((await db.query('select count(*)::int as n from audit_events')).rows[0].n,0);
 }finally{await db.close();}
});
test('same-entity non-VAT PDF name correction passes the real frozen guard and preserves all other data',async()=>{
 const db=await setup();try{
 await db.query("update workspaces set country='AE' where id=$1",[w]);
 await db.exec(`update sales_documents set issuer_snapshot='{"einvoice_settings":{"vat_status":"not_registered"}}',einvoice_data_snapshot='{"metadata":{"buyer":{"scheme":"9914"}},"checked_at":"original"}';create trigger frozen_guard before update on sales_documents for each row execute function guard_new_uae_invoice_data();`);
 await assert.rejects(db.exec("update sales_documents set customer_snapshot=customer_snapshot||'{\"company_name\":\"Unlogged\"}'"),/frozen/);
 await assert.rejects(db.query('select refresh_invoice_customer_address($1,true,null,null)',[invoice]),/Confirm/);
 const original=(await db.query('select * from sales_documents')).rows[0];
 const result=await db.query('select refresh_invoice_customer_address($1,true,true,true) as result',[invoice]);assert.equal(result.rows[0].result.changed,true);
 const after=(await db.query('select * from sales_documents')).rows[0];assert.equal(after.customer_snapshot.company_name,'Changed legal name');assert.equal(after.customer_snapshot.vat_trn,beforeCustomer.vat_trn);assert.deepEqual(after.einvoice_data_snapshot,original.einvoice_data_snapshot);assert.equal(after.total,original.total);assert.equal(after.document_number,original.document_number);
 assert.deepEqual((await db.query('select document_snapshot from sales_document_revisions')).rows[0].document_snapshot.customer_snapshot,beforeCustomer);
 await assert.rejects(db.exec("update sales_documents set total=200"),/frozen/);
 }finally{await db.close();}
});
test('confirmation cannot override VAT status, changed customer tax identity or production delivery',async()=>{
 const db=await setup();try{
 await db.query("update workspaces set country='AE' where id=$1",[w]);await db.exec(`update sales_documents set issuer_snapshot='{"einvoice_settings":{"vat_status":"registered"}}'`);
 await assert.rejects(db.query('select refresh_invoice_customer_address($1,true,true,true)',[invoice]),/Confirm/);
 await db.exec(`update sales_documents set issuer_snapshot='{"einvoice_settings":{"vat_status":"not_registered"}}';update counterparties set vat_trn='DIFFERENT'`);
 await assert.rejects(db.query('select refresh_invoice_customer_address($1,true,true,true)',[invoice]),/tax identity changed/);
 await db.exec("update counterparties set vat_trn='ATU11111111'");await db.query("insert into einvoice_submissions values($1,'production')",[invoice]);await assert.rejects(db.query('select refresh_invoice_customer_address($1,true,true,true)',[invoice]),/Submitted/);
 }finally{await db.close();}
});
