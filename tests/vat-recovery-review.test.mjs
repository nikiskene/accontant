import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {allocationAmounts,emptyLine,freshVatReview,invoiceVatFromGross} from '../src/features/receipts/model.ts';
import {receiptRequirements} from '../src/features/receipts/review.ts';
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`,q=n=>`'${id(n)}'`;
const migration=await readFile(new URL('../supabase/manual/127_vat_recovery_review.sql',import.meta.url),'utf8');
test('VAT calculator distinguishes invoice VAT from self-assessed VAT and never carries confirmation forward',()=>{
 assert.equal(invoiceVatFromGross(120,20,'AT-V20'),20);
 assert.equal(invoiceVatFromGross(100,20,'AT-RC-IN20'),0);
 const line={...emptyLine(),gross:100,tax_rate:20,reverse_charge_confirmed:true,vat_recovery_confirmed:true,vat_recovery_percent:50};
 assert.deepEqual(allocationAmounts(line),{privateAmount:0,recoverableVat:10,businessExpense:110,deductible:110,nonDeductible:0});
 assert.equal(receiptRequirements({lines:[line]},'EUR','EUR').inputVat,true);
 assert.equal(receiptRequirements({lines:[line]},'EUR','EUR').explanation,true);
 assert.equal(freshVatReview({lines:[line]}).lines[0].vat_recovery_confirmed,false);
 assert.equal(freshVatReview({lines:[line]}).lines[0].reverse_charge_confirmed,false);
 assert.throws(()=>allocationAmounts({...line,private_percent:20}),/reverse charge/);
});
async function fixture(){
 const db=new PGlite();
 await db.exec(`
 create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function is_workspace_member(w uuid) returns boolean language sql stable as $$select w=${q(1)} and auth.uid()=${q(9)}$$;
 create function can_write(w uuid) returns boolean language sql stable as $$select is_workspace_member(w)$$;
 create table workspaces(id uuid primary key,country text,base_currency text);
 create table accounts(id uuid primary key,workspace_id uuid,code text,type text,is_active bool);
 create table vat_codes(id uuid primary key,workspace_id uuid,code text,name text,vat_rate numeric,applies_to text);
 create table transactions(id uuid primary key default gen_random_uuid(),workspace_id uuid,txn_date date,txn_type text,description text,currency text,status text,tax_year_id uuid,source text,invoice_number text,reversal_of uuid);
 create table transaction_lines(id uuid primary key default gen_random_uuid(),workspace_id uuid,transaction_id uuid,line_no int,account_id uuid,net_amount numeric,vat_amount numeric,vat_code_id uuid,memo text,cost_center_id uuid,amount numeric);
 create table receipt_candidates(id uuid primary key,workspace_id uuid,status text,revision int,duplicate_status text,vendor text,document_date date,currency text,gross_amount numeric,booking jsonb,file_hash text,invoice_number text,description text,trip_id uuid,transaction_id uuid,updated_at timestamptz);
 create table accounting_periods(workspace_id uuid,period_start date,period_end date,status text);
 create table tax_years(id uuid,workspace_id uuid,start_date date,end_date date,status text);
 create table cost_centers(id uuid,workspace_id uuid);
 create table receipt_revisions(receipt_id uuid,workspace_id uuid,revision int,snapshot jsonb,reason text,actor uuid);
 create table audit_events(workspace_id uuid,entity_type text,entity_id uuid,action text,created_by uuid,details jsonb);
 create function post_transaction(t uuid,u uuid) returns void language plpgsql as $$begin if (select sum(amount) from transaction_lines where transaction_id=t)<>0 then raise exception 'Unbalanced';end if;update transactions set status='posted' where id=t;end$$;
 insert into workspaces values(${q(1)},'AT','EUR'),(${q(2)},'AE','AED');
 insert into accounts values(${q(10)},${q(1)},'7600','expense',true),(${q(11)},${q(1)},'2500','asset',true),(${q(12)},${q(1)},'3500','liability',true),(${q(13)},${q(1)},'2800','asset',true);
 insert into vat_codes values(${q(20)},${q(1)},'AT-V20','Input VAT',.2,'purchases'),(${q(21)},${q(1)},'AT-RC-IN20','Reverse charge',.2,'purchases');
 insert into tax_years values(${q(30)},${q(1)},'2026-01-01','2026-12-31','open');
 select set_config('test.user',${q(9)},false);
 `);
 await db.exec(migration);await db.exec(migration);
 return db;
}
const line=(over={})=>({...emptyLine(),account_id:id(10),vat_code_id:id(20),description:'Purchase',gross:120,tax:20,tax_rate:20,...over});
async function receipt(db,n,l,meta={}){
 const b={lines:[l],counter_account_id:id(13),vat_account_id:id(11),tax_reason:'Verified invoice and business purpose'};
 await db.query("insert into receipt_candidates(id,workspace_id,status,revision,duplicate_status,vendor,document_date,currency,gross_amount,booking,description,transaction_id) values($1,$2,$3,1,'none',$4,'2026-06-01','EUR',$5,$6,'Purchase',$7)",[id(n),id(1),meta.status??'needs_review','Vendor '+n,l.gross,JSON.stringify(b),meta.txn??null]);
}
const report=async(db,fn='vat_summary_detail',workspace=1)=>(await db.query(`select * from ${fn}($1,'2026-01-01','2026-12-31')`,[id(workspace)])).rows;
async function book(db,n){return (await db.query('select book_receipt($1,1) id',[id(n)])).rows[0].id;}
test('historical VAT is visible without inventing recovery; new receipts require explicit decision',async()=>{
 const db=await fixture();try{
 await db.exec(`insert into transactions(id,workspace_id,txn_date,status) values(${q(40)},${q(1)},'2026-06-01','posted');
 insert into transaction_lines(workspace_id,transaction_id,account_id,vat_code_id,amount,net_amount,vat_amount) values(${q(1)},${q(40)},${q(10)},${q(20)},120,100,0);`);
 await receipt(db,41,line(),{status:'booked',txn:id(40)});
 const before=await db.query('select * from receipt_candidates where id=$1',[id(41)]);
 let [r]=await report(db);assert.equal(Number(r.receipt_vat_amount),20);assert.equal(Number(r.posted_input_vat_amount),0);assert.equal(Number(r.review_allocations),1);
 let [review]=await report(db,'vat_receipt_review');assert.equal(review.review_required,true);assert.equal(Number(review.recovery_percent),0);
 await receipt(db,42,line());await assert.rejects(book(db,42),/Explicitly confirm/);
 await receipt(db,43,line({vat_recovery_confirmed:true}));await book(db,43);
 await receipt(db,44,line({vat_recovery_confirmed:true,vat_recovery_percent:100}));await book(db,44);
 [r]=await report(db);assert.equal(Number(r.receipt_vat_amount),60);assert.equal(Number(r.posted_input_vat_amount),20);assert.equal(Number(r.receipt_net_amount),300);
 assert.deepEqual(await db.query('select * from receipt_candidates where id=$1',[id(41)]),before);
 assert.deepEqual(await report(db,'vat_receipt_review',2),[]);
 await db.exec('set role anon');await assert.rejects(report(db),/permission denied/);
 }finally{await db.close();}
});
test('reverse charge posts distinct input and output VAT without changing supplier amount',async()=>{
 const db=await fixture();try{
 const rc=line({vat_code_id:id(21),gross:100,tax:0,vat_recovery_confirmed:true,reverse_charge_confirmed:true,vat_recovery_percent:50});
 await receipt(db,50,{...rc,reverse_charge_confirmed:false});await assert.rejects(book(db,50),/Verify reverse charge/);
 await receipt(db,51,{...rc,tax:16.67});await assert.rejects(book(db,51),/Verify reverse charge/);
 await receipt(db,52,{...rc,private_percent:10});await assert.rejects(book(db,52),/Verify reverse charge/);
 await receipt(db,53,rc);const t=await book(db,53);
 const amounts=(await db.query('select account_id,amount from transaction_lines where transaction_id=$1',[t])).rows;
 assert.deepEqual(Object.fromEntries(amounts.map(x=>[x.account_id,Number(x.amount)])),{[id(10)]:110,[id(11)]:10,[id(12)]:-20,[id(13)]:-100});
 const [r]=await report(db);assert.equal(Number(r.receipt_vat_amount),0);assert.equal(Number(r.posted_input_vat_amount),10);assert.equal(Number(r.posted_output_vat_amount),20);
 await db.query("insert into transactions(id,workspace_id,txn_date,status,reversal_of) values($1,$2,'2026-06-02','posted',$3)",[id(54),id(1),t]);
 await db.query('insert into transaction_lines(workspace_id,transaction_id,account_id,vat_code_id,amount,vat_amount) select workspace_id,$1,account_id,vat_code_id,-amount,-vat_amount from transaction_lines where transaction_id=$2',[id(54),t]);
 await db.query("update transactions set status='reversed' where id=$1",[t]);
 const [rev]=await report(db);assert.equal(Number(rev.posted_input_vat_amount),0);assert.equal(Number(rev.posted_output_vat_amount),0);assert.equal(rev.receipt_vat_amount,null);
 assert.deepEqual(await report(db,'vat_receipt_review'),[]);
 }finally{await db.close();}
});
test('legacy uncoded input tax is only attributed if metadata matches, otherwise visible as unallocated',async()=>{
 const db=await fixture();try{
 await db.exec(`insert into transactions(id,workspace_id,txn_date,status) values(${q(70)},${q(1)},'2026-06-01','posted'),(${q(71)},${q(1)},'2026-06-01','posted');
 insert into transaction_lines(workspace_id,transaction_id,account_id,vat_code_id,amount,vat_amount) values
 (${q(1)},${q(70)},${q(10)},${q(20)},100,20),(${q(1)},${q(70)},${q(11)},null,20,20),
 (${q(1)},${q(71)},${q(10)},${q(20)},100,20),(${q(1)},${q(71)},${q(11)},null,15,15);`);
 const rows=await report(db);assert.equal(Number(rows.find(r=>r.vat_code==='AT-V20').posted_input_vat_amount),20);assert.equal(Number(rows.find(r=>r.vat_code==='UNALLOCATED').posted_input_vat_amount),15);
 }finally{await db.close();}
});
