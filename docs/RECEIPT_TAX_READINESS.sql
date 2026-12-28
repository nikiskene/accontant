-- SAMLY RECEIPT / TRIP READINESS: one owner-run bundle, scripts 097 -> 098 -> 099.
-- Database: samly.cc / ndktajhxihahgfdcsuij. Run before deploying the new functions/frontend.
do $$ begin
 if to_regprocedure('public.pl_currency_amount(numeric,text,text,date)') is null
 or to_regprocedure('public.create_trip_with_allowances(uuid,text,text,text,date,date,jsonb,uuid,uuid)') is null then
  raise exception 'Existing currency and travel-allowance foundation is missing. Apply scripts 094 and 095 first';
 end if;
end $$;
-- Run once in Supabase SQL Editor. Keeps posted receipts and ambiguous evidence untouched.
begin;
do $$
declare mapping public.receipt_aliases%rowtype; r record; aliases uuid[];
begin
 select * into strict mapping from public.receipt_aliases where alias='eu@iacy.com';
 if not exists(select 1 from public.workspaces where id=mapping.workspace_id and country='AT' and legal_name='Nikolaus SKENE') then
  raise exception 'EU alias does not target the expected EU entity';
 end if;
 if exists(select 1 from public.receipt_aliases where alias='iacyeu@iacy.com' and (workspace_id<>mapping.workspace_id or mailbox_id<>mapping.mailbox_id)) then
  raise exception 'Legacy alias already has a conflicting mapping';
 end if;
 insert into public.receipt_aliases(alias,mailbox_id,workspace_id)
 values('iacyeu@iacy.com',mapping.mailbox_id,mapping.workspace_id) on conflict(alias) do nothing;
 for r in
  select c.* from public.receipt_candidates c join public.receipt_emails e on e.id=c.email_id
  where e.mailbox_id=mapping.mailbox_id and c.workspace_id is null and c.transaction_id is null
    and c.status in('received','needs_review','failed')
    and exists(select 1 from jsonb_array_elements(coalesce(c.entity_evidence->'evidence','[]')) h,
      lateral regexp_matches(lower(h->>'value'),'[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9.-]+','g') a(address)
      where a.address[1]='iacyeu@iacy.com')
  for update of c
 loop
  select array_agg(distinct a.workspace_id) into aliases
  from jsonb_array_elements(coalesce(r.entity_evidence->'evidence','[]')) h,
    lateral regexp_matches(lower(h->>'value'),'[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9.-]+','g') matched_address(address)
    join public.receipt_aliases a on a.alias=matched_address.address[1] and a.mailbox_id=mapping.mailbox_id;
  if cardinality(aliases) is distinct from 1 or aliases[1]<>mapping.workspace_id then continue; end if;
  insert into public.receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor)
  values(r.id,r.workspace_id,r.revision,to_jsonb(r),'Map confirmed legacy iacyeu alias to EU entity',auth.uid());
  update public.receipt_candidates set workspace_id=mapping.workspace_id,receiving_alias='iacyeu@iacy.com',
   entity_evidence=entity_evidence||jsonb_build_object('workspace_id',mapping.workspace_id,'receiving_alias','iacyeu@iacy.com','confidence',1),
   review_reasons=array_remove(review_reasons,'Receiving alias unknown or conflicting'),
   confidence=confidence||'{"entity":1}'::jsonb,revision=revision+1,updated_at=now() where id=r.id;
  insert into public.receipt_processing_events(receipt_id,event,details)
  values(r.id,'legacy_alias_matched',jsonb_build_object('alias','iacyeu@iacy.com','workspace_id',mapping.workspace_id));
 end loop;
end $$;
commit;
select a.alias,w.legal_name from public.receipt_aliases a join public.workspaces w on w.id=a.workspace_id
where a.alias in('eu@iacy.com','iacyeu@iacy.com','fzco@iacy.com') order by a.alias;
select status,count(*) from public.receipt_candidates where receiving_alias='iacyeu@iacy.com' group by status;

-- Run after 097. Adds safe recurring prefill, source retention and single-entity trip links.
begin;
update public.receipt_candidates set failure_reason=null where status='needs_review' and failure_reason='unsupported Unicode escape sequence \u0000 cannot be converted to text.';
alter table public.receipt_candidates add column if not exists file_bucket text not null default 'receipt-originals',
 add column if not exists trip_id uuid references public.trips(id),
 add column if not exists trip_expense_category text not null default 'other' check(trip_expense_category in('other','accommodation','meals','incidentals'));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('receipt-quarantine','receipt-quarantine',false,20971520,array['application/octet-stream']) on conflict(id) do nothing;
