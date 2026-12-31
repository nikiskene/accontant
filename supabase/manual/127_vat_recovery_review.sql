-- Owner-run after 126. No historical receipt or ledger changes.
begin;
create or replace function public.book_receipt(p_id uuid,p_revision integer,p_reason text default 'Reviewed and booked') returns uuid
language plpgsql security definer set search_path=public as $$
declare r receipt_candidates%rowtype; t uuid; l jsonb; n integer:=0; total numeric:=0; gross numeric; tax numeric; private_amount numeric; recovery numeric; expense numeric; deductible numeric; private_pct numeric; deduct_pct numeric; recovery_pct numeric; a uuid; contra uuid; vat_a uuid; private_a uuid; nondeduct_a uuid; vcode uuid; fx numeric; base text; yr uuid;centre uuid;company_country text;global_private numeric;private_amounts numeric[];receipt_index integer:=0; code_name text; code_rate numeric; assessed numeric; output_a uuid;
begin
 select * into r from receipt_candidates where id=p_id for update;
 if not found or not coalesce(can_write(r.workspace_id),false) then raise exception 'Not authorized';end if;
 if r.status='booked' then return r.transaction_id;end if;
 if r.revision<>p_revision then raise exception 'Receipt changed; reload';end if;
 if r.status<>'needs_review' or r.duplicate_status='confirmed_duplicate' then raise exception 'Receipt is not bookable';end if;
 if r.duplicate_status='possible_duplicate' and nullif(trim(r.booking->>'duplicate_override_reason'),'') is null then raise exception 'Resolve possible duplicate with a reason';end if;
 if r.vendor is null or r.document_date is null or r.currency !~ '^[A-Z]{3}$' or r.currency is null or r.gross_amount is null or r.gross_amount<=0 then raise exception 'Company, vendor, date, currency and positive total are required';end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(r.file_hash,r.vendor||coalesce(r.invoice_number,'')||r.document_date::text||r.gross_amount::text),0));
 if exists(select 1 from receipt_candidates x where x.id<>r.id and x.status='booked' and ((r.file_hash is not null and x.file_hash=r.file_hash) or (x.workspace_id=r.workspace_id and lower(x.vendor)=lower(r.vendor) and r.invoice_number is not null and x.invoice_number=r.invoice_number))) then raise exception 'Already booked: duplicate document';end if;
 if exists(select 1 from accounting_periods where workspace_id=r.workspace_id and r.document_date between period_start and period_end and status='locked') then raise exception 'Accounting period is locked';end if;
 select id into yr from tax_years where workspace_id=r.workspace_id and r.document_date between start_date and end_date and status='open';
 if yr is null then raise exception 'Open tax year required';end if;
 select base_currency,country into base,company_country from workspaces where id=r.workspace_id;
 fx:=nullif(r.booking->>'fx_rate','')::numeric;
 if r.currency=base then fx:=1;end if;
 if fx is null or fx<=0 then raise exception 'Enter a verified exchange rate to company currency';end if;
 centre:=nullif(r.booking->>'cost_center_id','')::uuid;
 if centre is not null and not exists(select 1 from public.cost_centers where id=centre and workspace_id=r.workspace_id) then raise exception 'Cost centre belongs to another company';end if;
 contra:=nullif(r.booking->>'counter_account_id','')::uuid;
 vat_a:=nullif(r.booking->>'vat_account_id','')::uuid;
 private_a:=nullif(r.booking->>'private_account_id','')::uuid;
 nondeduct_a:=nullif(r.booking->>'nondeductible_account_id','')::uuid;
 if not exists(select 1 from accounts where id=contra and workspace_id=r.workspace_id and is_active and type in('asset','liability','equity')) then raise exception 'Select payment, payable or clearing account in this company';end if;
 if jsonb_typeof(r.booking->'lines') is distinct from 'array' or jsonb_array_length(r.booking->'lines')=0 then raise exception 'At least one allocation is required';end if;
 if exists(select 1 from jsonb_array_elements(r.booking->'lines') as allocation(value) where
  nullif(allocation.value->>'gross','') is null or nullif(allocation.value->>'tax','') is null or
  (allocation.value->>'gross')::numeric<>round((allocation.value->>'gross')::numeric,2) or (allocation.value->>'tax')::numeric<>round((allocation.value->>'tax')::numeric,2)) then
  raise exception 'Enter subamounts and VAT amounts to the cent';end if;
 if jsonb_array_length(r.booking->'lines')>1 and exists(select 1 from jsonb_array_elements(r.booking->'lines') as allocation(value) where nullif(trim(allocation.value->>'description'),'') is null or nullif(allocation.value->>'vat_code_id','') is null) then
  raise exception 'Every subamount needs its own description and VAT code';end if;
 global_private:=nullif(r.booking->>'receipt_private_percent','')::numeric;
 if global_private is not null then
  if company_country is distinct from 'AT' then raise exception 'Receipt-wide Privatanteil is available for the Austrian company only';end if;
  private_amounts:=public.receipt_private_amounts(r.booking->'lines',global_private,fx);
 end if;

 insert into transactions(workspace_id,txn_date,txn_type,description,currency,status,tax_year_id,source,invoice_number)
 values(r.workspace_id,r.document_date,'purchase',r.description,base,'draft',yr,'email_receipt',r.invoice_number) returning id into t;
 for l in select value from jsonb_array_elements(r.booking->'lines') loop
 receipt_index:=receipt_index+1;
 a:=nullif(l->>'account_id','')::uuid; vcode:=nullif(l->>'vat_code_id','')::uuid;
 gross:=(l->>'gross')::numeric;tax:=(l->>'tax')::numeric;
 private_pct:=(l->>'private_percent')::numeric;deduct_pct:=(l->>'deductible_percent')::numeric;recovery_pct:=(l->>'vat_recovery_percent')::numeric;
 if global_private is not null then private_pct:=global_private;end if;
 if gross is null or tax is null or gross<=0 or tax<0 or tax>gross or private_pct is null or private_pct not between 0 and 100 or deduct_pct is null or deduct_pct not between 0 and 100 or recovery_pct is null or recovery_pct not between 0 and 100 then raise exception 'Invalid amounts or allocation percentages';end if;
 if not exists(select 1 from accounts where id=a and workspace_id=r.workspace_id and is_active and type in('expense','cogs','asset')) then raise exception 'Invalid booking account for company';end if;
 code_name:=null;code_rate:=0;assessed:=0;
 if vcode is not null then
  select vc.code,vc.vat_rate into code_name,code_rate from public.vat_codes vc where vc.id=vcode and vc.workspace_id=r.workspace_id and vc.applies_to in('purchases','both');
  if not found then raise exception 'VAT code belongs to another company or is not for purchases';end if;
 end if;
 if (coalesce(code_rate,0)>0 or tax>0 or coalesce((l->>'tax_rate')::numeric,0)>0) and l->>'vat_recovery_confirmed' is distinct from 'true' then raise exception 'Explicitly confirm VAT recovery for each VAT-bearing allocation';end if;
 if code_name in ('AT-RC-IN20','AT-IG-IN20') then
  if company_country is distinct from 'AT' or base is distinct from 'EUR' or l->>'reverse_charge_confirmed' is distinct from 'true' or tax<>0 or private_pct<>0 or (l->>'tax_rate')::numeric is distinct from code_rate*100 then raise exception 'Verify reverse charge: Austrian company, supplier VAT zero, verified rate and no private share required';end if;
  if r.trip_id is not null then raise exception 'Reverse charge on a trip requires separate accounting review';end if;
  if nullif(trim(r.booking->>'tax_reason'),'') is null then raise exception 'Document the verified reverse-charge treatment';end if;
  select id into output_a from public.accounts where workspace_id=r.workspace_id and code='3500' and type='liability' and is_active;
  if output_a is null or output_a=contra or output_a=a then raise exception 'Configure a separate active Austrian output VAT account 3500';end if;
  assessed:=round(gross*fx*code_rate,2);
  if recovery_pct>0 and not exists(select 1 from public.accounts where id=vat_a and workspace_id=r.workspace_id and code='2500' and type='asset' and is_active and id<>contra and id<>a) then raise exception 'Select Austrian input VAT account 2500 for reverse-charge recovery';end if;
 elsif l->>'reverse_charge_confirmed'='true' then raise exception 'Reverse-charge confirmation does not match the VAT code';
 end if;
 if (tax>0 or private_pct>0 or deduct_pct<100) and nullif(trim(r.booking->>'tax_reason'),'') is null then raise exception 'Document tax treatment and business purpose';end if;
 total:=total+gross;
 private_amount:=case when private_amounts is not null then private_amounts[receipt_index] else round(gross*fx*private_pct/100,2) end;
 recovery:=least(round((tax*fx+assessed)*(1-private_pct/100)*recovery_pct/100,2),greatest(0,round(gross*fx,2)-private_amount+assessed));
 expense:=round(gross*fx,2)-private_amount+assessed-recovery;
 deductible:=round(expense*deduct_pct/100,2);
 if deductible>0 then n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,vat_code_id,memo) values(r.workspace_id,t,n,a,deductible,round((gross-tax)*fx*(1-private_pct/100),2),recovery,vcode,coalesce(nullif(trim(l->>'description'),''),r.description));end if;
 if expense-deductible>0 then
 if not exists(select 1 from accounts where id=nondeduct_a and workspace_id=r.workspace_id and is_active and type='expense') then raise exception 'Select non-deductible expense account';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,memo)values(r.workspace_id,t,n,nondeduct_a,expense-deductible,'Non-deductible business expense');end if;
 if private_amount>0 then
 if not exists(select 1 from accounts where id=private_a and workspace_id=r.workspace_id and is_active and type in('equity','asset','liability')) then raise exception 'Select private / shareholder clearing account';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,memo)values(r.workspace_id,t,n,private_a,private_amount,'Private share');end if;
 if recovery>0 then
 if not exists(select 1 from accounts where id=vat_a and workspace_id=r.workspace_id and is_active and type='asset' and id<>a and id<>contra and (company_country not in ('AT','AE') or code=case when company_country='AT' then '2500' else '2210' end)) then raise exception 'Select input VAT account';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,vat_code_id,memo)values(r.workspace_id,t,n,vat_a,recovery,0,recovery,vcode,'Recoverable input VAT');end if;
 if assessed>0 then
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,vat_code_id,memo)
 values(r.workspace_id,t,n,output_a,-assessed,0,-assessed,vcode,'Self-assessed output VAT');
 end if;
 end loop;
 if total<>r.gross_amount then raise exception 'Allocation total must equal receipt gross';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,memo) select r.workspace_id,t,n,contra,-sum(amount),'Payment / payable' from transaction_lines where transaction_id=t;
 perform post_transaction(t,auth.uid());
 if not exists(select 1 from public.transactions where id=t and status='posted') then raise exception 'Posting did not complete. No new expense or booking was kept';end if;
 if centre is not null then update public.transaction_lines set cost_center_id=centre where transaction_id=t and workspace_id=r.workspace_id;end if;
 insert into receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor) values(r.id,r.workspace_id,r.revision,to_jsonb(r),p_reason,auth.uid());
 update receipt_candidates set status='booked',transaction_id=t,revision=revision+1,updated_at=now() where id=r.id;
 insert into audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(r.workspace_id,'receipt',r.id,'booked',auth.uid(),jsonb_build_object('transaction_id',t,'source_currency',r.currency,'fx_rate',fx));
 return t;
