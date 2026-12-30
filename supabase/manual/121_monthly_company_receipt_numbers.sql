-- Owner-run activation after 119. Existing issued numbers and posted ledger entries stay unchanged.
begin;
create table if not exists public.receipt_monthly_reference_counters (
 workspace_id uuid not null references public.workspaces(id),
 receipt_month date not null check(receipt_month=date_trunc('month',receipt_month::timestamp)::date),
 last_number bigint not null check(last_number>0),
 primary key(workspace_id,receipt_month)
);
alter table public.receipt_monthly_reference_counters enable row level security;
revoke all on public.receipt_monthly_reference_counters from public,anon,authenticated;

create or replace function public.assign_receipt_reference() returns trigger
language plpgsql security definer set search_path=public as $$
declare next_number bigint;number_month date;company_prefix text;previous_reference text;
begin
 if tg_op='UPDATE' then
  previous_reference:=old.receipt_reference;
  if new.receipt_reference is distinct from old.receipt_reference then raise exception 'Receipt numbers are assigned by Samly';end if;
  if new.workspace_id is distinct from old.workspace_id then
   if old.status='booked' then raise exception 'A booked receipt cannot move to another company';end if;
   new.receipt_reference:=null;
  elsif new.status<>'booked' and new.document_date is not null
    and date_trunc('month',new.document_date::timestamp) is distinct from date_trunc('month',old.document_date::timestamp) then
   -- An unbooked receipt moved to another month needs that month's reference.
   new.receipt_reference:=null;
  end if;
 else new.receipt_reference:=null;end if;
 if new.receipt_reference is null and new.workspace_id is not null and new.document_date is not null and new.status<>'booked' then
  number_month:=date_trunc('month',new.document_date::timestamp)::date;
  select case when country='AT' then 'EU' when country='AE' then 'FZCO' else 'CO' end
   into company_prefix from public.workspaces where id=new.workspace_id;
  if not found then raise exception 'Receipt company not found';end if;
  insert into public.receipt_monthly_reference_counters(workspace_id,receipt_month,last_number)
   values(new.workspace_id,number_month,1)
   on conflict(workspace_id,receipt_month) do update
    set last_number=public.receipt_monthly_reference_counters.last_number+1
   returning last_number into next_number;
  new.receipt_reference:=company_prefix||'-'||to_char(number_month,'YYYY-MM')||'-'||lpad(next_number::text,greatest(4,length(next_number::text)),'0');
  insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
   values(new.workspace_id,'receipt',new.id,'reference_assigned',auth.uid(),jsonb_build_object(
    'receipt_reference',new.receipt_reference,'previous_reference',previous_reference,
    'receipt_month',number_month,'company_prefix',company_prefix));
 end if;
 return new;
end $$;
revoke all on function public.assign_receipt_reference() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
select to_regclass('public.receipt_monthly_reference_counters') is not null
 and position('receipt_monthly_reference_counters' in pg_get_functiondef('public.assign_receipt_reference()'::regprocedure))>0
 as monthly_company_receipt_numbering_ready;