drop policy if exists receipt_quarantine_read on storage.objects;
create policy receipt_quarantine_read on storage.objects for select to authenticated using(
 bucket_id='receipt-quarantine' and exists(select 1 from public.receipt_candidates r where r.file_path=name and public.can_read_receipt(r.id)));

create or replace function public.receipt_prefill(p_workspace_id uuid,p_vendor text,p_currency text,p_amount numeric,p_description text)
returns jsonb language plpgsql stable security invoker set search_path=public as $$
declare templates jsonb[]; source_id uuid;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'Not authorized';end if;
 if nullif(trim(p_vendor),'') is null or nullif(trim(p_description),'') is null or p_amount<=0 then return null;end if;
 select array_agg(distinct (booking-'fx_rate'-'duplicate_override_reason')) into templates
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

create or replace function public.guard_receipt_trip() returns trigger language plpgsql security definer set search_path=public as $$
declare trip public.trips%rowtype;
begin
 if new.trip_id is not null then
  select * into trip from public.trips where id=new.trip_id for update;
  if not found or trip.workspace_id is distinct from new.workspace_id then raise exception 'Choose a trip in the selected company';end if;
  if new.status not in('duplicate','ignored') and exists(select 1 from public.trip_expenses e where e.trip_id=new.trip_id and
    ((new.trip_expense_category='accommodation' and e.allowance_kind='nightly' and e.gross_amount>0) or
     (new.trip_expense_category in('meals','incidentals') and e.allowance_kind='daily' and trip.allowance_snapshot->>'currency'='AED'))) then
    raise exception 'This receipt overlaps the trip allowance. Use actual costs or remove the overlapping allowance first';
  end if;
  if (tg_op='INSERT' or new.trip_id is distinct from old.trip_id) and trip.status<>'draft' then raise exception 'Choose a draft trip; submitted or filed trips are locked';end if;
 end if;
 return new;
end $$;
drop trigger if exists receipt_trip_guard on public.receipt_candidates;
create trigger receipt_trip_guard before insert or update of trip_id,workspace_id,trip_expense_category,status on public.receipt_candidates
for each row execute function public.guard_receipt_trip();
create or replace function public.link_booked_receipt_trip() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status='booked' and new.transaction_id is not null then
  update public.transaction_lines set trip_id=new.trip_id where transaction_id=new.transaction_id and workspace_id=new.workspace_id;
 end if;
 return new;
end $$;
drop trigger if exists receipt_link_booked_trip on public.receipt_candidates;
create trigger receipt_link_booked_trip after update of status on public.receipt_candidates for each row execute function public.link_booked_receipt_trip();
create or replace function public.lock_trip_entity() returns trigger language plpgsql set search_path=public as $$
begin
 if new.workspace_id is distinct from old.workspace_id then raise exception 'A trip belongs entirely to its original company. Create another trip for another company';end if;
 return new;
end $$;
drop trigger if exists trip_entity_lock on public.trips;
create trigger trip_entity_lock before update of workspace_id on public.trips for each row execute function public.lock_trip_entity();
create or replace function public.save_receipt(p_id uuid,p_revision integer,p_data jsonb,p_reason text) returns integer
language plpgsql security definer set search_path=public as $$
declare r receipt_candidates%rowtype; w uuid; e uuid; s uuid;
begin
 select * into r from receipt_candidates where id=p_id for update;
 if not found or not can_read_receipt(p_id) then raise exception 'Receipt not accessible'; end if;
 select mailbox_id into e from receipt_emails where id=r.email_id;
 if not coalesce(can_write(r.workspace_id),false) and not coalesce(can_review_receipt_mailbox(e),false) then raise exception 'Not authorized'; end if;
 if r.revision<>p_revision then raise exception 'Receipt changed; reload before saving'; end if;
 if r.status='booked' then raise exception 'Use Correct booking to reverse and replace a posted receipt'; end if;
 w:=nullif(p_data->>'workspace_id','')::uuid;
 if w is not null and not coalesce(can_write(w),false) then raise exception 'No write access to selected company'; end if;
 s:=nullif(p_data->>'supplier_id','')::uuid;
 if s is not null and not exists(select 1 from counterparties where id=s and workspace_id=w and kind in('vendor','both')) then
   raise exception 'Selected supplier does not belong to this company';
 end if;
 if nullif(trim(p_reason),'') is null then raise exception 'A change reason is required'; end if;
 insert into receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor)
 values(r.id,r.workspace_id,r.revision,to_jsonb(r),p_reason,auth.uid());
 update receipt_candidates set workspace_id=w,supplier_id=s,vendor=nullif(trim(p_data->>'vendor'),''),invoice_number=nullif(trim(p_data->>'invoice_number'),''),
 document_date=nullif(p_data->>'document_date','')::date,due_date=nullif(p_data->>'due_date','')::date,currency=upper(nullif(p_data->>'currency','')),
 gross_amount=nullif(p_data->>'gross_amount','')::numeric,description=coalesce(p_data->>'description',''),booking=coalesce(p_data->'booking','{}'),
 trip_id=nullif(p_data->>'trip_id','')::uuid,trip_expense_category=coalesce(p_data->>'trip_expense_category','other'),status='needs_review',failure_reason=null,revision=revision+1,updated_at=now() where id=p_id;
 return r.revision+1;
