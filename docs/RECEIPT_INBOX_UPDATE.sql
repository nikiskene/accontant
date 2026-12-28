-- SAMLY RECEIPT INBOX / NEW EXPENSE UPDATE. Run this complete file before the new release.
-- No existing receipt is deleted or rebooked by running this installation.
do $$ begin
 if to_regprocedure('public.book_receipt(uuid,integer,text)') is null or to_regclass('public.receipt_learning_rules') is null then
  raise exception 'Existing receipt-booking foundation is missing';
 end if;
end $$;
-- Inbox organisation and explicit permanent removal of never-booked receipts.
-- Run in samly.cc before deploying the matching functions and frontend.
begin;
create or replace function public.receipt_date_token(p_text text) returns date
language plpgsql immutable set search_path=public as $$
declare m text[]; y integer; mon integer; d integer; name text;
begin
 p_text:=regexp_replace(coalesce(p_text,''),'^[[:space:]>]*(invoice[[:space:]]+date|receipt[[:space:]]+date|reminder[[:space:]]+date|rechnungsdatum|belegdatum|mahnungsdatum|sent|date|gesendet|datum)[[:space:]]*:[[:space:]]*','','i');
 p_text:=regexp_replace(trim(p_text),'^[[:alpha:]]+,[[:space:]]*','','i');
 m:=regexp_match(p_text,'^([12][0-9]{3})-([01][0-9])-([0-3][0-9])');
 if m is not null then return make_date(m[1]::integer,m[2]::integer,m[3]::integer);end if;
 m:=regexp_match(p_text,'^([0-3]?[0-9])\.?[[:space:]]+(jan[a-z]*|feb[a-z]*|mar[a-z]*|mär[a-z]*|maerz|apr[a-z]*|may|mai|jun[a-z]*|jul[a-z]*|aug[a-z]*|sep[a-z]*|oct[a-z]*|okt[a-z]*|nov[a-z]*|dec[a-z]*|dez[a-z]*)[[:space:]]+([12][0-9]{3})','i');
 if m is not null then d:=m[1]::integer;name:=lower(left(m[2],3));y:=m[3]::integer;
 else
  m:=regexp_match(p_text,'^(jan[a-z]*|feb[a-z]*|mar[a-z]*|mär[a-z]*|maerz|apr[a-z]*|may|mai|jun[a-z]*|jul[a-z]*|aug[a-z]*|sep[a-z]*|oct[a-z]*|okt[a-z]*|nov[a-z]*|dec[a-z]*|dez[a-z]*)[[:space:]]+([0-3]?[0-9]),?[[:space:]]+([12][0-9]{3})','i');
  if m is null then return null;end if;name:=lower(left(m[1],3));d:=m[2]::integer;y:=m[3]::integer;
 end if;
 mon:=case name when 'jan' then 1 when 'feb' then 2 when 'mar' then 3 when 'mär' then 3 when 'mae' then 3 when 'apr' then 4 when 'may' then 5 when 'mai' then 5 when 'jun' then 6 when 'jul' then 7 when 'aug' then 8 when 'sep' then 9 when 'oct' then 10 when 'okt' then 10 when 'nov' then 11 when 'dec' then 12 when 'dez' then 12 end;
 return make_date(y,mon,d);
exception when datetime_field_overflow or invalid_datetime_format then return null;
end $$;
create or replace function public.receipt_original_email_date(p_body text,p_headers jsonb,p_subject text) returns date
language plpgsql immutable set search_path=public as $$
declare dates date[]; candidates text[]; line text;
begin
 -- Invoice-labelled dates take precedence over forwarding/envelope dates.
 select array_agg(value) into candidates from regexp_split_to_table(coalesce(p_body,''),E'\n') value
 where value ~* '^[[:space:]>]*(invoice[[:space:]]+date|receipt[[:space:]]+date|reminder[[:space:]]+date|rechnungsdatum|belegdatum|mahnungsdatum)[[:space:]]*:';
 if cardinality(candidates)>0 then
  select array_agg(distinct public.receipt_date_token(value)) into dates from unnest(candidates) value;
  if cardinality(dates)=1 and dates[1] is not null then return dates[1];end if;return null;
 end if;
 -- A single original Date/Sent header in a forwarded message is usable. Mixed chains are not guessed.
 select array_agg(value) into candidates from regexp_split_to_table(coalesce(p_body,''),E'\n') value
 where value ~* '^[[:space:]>]*(sent|date|gesendet|datum)[[:space:]]*:';
 if cardinality(candidates)>0 then
  select array_agg(distinct public.receipt_date_token(value)) into dates from unnest(candidates) value;
  if cardinality(dates)=1 and dates[1] is not null then return dates[1];end if;return null;
 end if;
 if coalesce(p_subject,'') ~* '^[[:space:]]*(fw|fwd|wg|re|aw)[[:space:]]*:' or coalesce(p_body,'') ~* '(forwarded message|weitergeleitete nachricht|original message|ursprüngliche nachricht)' then return null;end if;
 select array_agg(coalesce(value->>'value',value->>'Value')) into candidates from jsonb_array_elements(case when jsonb_typeof(p_headers)='array' then p_headers else '[]'::jsonb end) value
 where lower(coalesce(value->>'name',value->>'Name'))='date';
 if cardinality(candidates)>0 then
  select array_agg(distinct public.receipt_date_token(value)) into dates from unnest(candidates) value;
  if cardinality(dates)=1 and dates[1] is not null then return dates[1];end if;
 end if;
 return null;