end $$;


revoke all on function public.book_receipt(uuid,integer,text) from public,anon;
grant execute on function public.book_receipt(uuid,integer,text) to authenticated;



-- Source-document review: one current posted receipt allocation per row.
-- Document amounts are in the original currency, conversion is explicit.
create or replace function public.vat_receipt_review(p_workspace_id uuid,p_from date,p_to date)
returns table(receipt_id uuid,allocation_no bigint,transaction_id uuid,revision integer,document_date date,vendor text,
 vat_code text,vat_rate numeric,currency text,fx_rate numeric,receipt_net_amount numeric,receipt_vat_amount numeric,
 receipt_gross_amount numeric,private_percent numeric,deductible_percent numeric,recovery_percent numeric,
 review_required boolean,review_note text)
language sql stable security definer set search_path=public as $$
 select r.id,a.ordinality,t.id,r.revision,r.document_date,r.vendor,coalesce(vc.code,'UNCLASSIFIED'),coalesce(vc.vat_rate,0),r.currency,
 case when r.currency=w.base_currency then 1 when nullif(r.booking->>'fx_rate','')::numeric>0 then (r.booking->>'fx_rate')::numeric end,
 (a.l->>'gross')::numeric-(a.l->>'tax')::numeric,(a.l->>'tax')::numeric,(a.l->>'gross')::numeric,
 coalesce((r.booking->>'receipt_private_percent')::numeric,(a.l->>'private_percent')::numeric,0),
 (a.l->>'deductible_percent')::numeric,(a.l->>'vat_recovery_percent')::numeric,
 vc.id is null or ((coalesce(vc.vat_rate,0)>0 or coalesce((a.l->>'tax')::numeric,0)>0) and
 (a.l->>'vat_recovery_confirmed' is distinct from 'true' or (vc.code in ('AT-RC-IN20','AT-IG-IN20') and
 (a.l->>'reverse_charge_confirmed' is distinct from 'true' or (a.l->>'tax')::numeric<>0)))),
 case when vc.code in ('AT-RC-IN20','AT-IG-IN20') and (a.l->>'reverse_charge_confirmed' is distinct from 'true' or (a.l->>'tax')::numeric<>0) then 'Verify original invoice and self-assessment separately; no automatic recovery'
 when vc.id is null then 'VAT code missing'
 when coalesce(vc.vat_rate,0)>0 and a.l->>'vat_recovery_confirmed' is distinct from 'true' then 'Historical recovery decision not explicitly confirmed'
 else '' end
 from public.receipt_candidates r join public.transactions t on t.id=r.transaction_id and t.workspace_id=r.workspace_id
 join public.workspaces w on w.id=r.workspace_id
 cross join lateral jsonb_array_elements(case when jsonb_typeof(r.booking->'lines')='array' then r.booking->'lines' else '[]'::jsonb end) with ordinality a(l,ordinality)
 left join public.vat_codes vc on vc.id::text=a.l->>'vat_code_id' and vc.workspace_id=r.workspace_id
 where r.workspace_id=p_workspace_id and r.status='booked' and t.status='posted' and t.txn_date between p_from and p_to
 and not exists(select 1 from public.transactions rev where rev.workspace_id=t.workspace_id and rev.reversal_of=t.id and rev.status='posted')
 and auth.uid() is not null and coalesce(public.is_workspace_member(p_workspace_id),false)
 order by r.document_date,r.id,a.ordinality;
