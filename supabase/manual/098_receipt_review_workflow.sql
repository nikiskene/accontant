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