end $$;
revoke all on function public.receipt_date_token(text),public.receipt_original_email_date(text,jsonb,text) from public,anon;
grant execute on function public.receipt_date_token(text),public.receipt_original_email_date(text,jsonb,text) to authenticated,service_role;
create or replace view public.receipt_inbox_items with (security_invoker=true) as
 select r.*,case when r.status='booked' then exists(select 1 from public.transactions t where t.id=r.transaction_id and t.workspace_id=r.workspace_id and t.status='posted') else null end as booking_posted,coalesce(r.document_date,public.receipt_original_email_date(e.body_text,e.headers,e.subject)) as inbox_date,
 case when r.document_date is not null then 'receipt' else 'original_email_or_undated' end::text as inbox_date_source,
 case when r.status='failed' or r.workspace_id is null or w.country not in('AT','AE') or w.country is null then 'lost' when w.country='AT' then 'eu' else 'fzco' end::text as inbox_tab
 from public.receipt_candidates r left join public.receipt_emails e on e.id=r.email_id left join public.workspaces w on w.id=r.workspace_id;
revoke all on public.receipt_inbox_items from anon;
grant select on public.receipt_inbox_items to authenticated,service_role;
create or replace function public.receipt_inbox_months()
returns table(inbox_tab text,inbox_month text,status text,item_count bigint)
language sql stable security invoker set search_path=public as $$
 select i.inbox_tab,coalesce(to_char(i.inbox_date,'YYYY-MM'),'undated'),i.status,count(*)
 from public.receipt_inbox_items i group by i.inbox_tab,coalesce(to_char(i.inbox_date,'YYYY-MM'),'undated'),i.status;
$$;
revoke all on function public.receipt_inbox_months() from public,anon;
grant execute on function public.receipt_inbox_months() to authenticated;

