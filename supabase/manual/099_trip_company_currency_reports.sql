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
