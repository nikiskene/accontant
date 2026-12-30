import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const q=n=>`'${id(n)}'`;
const migration=await readFile(new URL('../supabase/manual/126_statement_completion_and_vat_summary.sql',import.meta.url),'utf8');

async function database(){
 const db=new PGlite();
 await db.exec(`
 create role anon; create role authenticated;
 create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function public.is_workspace_member(w uuid) returns boolean language sql stable as $$select (w=${q(1)} and auth.uid()=${q(9)}) or (w=${q(2)} and auth.uid()=${q(8)})$$;
 create table workspaces(id uuid primary key,country text);
 create table bank_statement_imports(id uuid primary key,workspace_id uuid,bank_account_id uuid,status text);
 create table bank_statement_rows(id uuid primary key,statement_import_id uuid,workspace_id uuid,row_order int,bank_transaction_id uuid,review_status text);
 create table bank_transactions(id uuid primary key,workspace_id uuid,bank_account_id uuid,status text,matched_transaction_id uuid);
 create table bank_reconciliations(id uuid primary key,workspace_id uuid,bank_transaction_id uuid,target_type text,transaction_id uuid,payment_id uuid);
 create table customer_payments(id uuid primary key,workspace_id uuid,bank_transaction_id uuid);
 create table transactions(id uuid primary key,workspace_id uuid,status text,txn_date date,reversal_of uuid);
 create table accounts(id uuid primary key,workspace_id uuid,code text);
 create table vat_codes(id uuid primary key,workspace_id uuid,code text,name text,vat_rate numeric);
 create table transaction_lines(transaction_id uuid,workspace_id uuid,account_id uuid,vat_code_id uuid,amount numeric,vat_amount numeric);
 -- Simulate the legacy RPC whose argument names don't match PostgREST.
 create function public.vat_summary(p_workspace_id uuid,p_from_date date,p_to_date date) returns integer language sql as $$select 1$$;
 insert into workspaces values(${q(1)},'AT'),(${q(2)},'AE');
 select set_config('test.user',${q(9)},false);
 `);
 await db.exec(migration);
 await db.exec(migration); // re-runnable owner installation
 return db;
}

test('booking completion follows actual links, including reversal and restored ignored lines',async()=>{
 const db=await database();try{
 await db.exec(`
 insert into bank_statement_imports values
 (${q(10)},${q(1)},${q(7)},'imported'),(${q(11)},${q(1)},${q(7)},'imported'),(${q(12)},${q(1)},${q(7)},'needs_review'),(${q(13)},${q(2)},${q(8)},'imported');
 insert into bank_statement_rows values
 (${q(20)},${q(10)},${q(1)},1,${q(30)},'approved'),(${q(21)},${q(10)},${q(1)},2,${q(31)},'approved'),
 (${q(22)},${q(10)},${q(1)},3,${q(32)},'ignored'),(${q(23)},${q(10)},${q(1)},4,${q(33)},'approved'),
 (${q(24)},${q(10)},${q(1)},5,null,'ignored');
 insert into bank_transactions values
 (${q(30)},${q(1)},${q(7)},'unreconciled',null),(${q(31)},${q(1)},${q(7)},'private',null),
 (${q(32)},${q(1)},${q(7)},'excluded',null),(${q(33)},${q(1)},${q(7)},'matched',null);
 insert into bank_reconciliations values(${q(40)},${q(1)},${q(33)},'payment',null,${q(50)});
 insert into customer_payments values(${q(50)},${q(1)},${q(33)});
 `);
 const progress=async()=> (await db.query('select * from statement_booking_progress($1) order by statement_id',[id(1)])).rows;
 let rows=await progress();assert.equal(rows.length,2);assert.deepEqual(rows[0].pending_row_ids,[id(20),id(21)]);assert.equal(Number(rows[1].row_count),0);
 await db.exec(`
 insert into transactions values(${q(60)},${q(1)},'posted','2026-01-01',null),(${q(61)},${q(1)},'posted','2026-01-01',null);
 update bank_transactions set status='matched',matched_transaction_id=${q(60)} where id=${q(30)};
 insert into bank_reconciliations values(${q(41)},${q(1)},${q(31)},'transaction',${q(61)},null);
 `);
 assert.deepEqual((await progress())[0].pending_row_ids,[]);
 await db.exec(`insert into transactions values(${q(62)},${q(1)},'draft','2026-01-01',${q(60)});`);
 assert.deepEqual((await progress())[0].pending_row_ids,[]);
 await db.exec(`update transactions set status='posted' where id=${q(62)};`);
 assert.deepEqual((await progress())[0].pending_row_ids,[id(20)]);
 await db.exec(`update bank_transactions set status='unreconciled' where id=${q(32)};update customer_payments set bank_transaction_id=null where id=${q(50)};`);
 assert.deepEqual((await progress())[0].pending_row_ids,[id(20),id(22),id(23)]);
 await db.exec(`update transactions set status='reversed' where id=${q(61)};`);
 assert.deepEqual((await progress())[0].pending_row_ids,[id(20),id(21),id(22),id(23)]);
 await db.exec(`insert into bank_statement_rows values(${q(25)},${q(10)},${q(1)},6,null,'approved');`);
 assert.deepEqual((await progress())[0].pending_row_ids,[id(20),id(21),id(22),id(23),id(25)]);
 assert.deepEqual((await db.query('select * from statement_booking_progress($1)',[id(2)])).rows,[]);
 await db.exec('set role anon');
 await assert.rejects(db.query('select * from statement_booking_progress($1)',[id(1)]),/permission denied/);
 }finally{await db.close();}
});