create table if not exists public.receipt_deleted_sources(fingerprint text primary key,created_at timestamptz not null default now());
alter table public.receipt_deleted_sources enable row level security;
revoke all on public.receipt_deleted_sources from public,anon,authenticated;
grant all on public.receipt_deleted_sources to service_role;
create or replace function public.receipt_source_deleted(p_mailbox_id uuid,p_graph_id text,p_source_key text)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.receipt_deleted_sources where fingerprint=md5(jsonb_build_array(p_mailbox_id,p_graph_id,p_source_key)::text));
$$;
revoke all on function public.receipt_source_deleted(uuid,text,text) from public,anon,authenticated;
grant execute on function public.receipt_source_deleted(uuid,text,text) to service_role;
create table if not exists public.receipt_file_deletions(
 id uuid primary key default gen_random_uuid(),receipt_id uuid not null,created_by uuid not null references auth.users(id),
 bucket text not null check(bucket in('receipt-originals','receipt-quarantine')),path text not null,
 created_at timestamptz not null default now(),last_error text,unique(bucket,path)
);
alter table public.receipt_file_deletions enable row level security;
revoke all on public.receipt_file_deletions from public,anon,authenticated;
grant all on public.receipt_file_deletions to service_role;
create or replace function public.delete_unbooked_receipt(p_id uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.receipt_candidates%rowtype;e public.receipt_emails%rowtype;dependent record;file record;
begin
 if auth.uid() is null then raise exception 'Sign in before deleting a receipt';end if;
 select * into r from public.receipt_candidates where id=p_id for update;
 if not found then return jsonb_build_object('deleted',true);end if;
 if not coalesce(public.can_read_receipt(r.id),false) then raise exception 'Receipt not accessible';end if;
 select * into e from public.receipt_emails where id=r.email_id;
 if not (coalesce(public.can_write(r.workspace_id),false) or coalesce(public.can_review_receipt_mailbox(e.mailbox_id),false)) then raise exception 'No permission to delete this receipt';end if;
 if r.revision<>p_revision then raise exception 'Receipt changed. Reopen it before deleting';end if;
 if r.status='booked' or r.transaction_id is not null
  or exists(select 1 from public.receipt_revisions where receipt_id=r.id and (snapshot->>'status'='booked' or nullif(snapshot->>'transaction_id','') is not null))
  or exists(select 1 from public.receipt_learning_rules where source_receipt_id=r.id)
  or exists(select 1 from public.receipt_candidates where duplicate_of=r.id and (status='booked' or transaction_id is not null)) then
  raise exception 'Booked receipts and documents supporting a booked receipt cannot be permanently deleted. Use an accounting correction';
 end if;
 -- Preserve no invoice facts in the re-import blocker, only a one-way source fingerprint.
 if e.id is not null then
  insert into public.receipt_deleted_sources(fingerprint) values(md5(jsonb_build_array(e.mailbox_id,e.graph_id,r.source_key)::text)) on conflict do nothing;
 end if;
 for file in
  select coalesce(r.file_bucket,'receipt-originals') as bucket,r.file_path as path where r.file_path is not null
  union select coalesce(snapshot->>'file_bucket','receipt-originals'),snapshot->>'file_path' from public.receipt_revisions where receipt_id=r.id and snapshot->>'file_path' is not null
 loop
  if file.bucket in('receipt-originals','receipt-quarantine') and not exists(select 1 from public.receipt_candidates x where x.id<>r.id and x.file_bucket=file.bucket and x.file_path=file.path) then
   insert into public.receipt_file_deletions(receipt_id,created_by,bucket,path) values(r.id,auth.uid(),file.bucket,file.path) on conflict(bucket,path) do nothing;
  end if;
 end loop;
 for dependent in select * from public.receipt_candidates where duplicate_of=r.id for update loop
  if dependent.status='booked' or dependent.transaction_id is not null then raise exception 'A booked receipt references this document; use a correction';end if;
  insert into public.receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor)
  values(dependent.id,dependent.workspace_id,dependent.revision,to_jsonb(dependent),'Unbooked duplicate source permanently removed',auth.uid());
  update public.receipt_candidates set duplicate_of=null,revision=revision+1,updated_at=now() where id=dependent.id;
 end loop;
 delete from public.receipt_processing_events where receipt_id=r.id;
 delete from public.receipt_ai_usage where receipt_id=r.id;
 delete from public.receipt_revisions where receipt_id=r.id;
 delete from public.audit_events where entity_type='receipt' and entity_id=r.id;
 delete from public.receipt_candidates where id=r.id;
 if e.id is not null and not exists(select 1 from public.receipt_candidates where email_id=e.id) then
  insert into public.receipt_deleted_sources(fingerprint) values(md5(jsonb_build_array(e.mailbox_id,e.graph_id,'*')::text)) on conflict do nothing;
  delete from public.receipt_processing_events where email_id=e.id;
  delete from public.receipt_emails where id=e.id;
 end if;
 if r.workspace_id is not null then
  insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
  values(r.workspace_id,'receipt_deletion',r.id,'deleted_unbooked_receipt',auth.uid(),'{}');
 end if;
 return jsonb_build_object('deleted',true);
end $$;
revoke all on function public.delete_unbooked_receipt(uuid,integer) from public,anon;
grant execute on function public.delete_unbooked_receipt(uuid,integer) to authenticated;
commit;
notify pgrst, 'reload schema';
select to_regclass('public.receipt_inbox_items') is not null as inbox_month_tabs,
 to_regprocedure('public.delete_unbooked_receipt(uuid,integer)') is not null as permanent_unbooked_deletion;

-- Shared cent-exact expense booking; receipt-wide Privatanteil is Austrian-only.
begin;
create or replace function public.receipt_private_amounts(p_lines jsonb,p_percent numeric,p_fx numeric default 1)
returns numeric[] language plpgsql immutable set search_path=public as $$
declare result numeric[];
begin
 if p_percent is null or p_percent not between 0 and 100 or p_percent<>round(p_percent,2) then raise exception 'Privatanteil must be between 0 and 100, with up to two decimals';end if;
 if p_fx is null or p_fx<=0 or p_fx::text in('NaN','Infinity','-Infinity') then raise exception 'Enter a valid exchange rate';end if;
 with amounts as (
  select x.idx,round((x.line->>'gross')::numeric*p_fx,2)*100 as cents from jsonb_array_elements(p_lines) with ordinality x(line,idx)
 ), shares as (
  select idx,cents,floor(cents*p_percent/100) as whole,cents*p_percent/100-floor(cents*p_percent/100) as remainder from amounts
 ), ranked as (
  select *,row_number() over(order by remainder desc,idx) as rank,
   round(sum(cents) over()*p_percent/100)-sum(whole) over() as remaining from shares
 ) select array_agg((whole+case when rank<=remaining then 1 else 0 end)/100 order by idx) into result from ranked;
 return result;