end $$;


revoke all on function public.guard_receipt_trip(),public.link_booked_receipt_trip(),public.lock_trip_entity() from public,anon,authenticated;

create or replace function public.receipt_dated_fx(p_workspace_id uuid,p_currency text,p_date date)
returns numeric language plpgsql stable security invoker set search_path=public as $$
declare base text;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'Not authorized';end if;
 select base_currency into base from public.workspaces where id=p_workspace_id;
 return public.pl_currency_amount(1,p_currency,base,p_date);
exception when raise_exception then
 if SQLERRM like 'Missing exchange rate:%' then return null;end if;
 raise;
end $$;
revoke all on function public.receipt_dated_fx(uuid,text,date) from public,anon;
grant execute on function public.receipt_dated_fx(uuid,text,date) to authenticated;

create or replace function public.assign_receipt_company(p_ids uuid[],p_workspace_id uuid)
returns integer language plpgsql security definer set search_path=public as $$
declare r public.receipt_candidates%rowtype; assigned integer:=0;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'Not authorized';end if;
 if cardinality(p_ids) is null or cardinality(p_ids)>50 then raise exception 'Choose up to 50 receipts';end if;
 for r in select * from public.receipt_candidates where id=any(p_ids) order by id for update loop
  if not public.can_read_receipt(r.id) or r.workspace_id is not null or r.status not in('needs_review','failed') or r.transaction_id is not null then
   raise exception 'Only accessible, unassigned, unbooked receipts can be assigned together';
  end if;
  if not exists(select 1 from public.receipt_emails e where e.id=r.email_id and public.can_review_receipt_mailbox(e.mailbox_id)) then raise exception 'Mailbox review access required';end if;
  insert into public.receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor)
  values(r.id,r.workspace_id,r.revision,to_jsonb(r),'Manually assign company to selected receipts',auth.uid());
  update public.receipt_candidates set workspace_id=p_workspace_id,supplier_id=null,trip_id=null,
   entity_evidence=entity_evidence||jsonb_build_object('manual_company',p_workspace_id,'confirmed_by',auth.uid()),
   review_reasons=array_remove(review_reasons,'Receiving alias unknown or conflicting'),
   booking='{}'::jsonb,revision=revision+1,updated_at=now() where id=r.id;
  assigned:=assigned+1;
 end loop;
 return assigned;
end $$;
revoke all on function public.assign_receipt_company(uuid[],uuid) from public,anon;
grant execute on function public.assign_receipt_company(uuid[],uuid) to authenticated;

create or replace function public.guard_trip_receipt_allowance_overlap() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.allowance_kind is not null and new.gross_amount>0 and exists(
  select 1 from public.receipt_candidates c join public.trips t on t.id=c.trip_id
  where c.trip_id=new.trip_id and c.status not in('duplicate','ignored') and
   ((new.allowance_kind='nightly' and c.trip_expense_category='accommodation') or
    (new.allowance_kind='daily' and t.allowance_snapshot->>'currency'='AED' and c.trip_expense_category in('meals','incidentals')))
 ) then raise exception 'Receipt inbox already contains overlapping actual costs for this trip. Review actuals before adding allowances';end if;
 return new;