$$;
revoke all on function public.vat_receipt_review(uuid,date,date) from public,anon;
grant execute on function public.vat_receipt_review(uuid,date,date) to authenticated;

-- Document totals and actual signed ledger tax movements are independent
-- measures. Never derive recoverability from the VAT rate or document total.
-- Attribute historical uncoded input-tax lines only if the coded metadata
-- reconciles to the exact uncoded tax-account amount for that transaction.
create or replace function public.vat_summary_detail(p_workspace_id uuid,p_from date,p_to date)
returns table(vat_code text,vat_description text,vat_rate numeric,receipt_net_amount numeric,
 receipt_vat_amount numeric,receipt_gross_amount numeric,posted_input_vat_amount numeric,
 posted_output_vat_amount numeric,coded_non_tax_ledger_amount numeric,review_allocations bigint,unconverted_allocations bigint)
language sql stable security definer set search_path=public as $$
 with docs as (
  select d.vat_code,sum(round(d.receipt_net_amount*d.fx_rate,2)) net,sum(round(d.receipt_vat_amount*d.fx_rate,2)) tax,
   sum(round(d.receipt_gross_amount*d.fx_rate,2)) gross,count(*) filter(where d.review_required) reviews,
   count(*) filter(where d.fx_rate is null or d.fx_rate<=0) unconverted
  from public.vat_receipt_review(p_workspace_id,p_from,p_to) d group by d.vat_code
 ), lines as (
  select l.transaction_id,vc.code,l.amount,coalesce(l.vat_amount,0) metadata,
   case when a.code=case when w.country='AT' then '2500' else '2210' end then 'input'
    when a.code=case when w.country='AT' then '3500' else '2200' end then 'output' else 'other' end kind
  from public.transaction_lines l
  join public.transactions t on t.id=l.transaction_id and t.workspace_id=l.workspace_id
  join public.accounts a on a.id=l.account_id and a.workspace_id=l.workspace_id
  join public.workspaces w on w.id=l.workspace_id
  left join public.vat_codes vc on vc.id=l.vat_code_id and vc.workspace_id=l.workspace_id
  where l.workspace_id=p_workspace_id and (t.status='posted' or (t.status='reversed' and exists(select 1 from public.transactions rev where rev.reversal_of=t.id and rev.workspace_id=t.workspace_id and rev.status='posted'))) and t.txn_date between p_from and p_to
   and auth.uid() is not null and coalesce(public.is_workspace_member(p_workspace_id),false)
 ), untagged as (
  select transaction_id,sum(amount) amount from lines where kind='input' and code is null group by transaction_id
 ), meta as (
  select l.transaction_id,l.code,sum(sign(l.amount)*abs(l.metadata)) amount
  from lines l where l.kind='other' and l.code is not null and l.metadata<>0
   and not exists(select 1 from lines x where x.transaction_id=l.transaction_id and x.code=l.code and x.kind='input')
  group by l.transaction_id,l.code
 ), verified as (
  select m.transaction_id from meta m join untagged u on u.transaction_id=m.transaction_id
  group by m.transaction_id,u.amount having sum(m.amount)=u.amount
 ), ledger as (
  select coalesce(l.code,'UNALLOCATED') code,
   sum(case when l.kind='input' then l.amount else 0 end) input,
   sum(case when l.kind='output' then -l.amount else 0 end) output,
   sum(case when l.kind='other' then l.amount else 0 end) base
  from lines l where (l.code is not null or l.kind in ('input','output'))
   and not(l.kind='input' and l.code is null and exists(select 1 from verified v where v.transaction_id=l.transaction_id))
  group by coalesce(l.code,'UNALLOCATED')
  union all select m.code,sum(m.amount),0,0 from meta m join verified v on v.transaction_id=m.transaction_id group by m.code
 ), totals as (select code,sum(input) input,sum(output) output,sum(base) base from ledger group by code),
 keys as (select vat_code code from docs union select code from totals)
 select k.code,coalesce(vc.name,case when k.code='UNCLASSIFIED' then 'Receipt has no VAT classification' else 'VAT account movement without verified code' end),
 vc.vat_rate,d.net,d.tax,d.gross,coalesce(t.input,0),coalesce(t.output,0),coalesce(t.base,0),coalesce(d.reviews,0),coalesce(d.unconverted,0)
 from keys k left join docs d on d.vat_code=k.code left join totals t on t.code=k.code
 left join public.vat_codes vc on vc.code=k.code and vc.workspace_id=p_workspace_id
 order by k.code;
$$;
revoke all on function public.vat_summary_detail(uuid,date,date) from public,anon;
grant execute on function public.vat_summary_detail(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