end $$;
revoke all on function public.receipt_private_amounts(jsonb,numeric,numeric) from public,anon;
grant execute on function public.receipt_private_amounts(jsonb,numeric,numeric) to authenticated,service_role;
create or replace function public.book_receipt(p_id uuid,p_revision integer,p_reason text default 'Reviewed and booked') returns uuid
language plpgsql security definer set search_path=public as $$
declare r receipt_candidates%rowtype; t uuid; l jsonb; n integer:=0; total numeric:=0; gross numeric; tax numeric; private_amount numeric; recovery numeric; expense numeric; deductible numeric; private_pct numeric; deduct_pct numeric; recovery_pct numeric; a uuid; contra uuid; vat_a uuid; private_a uuid; nondeduct_a uuid; vcode uuid; fx numeric; base text; yr uuid;centre uuid;company_country text;global_private numeric;private_amounts numeric[];receipt_index integer:=0;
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
 if vcode is not null and not exists(select 1 from vat_codes where id=vcode and workspace_id=r.workspace_id and applies_to in('purchases','both')) then raise exception 'VAT code belongs to another company or is not for purchases';end if;
 if (tax>0 or private_pct>0 or deduct_pct<100) and nullif(trim(r.booking->>'tax_reason'),'') is null then raise exception 'Document tax treatment and business purpose';end if;
 total:=total+gross;
 private_amount:=case when private_amounts is not null then private_amounts[receipt_index] else round(gross*fx*private_pct/100,2) end;
 recovery:=least(round(tax*fx*(1-private_pct/100)*recovery_pct/100,2),greatest(0,round(gross*fx,2)-private_amount));
 expense:=round(gross*fx,2)-private_amount-recovery;
 deductible:=round(expense*deduct_pct/100,2);
 if deductible>0 then n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,vat_code_id,memo) values(r.workspace_id,t,n,a,deductible,round((gross-tax)*fx*(1-private_pct/100),2),recovery,vcode,coalesce(nullif(trim(l->>'description'),''),r.description));end if;
 if expense-deductible>0 then
 if not exists(select 1 from accounts where id=nondeduct_a and workspace_id=r.workspace_id and is_active and type='expense') then raise exception 'Select non-deductible expense account';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,memo)values(r.workspace_id,t,n,nondeduct_a,expense-deductible,'Non-deductible business expense');end if;
 if private_amount>0 then
 if not exists(select 1 from accounts where id=private_a and workspace_id=r.workspace_id and is_active and type in('equity','asset','liability')) then raise exception 'Select private / shareholder clearing account';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,memo)values(r.workspace_id,t,n,private_a,private_amount,'Private share');end if;
 if recovery>0 then
 if not exists(select 1 from accounts where id=vat_a and workspace_id=r.workspace_id and is_active and type='asset') then raise exception 'Select input VAT account';end if;
 n:=n+1;insert into transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,memo)values(r.workspace_id,t,n,vat_a,recovery,'Recoverable input VAT');end if;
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