end $$;
drop trigger if exists trip_receipt_allowance_overlap on public.trip_expenses;
create trigger trip_receipt_allowance_overlap before insert or update of allowance_kind,gross_amount,trip_id on public.trip_expenses
for each row execute function public.guard_trip_receipt_allowance_overlap();
revoke all on function public.guard_trip_receipt_allowance_overlap() from public,anon,authenticated;


create or replace function public.receipt_dedication_choices(p_workspace_id uuid,p_vendor text,p_currency text,p_amount numeric)
returns table(description text) language sql stable security invoker set search_path=public as $$
 select c.description from public.receipt_candidates c
 where coalesce(public.can_write(p_workspace_id),false) and c.workspace_id=p_workspace_id and c.status='booked'
  and c.currency=p_currency and c.gross_amount=p_amount and nullif(trim(c.description),'') is not null
  and lower(regexp_replace(trim(c.vendor),'\s+',' ','g'))=lower(regexp_replace(trim(p_vendor),'\s+',' ','g'))
 group by c.description order by max(c.updated_at) desc limit 20;
$$;
revoke all on function public.receipt_dedication_choices(uuid,text,text,numeric) from public,anon;
grant execute on function public.receipt_dedication_choices(uuid,text,text,numeric) to authenticated;

commit;

-- Run after 098. Report and post in the trip entity's currency; never add unlike native currencies.
begin;
alter table public.trip_expenses add column if not exists amount_company numeric,
 add column if not exists company_currency text;
create or replace function public.trip_company_amount(p_amount numeric,p_currency text,p_base text,p_date date)
returns numeric language plpgsql stable security invoker set search_path=public as $$
begin
 return round(public.pl_currency_amount(p_amount,p_currency,p_base,p_date),2);
exception when raise_exception then
 -- A missing conversion remains visible as pending; it is never reported as zero.
 if SQLERRM like 'Missing exchange rate:%' then return null;end if;
 raise;
end $$;
create or replace function public.trip_report_rows(p_workspace_id uuid,p_trip_id uuid)
returns table(trip_expense_id uuid,expense_date date,merchant text,description text,gross_amount numeric,
 currency text,amount_company numeric,reporting_currency text,status text,source text)
language plpgsql stable security invoker set search_path=public as $$
begin
 if auth.uid() is null or not coalesce(public.is_workspace_member(p_workspace_id),false) then raise exception 'Not authorized';end if;
 if not exists(select 1 from public.trips where id=p_trip_id and workspace_id=p_workspace_id) then raise exception 'Trip does not belong to selected company';end if;
 return query
 select te.id,te.expense_date,te.merchant,te.description,te.gross_amount,te.currency,
   case when te.company_currency=w.base_currency and te.transaction_id is not null then te.amount_company
    when w.base_currency='AED' and te.transaction_id is not null then te.amount_aed
    else public.trip_company_amount(te.gross_amount,te.currency,w.base_currency,te.expense_date) end,
   w.base_currency,te.status,'trip_expense'::text
 from public.trip_expenses te join public.workspaces w on w.id=te.workspace_id
 where te.trip_id=p_trip_id and te.workspace_id=p_workspace_id
 union all
 select c.id,c.document_date,c.vendor,c.description,c.gross_amount,c.currency,
   round(c.gross_amount*case when c.currency=w.base_currency then 1 else nullif(c.booking->>'fx_rate','')::numeric end,2),
   w.base_currency,c.status,'receipt_inbox'::text
 from public.receipt_candidates c join public.workspaces w on w.id=c.workspace_id
 where c.trip_id=p_trip_id and c.workspace_id=p_workspace_id and c.status='booked';
end $$;
revoke all on function public.trip_company_amount(numeric,text,text,date),public.trip_report_rows(uuid,uuid) from public,anon;
grant execute on function public.trip_company_amount(numeric,text,text,date),public.trip_report_rows(uuid,uuid) to authenticated;
create or replace function public.prepare_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_id uuid;
  v_status text;
  v_expense_count integer;
  v_missing_classification integer;
  v_missing_conversion integer;
  v_base text;
