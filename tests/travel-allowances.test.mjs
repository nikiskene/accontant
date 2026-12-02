import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const at='00000000-0000-0000-0000-000000000001',ae='fb3a9c15-a7b2-4c57-b7d5-24e6d104eca9',user='00000000-0000-0000-0000-000000000003',account='00000000-0000-0000-0000-000000000004',vat='00000000-0000-0000-0000-000000000005';
async function setup(){
 const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function can_write(w uuid) returns boolean language sql as $$select auth.uid()='${user}'::uuid and w in('${at}'::uuid,'${ae}'::uuid)$$;
 create function can_admin(w uuid) returns boolean language sql as $$select can_write(w)$$;
 create function is_workspace_member(w uuid) returns boolean language sql as $$select can_write(w)$$;
 create table workspaces(id uuid primary key,country text,legal_name text);
 create table accounts(id uuid primary key,workspace_id uuid,is_active boolean,type text);
 create table vat_codes(id uuid primary key,workspace_id uuid,vat_rate numeric,applies_to text);
 create table trips(id uuid primary key default gen_random_uuid(),workspace_id uuid,name text,purpose text,destination text,start_date date,end_date date,status text default 'draft');
 create table trip_expenses(id uuid primary key default gen_random_uuid(),workspace_id uuid,trip_id uuid,expense_date date,merchant text,description text,gross_amount numeric,currency text,status text default 'draft',account_id uuid,vat_code_id uuid,transaction_id uuid);
 create table audit_events(workspace_id uuid,entity_type text,entity_id uuid,action text,created_by uuid,details jsonb);
 insert into workspaces values('${at}','AT','Austrian business'),('${ae}','AE','IACy International FZCO');
 insert into accounts values('${account}','${at}',true,'expense');insert into vat_codes values('${vat}','${at}',0,'both');
 select set_config('test.user','${user}',false);`);
 const sql=await readFile(new URL('../supabase/manual/095_trip_travel_allowances.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);return db;
}
const inputs=(patch={})=>({rate_key:'AT',departure:'2026-12-03T08:00',return:'2026-12-04T16:30',lodging_mode:'actual_receipts',eligible_business_trip:true,...patch});
const calc=async(db,country,i,policy={})=>(await db.query('select calculate_trip_allowances($1,$2,$3,$4,$5) as s',[country,'2026-12-03','2026-12-20',JSON.stringify(i),JSON.stringify(policy)])).rows[0].s;

test('Austria hourly calculation, meals, lodging and foreign city rates',async()=>{const db=await setup();try{
 assert.equal(Number((await calc(db,'AT',inputs())).daily_total),52.5);
 assert.equal(Number((await calc(db,'AT',inputs({return:'2026-12-03T11:00'}))).total),0);
 assert.equal(Number((await calc(db,'AT',inputs({return:'2026-12-03T12:30'}))).daily_total),12.5);
 assert.equal(Number((await calc(db,'AT',inputs({return:'2026-12-03T20:00',meals:[1]}))).daily_total),15);
 const overnight=await calc(db,'AT',inputs({lodging_mode:'flat_rate',nights:1,overnight_costs_confirmed:true}));assert.equal(Number(overnight.nightly_total),17);
 assert.equal(Number((await calc(db,'AT',inputs({rate_key:'usa-new-york-und-washington',return:'2026-12-04T08:00'}))).daily_total),65.4);
 assert.equal(Number((await calc(db,'AT',inputs({rate_key:'china',return:'2026-12-04T08:00'}))).daily_total),35.1);
 assert.equal(Number((await calc(db,'AT',inputs({rate_key:'vereinigte-arabische-emirate',return:'2026-12-04T08:00'}))).daily_total),54.1);
 assert.equal(Number((await calc(db,'AT',inputs({rate_key:'usa',return:'2026-12-04T08:00',meals:[2]}))).daily_total),17.43);
 assert.equal(Number((await calc(db,'AT',inputs({eligible_business_trip:false}))).total),0);
}finally{await db.close();}});

test('Austria repeated-location limits and foreign differential after five days',async()=>{const db=await setup();try{
 assert.equal(Number((await calc(db,'AT',inputs({prior_days_at_location:5}))).daily_total),0);
 assert.equal(Number((await calc(db,'AT',inputs({rate_key:'usa',return:'2026-12-09T08:00'}))).daily_total),268.8);
 assert.equal(Number((await calc(db,'AT',inputs({visit_pattern:'irregular',prior_days_at_location:5,return:'2026-12-04T08:00'}))).daily_total),30);
 assert.equal(Number((await calc(db,'AT',inputs({rate_key:'usa',established_location:true,return:'2026-12-04T08:00'}))).daily_total),7.3);
 await assert.rejects(calc(db,'AT',inputs({nights:100})),/Overnight count/);
 await assert.rejects(calc(db,'AT',inputs({meals:[3]})),/provided meals|Provided lunches/);
}finally{await db.close();}});

test('FZCO approved policy uses 400/600, actual-hour proration and actual hotels',async()=>{const db=await setup();try{
 const policy=(await db.query('select to_jsonb(p) as p from trip_travel_policies p where workspace_id=$1',[ae])).rows[0].p;
 let s=await calc(db,'AE',inputs({region:'uae_gcc',return:'2026-12-04T08:00'}),policy);assert.equal(Number(s.daily_total),400);assert.equal(Number(s.nightly_total),0);
 s=await calc(db,'AE',inputs({region:'international',return:'2026-12-03T20:00'}),policy);assert.equal(Number(s.daily_total),300);
 s=await calc(db,'AE',inputs({region:'international',return:'2026-12-04T08:00',provided_costs_deduction:100}),policy);assert.equal(Number(s.total),500);
 assert.equal((await calc(db,'AE',inputs())).state,'actual_expenses');
 const before=(await db.query("select calculate_trip_allowances('AE','2026-11-01','2026-11-02',$1,$2) as s",[JSON.stringify(inputs({region:'international'})),JSON.stringify(policy)])).rows[0].s;assert.equal(before.state,'actual_expenses');
}finally{await db.close();}});

test('Trip creation snapshots rates; confirmation is atomic, authorized and idempotent',async()=>{const db=await setup();try{
 const trip=(await db.query("insert into trips(workspace_id,name,purpose,start_date,end_date,allowance_inputs) values($1,'Trip','Client meeting','2026-12-03','2026-12-04',$2) returning *",[at,JSON.stringify(inputs())])).rows[0];assert.equal(Number(trip.allowance_snapshot.daily_rate),30);
 const save=()=>db.query('select save_trip_allowances($1,$2,true,$3,$4)',[trip.id,JSON.stringify(inputs()),account,vat]);
 await save();await save();assert.equal(Number((await db.query('select count(*) as n from trip_expenses where trip_id=$1',[trip.id])).rows[0].n),1);
 await assert.rejects(db.query("update trips set start_date='2026-12-02' where id=$1",[trip.id]),/Remove the draft/);
 await db.query("update trip_expenses set status='submitted' where trip_id=$1",[trip.id]);await assert.rejects(save(),/already submitted/);
 await db.exec("select set_config('test.user','',false)");await assert.rejects(save(),/Not authorized/);
}finally{await db.close();}});

test('Hotel receipts and overnight flat rates cannot be claimed together',async()=>{const db=await setup();try{
 const i=inputs({lodging_mode:'flat_rate',nights:1,overnight_costs_confirmed:true});const trip=(await db.query("insert into trips(workspace_id,name,purpose,start_date,end_date,allowance_inputs) values($1,'Trip','Work','2026-12-03','2026-12-04',$2) returning id",[at,JSON.stringify(i)])).rows[0].id;
 await db.query("insert into trip_expenses(workspace_id,trip_id,expense_date,gross_amount,currency,expense_category)values($1,$2,'2026-12-03',100,'EUR','accommodation')",[at,trip]);
 await assert.rejects(db.query('select save_trip_allowances($1,$2,true,$3,$4)',[trip,JSON.stringify(i),account,vat]),/Hotel receipts already/);
 assert.equal(Number((await db.query('select count(*) as n from trip_expenses')).rows[0].n),1,'failed confirmation rolls back');
 await db.query('delete from trip_expenses');await db.query('select save_trip_allowances($1,$2,true,$3,$4)',[trip,JSON.stringify(i),account,vat]);
 await assert.rejects(db.query("insert into trip_expenses(workspace_id,trip_id,expense_date,gross_amount,currency,expense_category)values($1,$2,'2026-12-03',100,'EUR','accommodation')",[at,trip]),/Remove the overnight/);
}finally{await db.close();}});


test('Create trip RPC adds allowances atomically and rolls back invalid classification',async()=>{const db=await setup();try{
 const args=[at,'Client trip','Sales meeting','Vienna','2026-12-03','2026-12-04',JSON.stringify(inputs()),account,vat];
 const created=(await db.query('select create_trip_with_allowances($1,$2,$3,$4,$5,$6,$7,$8,$9) as t',args)).rows[0].t;
 assert.equal(Number(created.allowance_snapshot.daily_total),52.5);
 assert.equal(Number((await db.query('select sum(gross_amount) as total from trip_expenses where trip_id=$1',[created.id])).rows[0].total),52.5);
 args[7]=null;await assert.rejects(db.query('select create_trip_with_allowances($1,$2,$3,$4,$5,$6,$7,$8,$9)',args),/Choose an active expense account/);
 assert.equal(Number((await db.query('select count(*) as n from trips')).rows[0].n),1,'invalid create must roll back the entire trip');
}finally{await db.close();}});


test('FZCO creation uses AED policy and prevents duplicate covered receipts',async()=>{const db=await setup();try{
 await db.query('update accounts set workspace_id=$1',[ae]);await db.query('update vat_codes set workspace_id=$1',[ae]);
 const created=(await db.query('select create_trip_with_allowances($1,$2,$3,$4,$5,$6,$7,$8,$9) as t',[ae,'Client meeting','Work','New York','2026-12-03','2026-12-04',JSON.stringify(inputs({region:'international',return:'2026-12-04T08:00'})),account,vat])).rows[0].t;
 const expense=(await db.query('select gross_amount,currency from trip_expenses where trip_id=$1',[created.id])).rows[0];assert.equal(Number(expense.gross_amount),600);assert.equal(expense.currency,'AED');
 await assert.rejects(db.query("insert into trip_expenses(workspace_id,trip_id,expense_date,gross_amount,currency,expense_category)values($1,$2,'2026-12-03',100,'USD','meals')",[ae,created.id]),/already covers meals/);
 await db.query("insert into trip_expenses(workspace_id,trip_id,expense_date,gross_amount,currency,expense_category)values($1,$2,'2026-12-03',200,'USD','accommodation')",[ae,created.id]);
 assert.equal(Number((await db.query('select count(*) as n from trip_expenses where trip_id=$1',[created.id])).rows[0].n),2,'actual hotel stays remain separate');
}finally{await db.close();}});