create or replace function public.create_manual_expense(p_workspace_id uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare receipt_id uuid:=gen_random_uuid();supplier uuid;vendor text;txn uuid;centre uuid;booking jsonb;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'No write access to this company';end if;
 supplier:=nullif(p_data->>'supplier_id','')::uuid;vendor:=nullif(trim(p_data->>'vendor'),'');
 if supplier is not null then
  select coalesce(nullif(company_name,''),name) into vendor from public.counterparties where id=supplier and workspace_id=p_workspace_id and kind in('vendor','both');
  if not found then raise exception 'Choose a supplier in this company';end if;
 end if;
 centre:=nullif(p_data->>'cost_center_id','')::uuid;
 if centre is not null and not exists(select 1 from public.cost_centers where id=centre and workspace_id=p_workspace_id and is_active) then raise exception 'Choose an active cost centre in this company';end if;
 booking:=coalesce(p_data->'booking','{}')||jsonb_build_object('cost_center_id',centre);
 if exists(select 1 from jsonb_array_elements(coalesce(booking->'lines','[]')) l where nullif(l->>'vat_code_id','') is null) then raise exception 'Choose a purchase VAT code for every subamount, including zero VAT';end if;
 insert into public.receipt_candidates(id,workspace_id,supplier_id,source_key,vendor,invoice_number,document_date,currency,gross_amount,description,booking,status,extraction,extraction_method,trip_id,trip_expense_category)
 values(receipt_id,p_workspace_id,supplier,'manual:'||receipt_id::text,vendor,nullif(trim(p_data->>'invoice_number'),''),
  nullif(p_data->>'document_date','')::date,upper(p_data->>'currency'),nullif(p_data->>'gross_amount','')::numeric,
  coalesce(p_data->>'description',''),booking,'needs_review','{"source":"manual_entry","reviewed":true}','manual_entry',nullif(p_data->>'trip_id','')::uuid,coalesce(p_data->>'trip_expense_category','other'));
 txn:=public.book_receipt(receipt_id,0,'Manually entered and reviewed expense');
 return txn;
end $$;
revoke all on function public.create_manual_expense(uuid,jsonb) from public,anon;
grant execute on function public.create_manual_expense(uuid,jsonb) to authenticated;
create or replace function public.receipt_prefill(p_workspace_id uuid,p_vendor text,p_currency text,p_amount numeric,p_description text)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare templates jsonb[]; source_id uuid;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'Not authorized';end if;
 if nullif(trim(p_vendor),'') is null or nullif(trim(p_description),'') is null or p_amount<=0 then return null;end if;
 select array_agg(distinct jsonb_strip_nulls(booking-'fx_rate'-'duplicate_override_reason'-'cost_center_id')) into templates
 from public.receipt_candidates
 where workspace_id=p_workspace_id and status='booked' and currency=p_currency and gross_amount=p_amount
   and lower(regexp_replace(trim(vendor),'\s+',' ','g'))=lower(regexp_replace(trim(p_vendor),'\s+',' ','g'))
   and lower(regexp_replace(trim(description),'\s+',' ','g'))=lower(regexp_replace(trim(p_description),'\s+',' ','g'));
 -- Conflicting confirmed treatments are deliberately left for the reviewer.
 if cardinality(templates) is distinct from 1 then return null;end if;
 select id into source_id from public.receipt_candidates
 where workspace_id=p_workspace_id and status='booked' and currency=p_currency and gross_amount=p_amount
   and lower(regexp_replace(trim(vendor),'\s+',' ','g'))=lower(regexp_replace(trim(p_vendor),'\s+',' ','g'))
   and lower(regexp_replace(trim(description),'\s+',' ','g'))=lower(regexp_replace(trim(p_description),'\s+',' ','g'))
 order by updated_at desc,id limit 1;
 if not exists(select 1 from public.accounts where id=nullif(templates[1]->>'counter_account_id','')::uuid and workspace_id=p_workspace_id and is_active) then return null;end if;
 if exists(select 1 from jsonb_array_elements(templates[1]->'lines') l where
  not exists(select 1 from public.accounts a where a.id=nullif(l->>'account_id','')::uuid and a.workspace_id=p_workspace_id and a.is_active)
  or (nullif(l->>'vat_code_id','') is not null and not exists(select 1 from public.vat_codes v where v.id=(l->>'vat_code_id')::uuid and v.workspace_id=p_workspace_id and v.applies_to in('purchases','both')))) then return null;end if;
 return jsonb_build_object('source_receipt_id',source_id,'booking',templates[1]);
end $$;
revoke all on function public.receipt_prefill(uuid,text,text,numeric,text) from public,anon;
grant execute on function public.receipt_prefill(uuid,text,text,numeric,text) to authenticated;


commit;
notify pgrst, 'reload schema';
select to_regprocedure('public.create_manual_expense(uuid,jsonb)') is not null as manual_expense_splits,
 to_regprocedure('public.receipt_private_amounts(jsonb,numeric,numeric)') is not null as eu_privatanteil;

select to_regclass('public.receipt_inbox_items') is not null as inbox_month_tabs,
 to_regprocedure('public.delete_unbooked_receipt(uuid,integer)') is not null as permanent_unbooked_deletion,
 to_regprocedure('public.create_manual_expense(uuid,jsonb)') is not null as manual_expense_splits,
 to_regprocedure('public.receipt_private_amounts(jsonb,numeric,numeric)') is not null as eu_privatanteil;