begin
  select workspace_id, status
  into v_workspace_id, v_status
  from public.trips
  where id = p_trip_id
  for update;

  if not found then
    raise exception 'Trip not found: %', p_trip_id;
  end if;

  if auth.uid() is null or not coalesce(public.can_write(v_workspace_id),false) then
    raise exception 'Not authorized to prepare trip %', p_trip_id;
  end if;

  if v_status <> 'draft' then
    raise exception 'Trip % must be draft to prepare; current status is %',
      p_trip_id, v_status;
  end if;

  select base_currency into v_base from public.workspaces where id=v_workspace_id;
  if exists(select 1 from public.receipt_candidates where trip_id=p_trip_id and status not in('booked','duplicate','ignored')) then
    raise exception 'Review and book the receipts linked to this trip first';
  end if;
  if exists(select 1 from public.trip_expenses te where te.trip_id=p_trip_id and (
    te.workspace_id<>v_workspace_id or te.gross_amount is null or te.gross_amount<=0 or te.gross_amount::text in('NaN','Infinity','-Infinity') or
    not exists(select 1 from public.accounts a where a.id=te.account_id and a.workspace_id=v_workspace_id and a.is_active and a.type in('expense','cogs','asset')) or
    not exists(select 1 from public.vat_codes vc where vc.id=te.vat_code_id and vc.workspace_id=v_workspace_id and vc.applies_to in('purchases','both')))) then
    raise exception 'Choose valid expense accounts and purchase VAT codes in the trip company';
  end if;
  select
    count(*),
    count(*) filter (where account_id is null or vat_code_id is null),
    count(*) filter (where public.trip_company_amount(gross_amount,currency,v_base,expense_date) is null)
  into v_expense_count, v_missing_classification, v_missing_conversion
  from public.trip_expenses
  where trip_id = p_trip_id;

  if v_expense_count = 0 and not exists(select 1 from public.receipt_candidates where trip_id=p_trip_id and status='booked') then
    raise exception 'Trip has no expenses or booked receipts';
  end if;

  if v_missing_classification > 0 then
    raise exception 'Trip % has % expense(s) missing account or VAT classification',
      p_trip_id, v_missing_classification;
  end if;

  if v_missing_conversion > 0 then
    raise exception 'Trip % has % expense(s) missing conversion to company currency',
      p_trip_id, v_missing_conversion;
  end if;

  update public.trip_expenses
  set status = 'submitted'
  where trip_id = p_trip_id
    and status in ('draft', 'reviewed');

  update public.trips
  set status = 'submitted'
  where id = p_trip_id;

  insert into public.audit_events (
    workspace_id, entity_type, entity_id, action, details, created_by
  ) values (
    v_workspace_id,
    'trip',
    p_trip_id,
    'prepared',
    jsonb_build_object('expense_count', v_expense_count),
    auth.uid()
  );
end;
$$;

