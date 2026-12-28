-- Editable receipts while a trip is Open; Close trip atomically prepares and files it.
begin;
create or replace function public.edit_trip_expense(p_id uuid,p_expected jsonb,p_data jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare expense public.trip_expenses%rowtype; trip public.trips%rowtype; before_data jsonb; after_data jsonb;
begin
 select t.* into trip from public.trips t join public.trip_expenses e on e.trip_id=t.id where e.id=p_id for update of t;
 if not found or auth.uid() is null or not coalesce(public.can_write(trip.workspace_id),false) then raise exception 'Expense not accessible';end if;
 select * into expense from public.trip_expenses where id=p_id for update;
 if not found or expense.trip_id<>trip.id or expense.workspace_id<>trip.workspace_id then raise exception 'Receipt changed. Reopen it before saving';end if;
 if trip.status<>'draft' or expense.transaction_id is not null then raise exception 'This trip is closed or submitted. Its receipts are locked';end if;
 if expense.allowance_kind is not null then raise exception 'Edit calculated allowances in Daily and overnight allowances';end if;
 before_data:=jsonb_build_object('expense_date',expense.expense_date,'merchant',expense.merchant,'description',expense.description,
  'gross_amount',expense.gross_amount,'currency',expense.currency,'account_id',expense.account_id,'vat_code_id',expense.vat_code_id,'expense_category',expense.expense_category);
 if before_data is distinct from p_expected then raise exception 'This receipt changed. Reopen it before saving';end if;
 if nullif(p_data->>'expense_date','') is null or nullif(p_data->>'gross_amount','') is null or (p_data->>'gross_amount')::numeric<=0
  or p_data->>'gross_amount' in('NaN','Infinity','-Infinity') or coalesce(p_data->>'currency','') !~ '^[A-Z]{3}$' then raise exception 'Enter a receipt date, positive amount and valid currency';end if;
 if coalesce(p_data->>'expense_category','other') not in('other','accommodation','meals','incidentals') then raise exception 'Choose a valid expense category';end if;
 if not exists(select 1 from public.accounts where id=nullif(p_data->>'account_id','')::uuid and workspace_id=trip.workspace_id and is_active and type in('expense','cogs','asset')) then raise exception 'Choose an active expense account in this company';end if;
 if not exists(select 1 from public.vat_codes where id=nullif(p_data->>'vat_code_id','')::uuid and workspace_id=trip.workspace_id and applies_to in('purchases','both')) then raise exception 'Choose a purchase VAT code in this company';end if;
 update public.trip_expenses as e set expense_date=(p_data->>'expense_date')::date,merchant=nullif(trim(p_data->>'merchant'),''),
  description=nullif(trim(p_data->>'description'),''),gross_amount=(p_data->>'gross_amount')::numeric,currency=p_data->>'currency',
  account_id=(p_data->>'account_id')::uuid,vat_code_id=(p_data->>'vat_code_id')::uuid,
  expense_category=coalesce(p_data->>'expense_category','other'),amount_company=null,company_currency=null
 where id=p_id returning to_jsonb(e) into after_data;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
 values(trip.workspace_id,'trip_expense',p_id,'edited',auth.uid(),jsonb_build_object('before',to_jsonb(expense),'after',after_data));
end $$;
revoke all on function public.edit_trip_expense(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.edit_trip_expense(uuid,jsonb,jsonb) to authenticated;

create or replace function public.close_trip(p_trip_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare trip public.trips%rowtype;
begin
 select * into trip from public.trips where id=p_trip_id for update;
 if not found or auth.uid() is null or not coalesce(public.can_write(trip.workspace_id),false) then raise exception 'Trip not accessible';end if;
 if trip.status='filed' then return;end if;
 if trip.status='draft' then perform public.prepare_trip(p_trip_id);
 elsif trip.status<>'submitted' then raise exception 'Trip cannot be closed in this state';end if;
 perform public.submit_trip(p_trip_id);
end $$;
revoke all on function public.close_trip(uuid) from public,anon;
grant execute on function public.close_trip(uuid) to authenticated;

create or replace function public.guard_closed_trip_expense() returns trigger
language plpgsql security definer set search_path=public as $$
declare trip_state text;
begin
 if tg_op in('UPDATE','DELETE') then
  select status into trip_state from public.trips where id=old.trip_id for update;
  if trip_state<>'draft' or old.transaction_id is not null then raise exception 'This trip is closed or submitted. Its receipts are locked';end if;
 end if;
 if tg_op in('INSERT','UPDATE') then
  select status into trip_state from public.trips where id=new.trip_id for update;
  if trip_state<>'draft' then raise exception 'Only an open trip accepts new or changed receipts';end if;
  return new;
 end if;
 return old;
end $$;
drop trigger if exists closed_trip_expense_insert on public.trip_expenses;
create trigger closed_trip_expense_insert before insert or delete on public.trip_expenses for each row execute function public.guard_closed_trip_expense();
drop trigger if exists closed_trip_expense_update on public.trip_expenses;
create trigger closed_trip_expense_update before update of trip_id,workspace_id,expense_date,merchant,description,gross_amount,currency,account_id,vat_code_id,expense_category on public.trip_expenses
for each row execute function public.guard_closed_trip_expense();

create or replace function public.guard_closed_trip_receipt() returns trigger
language plpgsql security definer set search_path=public as $$
declare trip_state text;
begin
 if old.trip_id is not null then
  select status into trip_state from public.trips where id=old.trip_id for update;
  if trip_state is distinct from 'draft' then raise exception 'This trip is closed or submitted. Its receipts are locked';end if;
 end if;
 return new;
end $$;
drop trigger if exists closed_trip_receipt_update on public.receipt_candidates;
create trigger closed_trip_receipt_update before update of trip_id,workspace_id,vendor,supplier_id,invoice_number,document_date,due_date,currency,gross_amount,description,booking,status,trip_expense_category on public.receipt_candidates
for each row execute function public.guard_closed_trip_receipt();
revoke all on function public.guard_closed_trip_expense(),public.guard_closed_trip_receipt() from public,anon,authenticated;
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
   w.base_currency,te.status,case when te.allowance_kind is not null then 'trip_allowance' else 'trip_expense' end::text
 from public.trip_expenses te join public.workspaces w on w.id=te.workspace_id
 where te.trip_id=p_trip_id and te.workspace_id=p_workspace_id
 union all
 select c.id,c.document_date,c.vendor,c.description,c.gross_amount,c.currency,
   round(c.gross_amount*case when c.currency=w.base_currency then 1 else nullif(c.booking->>'fx_rate','')::numeric end,2),
   w.base_currency,c.status,'receipt_inbox'::text
 from public.receipt_candidates c join public.workspaces w on w.id=c.workspace_id
 where c.trip_id=p_trip_id and c.workspace_id=p_workspace_id and c.status='booked';
end $$;

commit;
notify pgrst, 'reload schema';
select to_regprocedure('public.edit_trip_expense(uuid,jsonb,jsonb)') is not null as receipt_editing,
 to_regprocedure('public.close_trip(uuid)') is not null as close_trip;