test('VAT RPC replaces the historic signature, uses signed posted lines and enforces company access',async()=>{
 const db=await database();try{
 await db.exec(`
 insert into accounts values(${q(70)},${q(1)},'7600'),(${q(71)},${q(1)},'2500'),(${q(72)},${q(1)},'4000'),(${q(73)},${q(1)},'3500');
 insert into vat_codes values(${q(80)},${q(1)},'AT-V20','Input VAT',.2),(${q(81)},${q(1)},'AT-U20','Output VAT',.2);
 insert into transactions values
 (${q(90)},${q(1)},'posted','2026-01-01',null),(${q(91)},${q(1)},'posted','2026-01-31',null),
 (${q(92)},${q(1)},'draft','2026-01-15',null),(${q(93)},${q(1)},'posted','2026-02-01',null),
 (${q(94)},${q(1)},'posted','2026-01-15',null),(${q(95)},${q(2)},'posted','2026-01-15',null),
 (${q(96)},${q(1)},'posted','2026-01-20',${q(90)});
 insert into transaction_lines values
 (${q(90)},${q(1)},${q(70)},${q(80)},100,20),(${q(90)},${q(1)},${q(71)},${q(80)},20,20),
 (${q(91)},${q(1)},${q(72)},${q(81)},-200,0),(${q(91)},${q(1)},${q(73)},${q(81)},-40,-40),
 (${q(92)},${q(1)},${q(70)},${q(80)},900,0),(${q(93)},${q(1)},${q(70)},${q(80)},800,0),
 (${q(94)},${q(1)},${q(70)},${q(80)},50,10),(${q(94)},${q(1)},${q(71)},null,10,0),
 (${q(95)},${q(2)},${q(70)},${q(80)},700,0),
 (${q(96)},${q(1)},${q(70)},${q(80)},-100,-20),(${q(96)},${q(1)},${q(71)},${q(80)},-20,-20);
 grant usage on schema public to authenticated;
 set role authenticated;
 `);
 const rows=(await db.query("select * from vat_summary(p_workspace_id=>$1,p_from=>'2026-01-01',p_to=>'2026-01-31')",[id(1)])).rows;
 assert.deepEqual(rows.map(r=>[r.vat_code,Number(r.net_amount),Number(r.vat_amount),Number(r.gross_amount)]),[['AT-U20',-200,-40,-240],['AT-V20',50,10,60]]);
 await assert.rejects(db.query("select * from vat_summary($1,'2026-01-01','2026-01-31')",[id(2)]),/Not authorized/);
 await assert.rejects(db.query("select * from vat_summary($1,'2026-02-01','2026-01-01')",[id(1)]),/valid date range/);
 await db.exec(`
 reset role;
 insert into accounts values(${q(74)},${q(2)},'5000'),(${q(75)},${q(2)},'2210'),(${q(76)},${q(2)},'2200');
 insert into vat_codes values(${q(82)},${q(2)},'AE-V5','Input VAT',.05),(${q(83)},${q(2)},'AE-U5','Output VAT',.05);
 insert into transaction_lines values
 (${q(95)},${q(2)},${q(74)},${q(82)},100,0),(${q(95)},${q(2)},${q(75)},${q(82)},5,5),
 (${q(95)},${q(2)},${q(76)},${q(83)},-5,-5);
 select set_config('test.user',${q(8)},false);set role authenticated;
 `);
 const ae=(await db.query("select * from vat_summary($1,'2026-01-01','2026-01-31')",[id(2)])).rows;
 assert.deepEqual(ae.map(r=>[r.vat_code,Number(r.net_amount),Number(r.vat_amount)]),[['AE-U5',0,-5],['AE-V5',100,5]]);
 await db.exec('reset role;set role anon');
 await assert.rejects(db.query("select * from vat_summary($1,'2026-01-01','2026-01-31')",[id(1)]),/permission denied/);
 }finally{await db.close();}
});