create or replace function public.prepare_trip_for_submission(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.prepare_trip(p_trip_id);
end;
$$;

create or replace function public.submit_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_id uuid;
  v_trip_status text;
  v_trip_end_date date;
  v_trip_name text;
  v_clearing_account_id uuid;
  v_input_vat_account_id uuid;
  v_transaction_id uuid;
  v_expense_count integer;
  v_missing_classification integer;
  v_missing_conversion integer;
  v_base text;
  v_tax_year uuid;
  v_line_no integer := 0;
  v_total_company numeric := 0;
  v_rate_to_aed numeric;
  v_gross_company numeric;
  v_net_company numeric;
  v_vat_company numeric;
  v_expense record;
begin
  select workspace_id, status, end_date, name
  into v_workspace_id, v_trip_status, v_trip_end_date, v_trip_name
  from public.trips
  where id = p_trip_id
  for update;

  if not found then
    raise exception 'Trip not found: %', p_trip_id;
  end if;

  if auth.uid() is null or not coalesce(public.can_write(v_workspace_id),false) then
    raise exception 'Not authorized to file trip %', p_trip_id;
  end if;

  if v_trip_status <> 'submitted' then
    raise exception 'Trip % must be submitted to file; current status is %',
      p_trip_id, v_trip_status;
  end if;

  if exists (
    select 1
    from public.accounting_periods ap
    where ap.workspace_id = v_workspace_id
      and ap.status = 'locked'
      and v_trip_end_date between ap.period_start and ap.period_end
  ) then
    raise exception 'Trip % ends in a locked accounting period', p_trip_id;
  end if;

  if exists (
    select 1
    from public.trip_expenses
    where trip_id = p_trip_id
      and transaction_id is not null
  ) or exists (
    select 1
    from public.transactions
    where workspace_id = v_workspace_id
      and source = 'trip'
      and description = 'TRIP:' || p_trip_id::text
  ) then
    raise exception 'Trip % is already linked to a posting', p_trip_id;
  end if;

  select base_currency into v_base from public.workspaces where id=v_workspace_id;
  if exists(select 1 from public.receipt_candidates where trip_id=p_trip_id and status not in('booked','duplicate','ignored')) then
    raise exception 'Review and book the receipts linked to this trip first';
  end if;
  if exists(select 1 from public.trip_expenses te where te.trip_id=p_trip_id and (
    te.workspace_id<>v_workspace_id or te.gross_amount is null or te.gross_amount<=0 or te.gross_amount::text in('NaN','Infinity','-Infinity') or
    not exists(select 1 from public.accounts a where a.id=te.account_id and a.workspace_id=v_workspace_id and a.is_active and a.type in('expense','cogs','asset')) or
    not exists(select 1 from public.vat_codes vc where vc.id=te.vat_code_id and vc.workspace_id=v_workspace_id and vc.applies_to in('purchases','both')))) then
    raise exception 'Choose valid expense accounts and purchase VAT codes in the trip company';
  end if;
  select
    count(*),
    count(*) filter (where account_id is null or vat_code_id is null),
    count(*) filter (where public.trip_company_amount(gross_amount,currency,v_base,expense_date) is null)
  into v_expense_count, v_missing_classification, v_missing_conversion
  from public.trip_expenses
  where trip_id = p_trip_id;

  if v_expense_count = 0 then
    if not exists(select 1 from public.receipt_candidates where trip_id=p_trip_id and status='booked') then raise exception 'Trip has no expenses';end if;
    update public.trips set status='filed' where id=p_trip_id;
    insert into public.audit_events(workspace_id,entity_type,entity_id,action,details,created_by)
    values(v_workspace_id,'trip',p_trip_id,'filed',jsonb_build_object('source','already_booked_receipts'),auth.uid());
    return;
  end if;

  if v_missing_classification > 0 then
    raise exception 'Trip % has % expense(s) missing account or VAT classification',
      p_trip_id, v_missing_classification;
  end if;

  if v_missing_conversion > 0 then
    raise exception 'Trip % has % expense(s) missing conversion to company currency',
      p_trip_id, v_missing_conversion;
  end if;

  select default_trip_clearing_account_id
  into v_clearing_account_id
  from public.workspace_settings
  where workspace_id = v_workspace_id;

  if v_clearing_account_id is null or not exists (
    select 1 from public.accounts
    where id = v_clearing_account_id
      and workspace_id = v_workspace_id
      and is_active
  ) then
    raise exception 'Workspace % has no valid trip clearing account', v_workspace_id;
  end if;

  if exists (
    select 1
    from public.trip_expenses te
    join public.vat_codes vc on vc.id = te.vat_code_id
    where te.trip_id = p_trip_id
      and vc.vat_rate > 0
  ) then
    select id into v_input_vat_account_id
    from public.accounts
    where workspace_id = v_workspace_id
      and code = case when v_base='EUR' then '2500' else '2210' end
      and type='asset'
      and is_active
    limit 1;

    if v_input_vat_account_id is null then
      raise exception 'Workspace % requires a configured active input VAT account (AT 2500 / AE 2210)', v_workspace_id;
    end if;
  end if;

  select id into v_tax_year from public.tax_years where workspace_id=v_workspace_id and v_trip_end_date between start_date and end_date and status='open';
  if v_tax_year is null then raise exception 'An open tax year is required for this trip';end if;
  v_rate_to_aed:=public.pl_currency_amount(1,v_base,'AED',v_trip_end_date);
  insert into public.transactions (
    workspace_id,
    txn_date,
    txn_type,
    description,
    currency,
    status,
    source,
    tax_year_id
  ) values (
    v_workspace_id,
    v_trip_end_date,
    'journal',
    'TRIP:' || p_trip_id::text,
    v_base,
    'draft',
    'trip',
    v_tax_year
  ) returning id into v_transaction_id;

  for v_expense in
    select
      te.*,
      vc.vat_rate
    from public.trip_expenses te
    join public.vat_codes vc
      on vc.id = te.vat_code_id
     and vc.workspace_id = te.workspace_id
    join public.accounts a
      on a.id = te.account_id
     and a.workspace_id = te.workspace_id
     and a.is_active
    where te.trip_id = p_trip_id
    order by te.expense_date, te.id
  loop
    v_gross_company := public.trip_company_amount(v_expense.gross_amount,v_expense.currency,v_base,v_expense.expense_date);
    update public.trip_expenses set amount_company=v_gross_company,company_currency=v_base where id=v_expense.id;
    v_net_company := case
      when v_expense.vat_rate > 0
        then round(v_gross_company / (1 + v_expense.vat_rate), 2)
      else v_gross_company
    end;
    v_vat_company := v_gross_company - v_net_company;
    v_total_company := v_total_company + v_gross_company;

    v_line_no := v_line_no + 1;
    insert into public.transaction_lines (
      workspace_id, transaction_id, line_no, account_id, cost_center_id,
      trip_id, vat_code_id, counterparty_id, net_amount, vat_amount,
      amount, amount_aed, fx_rate_to_aed, memo
    ) values (
      v_workspace_id, v_transaction_id, v_line_no, v_expense.account_id,
      v_expense.cost_center_id, p_trip_id, v_expense.vat_code_id,
      v_expense.counterparty_id, v_net_company, 0,
      v_net_company,round(v_net_company*v_rate_to_aed,2),v_rate_to_aed,
      concat_ws(' - ', v_expense.merchant, v_expense.description)
    );

    if v_vat_company <> 0 then
      v_line_no := v_line_no + 1;
      insert into public.transaction_lines (
        workspace_id, transaction_id, line_no, account_id, cost_center_id,
        trip_id, vat_code_id, net_amount, vat_amount, amount,
        amount_aed, fx_rate_to_aed, memo
      ) values (
        v_workspace_id, v_transaction_id, v_line_no, v_input_vat_account_id,
        v_expense.cost_center_id, p_trip_id, v_expense.vat_code_id,
        0, v_vat_company, v_vat_company,round(v_vat_company*v_rate_to_aed,2),v_rate_to_aed,
        'Input VAT: ' || concat_ws(' - ', v_expense.merchant, v_expense.description)
      );
    end if;
  end loop;

  if v_line_no = 0 then
    raise exception 'Trip % produced no posting lines', p_trip_id;
  end if;

  v_line_no := v_line_no + 1;
  insert into public.transaction_lines (
    workspace_id, transaction_id, line_no, account_id, trip_id,
    net_amount, vat_amount, amount, amount_aed, fx_rate_to_aed, memo
  ) values (
    v_workspace_id, v_transaction_id, v_line_no, v_clearing_account_id,
    p_trip_id, -v_total_company, 0, -v_total_company,round(-v_total_company*v_rate_to_aed,2),v_rate_to_aed,
    'Trip clearing: ' || v_trip_name
  );

  if not public.is_transaction_balanced(v_transaction_id) then
    raise exception 'Trip % generated an unbalanced transaction', p_trip_id;
  end if;

  perform public.post_transaction(v_transaction_id, auth.uid());

  -- The deployed trip_expenses status constraint has no "posted" state.
  -- The linked posted transaction is the durable posting authority; the
  -- reviewed source expense remains submitted.
  update public.trip_expenses
  set transaction_id = v_transaction_id
  where trip_id = p_trip_id;

  update public.trips
  set status = 'filed'
  where id = p_trip_id;

  insert into public.audit_events (
    workspace_id, entity_type, entity_id, action, details, created_by
  ) values (
    v_workspace_id,
    'trip',
    p_trip_id,
    'filed',
    jsonb_build_object(
      'transaction_id', v_transaction_id,
      'expense_count', v_expense_count,
      'total_company', v_total_company, 'currency', v_base
    ),
    auth.uid()
  );
end;
$$;


revoke all on function public.prepare_trip(uuid),public.prepare_trip_for_submission(uuid),public.submit_trip(uuid) from public,anon;
grant execute on function public.prepare_trip(uuid),public.prepare_trip_for_submission(uuid),public.submit_trip(uuid) to authenticated;
commit;

-- Explains the actual allowance blocker; does not change policy dates or approved rates.
begin;
create or replace function public.save_trip_allowances(p_trip_id uuid,p_inputs jsonb,p_confirm boolean default false,p_account_id uuid default null,p_vat_code_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare trip public.trips%rowtype;snapshot jsonb;kind text;amount numeric;policy_start date;
begin
 select * into trip from public.trips where id=p_trip_id for update;
 if not found then raise exception 'Trip not found';end if;
 if auth.uid() is null or not coalesce(public.can_write(trip.workspace_id),false) then raise exception 'Not authorized';end if;
 if trip.status<>'draft' then raise exception 'Only draft trips can be changed';end if;
 if exists(select 1 from public.trip_expenses where trip_id=trip.id and allowance_kind is not null and (status<>'draft' or transaction_id is not null)) then raise exception 'Allowance entries are already submitted or posted';end if;
 delete from public.trip_expenses where trip_id=trip.id and allowance_kind is not null;
 update public.trips set allowance_inputs=coalesce(p_inputs,'{}') where id=trip.id returning allowance_snapshot into snapshot;
 if p_confirm then
  if snapshot->>'state' is distinct from 'draft' then
   select effective_from into policy_start from public.trip_travel_policies where workspace_id=trip.workspace_id;
   if snapshot->>'state'='actual_expenses' and policy_start is not null and trip.start_date<policy_start then
    raise exception 'This trip starts on %, before the company daily-allowance policy begins on %. Create the trip without the daily allowance and add actual receipts.',trip.start_date,policy_start;
   end if;
   raise exception '%',coalesce(nullif(snapshot->>'note',''),'Complete the allowance details and eligibility confirmation first');
  end if;
  if nullif(trim(trip.purpose),'') is null then raise exception 'Record the business purpose before confirming allowances';end if;
  if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=trip.workspace_id and is_active and type='expense') then raise exception 'Choose an active expense account in this company';end if;
  if not exists(select 1 from public.vat_codes where id=p_vat_code_id and workspace_id=trip.workspace_id and vat_rate=0 and applies_to in('purchases','both')) then raise exception 'Choose a zero-VAT purchase classification; input VAT needs separate review';end if;
  if (snapshot->>'nightly_total')::numeric>0 and exists(select 1 from public.trip_expenses where trip_id=trip.id and allowance_kind is null and expense_category='accommodation') then raise exception 'Hotel receipts already exist. Use actual lodging costs instead of also claiming the overnight flat rate';end if;
  if snapshot->>'currency'='AED' and exists(select 1 from public.trip_expenses where trip_id=trip.id and allowance_kind is null and expense_category in('meals','incidentals')) then raise exception 'Meal or incidental receipts already exist. Use actuals or remove the overlapping claims before applying per diem';end if;
  foreach kind in array array['daily','nightly'] loop
   amount:=(snapshot->>(kind||'_total'))::numeric;
   if amount>0 then
    insert into public.trip_expenses(workspace_id,trip_id,expense_date,merchant,description,gross_amount,currency,status,account_id,vat_code_id,allowance_kind,expense_category)
    values(trip.workspace_id,trip.id,trip.end_date,'Travel allowance',case when kind='daily' then 'Daily allowance (Taggeld)' else 'Overnight allowance (Nächtigungsgeld)' end||' — '||(snapshot->>'destination'),amount,snapshot->>'currency','draft',p_account_id,p_vat_code_id,kind,'allowance');
   end if;
  end loop;
 end if;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
 values(trip.workspace_id,'trip',trip.id,case when p_confirm then 'allowances_confirmed' else 'allowances_saved' end,auth.uid(),snapshot);
 return snapshot;
end $$;


revoke all on function public.save_trip_allowances(uuid,jsonb,boolean,uuid,uuid) from public,anon;
grant execute on function public.save_trip_allowances(uuid,jsonb,boolean,uuid,uuid) to authenticated;
commit;
notify pgrst, 'reload schema';

notify pgrst, 'reload schema';

-- Final read-only release handoff.
select jsonb_build_object(
 'aliases',(select jsonb_agg(jsonb_build_object('alias',a.alias,'company',w.legal_name) order by a.alias)
  from public.receipt_aliases a join public.workspaces w on w.id=a.workspace_id where a.alias in('eu@iacy.com','iacyeu@iacy.com','fzco@iacy.com')),
 'recurring_prefill',to_regprocedure('public.receipt_prefill(uuid,text,text,numeric,text)') is not null,
 'trip_report',to_regprocedure('public.trip_report_rows(uuid,uuid)') is not null,
 'private_quarantine',(select not public from storage.buckets where id='receipt-quarantine'),
 'unassigned_to_review',(select count(*) from public.receipt_candidates where workspace_id is null and status='needs_review'),
 'lost_and_found',(select count(*) from public.receipt_candidates where status='failed'),
 'cross_entity_trip_expenses',(select count(*) from public.trip_expenses e join public.trips t on t.id=e.trip_id where e.workspace_id<>t.workspace_id)
) as receipt_tax_readiness;
