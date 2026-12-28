-- Read-only per-receipt checks shared by the overview and Close trip.
-- No existing trips, receipts, journal entries or tax classifications are changed.
begin;
create or replace function public.trip_closing_readiness(p_trip_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare trip public.trips%rowtype; base text; item record; issues text[]; trip_issues text[]:='{}';
 rows jsonb:='[]'; direct_count integer:=0; row_count integer:=0; pending integer:=0; row_ok boolean:=true; frozen boolean;
begin
 select * into trip from public.trips where id=p_trip_id;
 if not found or auth.uid() is null or not coalesce(public.is_workspace_member(trip.workspace_id),false) then raise exception 'Trip not accessible';end if;
 select base_currency into base from public.workspaces where id=trip.workspace_id;
 frozen:=trip.status='filed';
 if not frozen and not coalesce(public.can_write(trip.workspace_id),false) then trip_issues:=array_append(trip_issues,'Write access is required to close this trip.');end if;
 if trip.status not in('draft','submitted','filed') then trip_issues:=array_append(trip_issues,'This trip is not in a state that can be closed.');end if;
 for item in select * from public.trip_expenses where trip_id=p_trip_id order by expense_date,id loop
  issues:='{}'; direct_count:=direct_count+1;row_count:=row_count+1;
  if item.workspace_id is distinct from trip.workspace_id then issues:=array_append(issues,'Expense belongs to another company.');end if;
  if item.expense_date is null then issues:=array_append(issues,'Receipt date is missing.');end if;
  if item.gross_amount is null or item.gross_amount<=0 or item.gross_amount::text in('NaN','Infinity','-Infinity') then issues:=array_append(issues,'Enter a positive, valid receipt amount.');end if;
  if coalesce(item.currency,'') !~ '^[A-Z]{3}$' then issues:=array_append(issues,'Choose a valid receipt currency.');end if;
  if nullif(trim(item.merchant),'') is null then issues:=array_append(issues,'Supplier is missing.');end if;
  if nullif(trim(item.description),'') is null then issues:=array_append(issues,'Dedication / description is missing.');end if;
  if not exists(select 1 from public.accounts a where a.id=item.account_id and a.workspace_id=trip.workspace_id and (frozen or a.is_active) and a.type in('expense','cogs','asset')) then issues:=array_append(issues,'Choose an active expense account in this company.');end if;
  if not exists(select 1 from public.vat_codes v where v.id=item.vat_code_id and v.workspace_id=trip.workspace_id and v.applies_to in('purchases','both')) then issues:=array_append(issues,'Choose a purchase VAT classification in this company.');end if;
  if not frozen and public.trip_company_amount(item.gross_amount,item.currency,base,item.expense_date) is null then issues:=array_append(issues,'An expense-date exchange rate is missing.');end if;
  if item.counterparty_id is not null and not exists(select 1 from public.counterparties c where c.id=item.counterparty_id and c.workspace_id=trip.workspace_id) then issues:=array_append(issues,'Supplier link belongs to another company.');end if;
  if item.cost_center_id is not null and not exists(select 1 from public.cost_centers c where c.id=item.cost_center_id and c.workspace_id=trip.workspace_id) then issues:=array_append(issues,'Cost centre belongs to another company.');end if;
  if not frozen and item.transaction_id is not null then issues:=array_append(issues,'Expense is already linked to a posting; review it before closing.');end if;
  if frozen and not exists(select 1 from public.transactions t where t.id=item.transaction_id and t.workspace_id=trip.workspace_id and t.status='posted') then issues:=array_append(issues,'Posted accounting entry is missing.');end if;
  if item.allowance_kind is not null and trip.allowance_snapshot->>'state' is distinct from 'draft' then issues:=array_append(issues,'Travel allowance details or eligibility need review.');end if;
  if item.allowance_kind is null and exists(select 1 from public.trip_expenses e where e.trip_id=trip.id and e.allowance_kind is not null and e.gross_amount>0 and
   ((item.expense_category='accommodation' and e.allowance_kind='nightly') or (item.expense_category in('meals','incidentals') and e.allowance_kind='daily' and trip.allowance_snapshot->>'currency'='AED'))) then issues:=array_append(issues,'Actual costs overlap the trip allowance.');end if;
  row_ok:=row_ok and cardinality(issues)=0;
  rows:=rows||jsonb_build_array(jsonb_build_object('id',item.id,'source',case when item.allowance_kind is not null then 'trip_allowance' else 'trip_expense' end,'issues',to_jsonb(issues)));
 end loop;
 for item in select * from public.receipt_candidates where trip_id=p_trip_id and status not in('duplicate','ignored') order by created_at,id loop
  issues:='{}';row_count:=row_count+1;
  if item.workspace_id is distinct from trip.workspace_id then issues:=array_append(issues,'Receipt belongs to another company.');end if;
  if item.status<>'booked' then issues:=array_append(issues,'Review and book this linked receipt first.');pending:=pending+1;end if;
  if item.document_date is null then issues:=array_append(issues,'Receipt date is missing.');end if;
  if nullif(trim(item.vendor),'') is null then issues:=array_append(issues,'Supplier is missing.');end if;
  if nullif(trim(item.description),'') is null then issues:=array_append(issues,'Dedication / description is missing.');end if;
  if item.gross_amount is null or item.gross_amount<=0 or item.gross_amount::text in('NaN','Infinity','-Infinity') then issues:=array_append(issues,'Enter a positive, valid receipt amount.');end if;
  if coalesce(item.currency,'') !~ '^[A-Z]{3}$' then issues:=array_append(issues,'Choose a valid receipt currency.');end if;
  if item.status='booked' and not exists(select 1 from public.transactions t where t.id=item.transaction_id and t.workspace_id=trip.workspace_id and t.status='posted') then issues:=array_append(issues,'The receipt accounting entry is not posted.');end if;
  if item.status='booked' and not exists(select 1 from public.transaction_lines l where l.transaction_id=item.transaction_id and l.workspace_id=trip.workspace_id and l.trip_id=trip.id) then issues:=array_append(issues,'The receipt posting is not linked to this trip.');end if;
  if item.duplicate_status='possible_duplicate' and nullif(trim(item.booking->>'duplicate_override_reason'),'') is null then issues:=array_append(issues,'Resolve the possible duplicate first.');end if;
  if exists(select 1 from public.trip_expenses e where e.trip_id=trip.id and e.allowance_kind is not null and e.gross_amount>0 and
   ((item.trip_expense_category='accommodation' and e.allowance_kind='nightly') or (item.trip_expense_category in('meals','incidentals') and e.allowance_kind='daily' and trip.allowance_snapshot->>'currency'='AED'))) then issues:=array_append(issues,'Actual costs overlap the trip allowance.');end if;
  row_ok:=row_ok and cardinality(issues)=0;
  rows:=rows||jsonb_build_array(jsonb_build_object('id',item.id,'source','receipt_inbox','issues',to_jsonb(issues)));
 end loop;
 if row_count=0 then trip_issues:=array_append(trip_issues,'Add at least one receipt or reviewed allowance.');end if;
 if pending>0 then trip_issues:=array_append(trip_issues,format('%s linked receipt(s) still need review and booking.',pending));end if;
 if not frozen then
  if exists(select 1 from public.accounting_periods where workspace_id=trip.workspace_id and status='locked' and trip.end_date between period_start and period_end) then trip_issues:=array_append(trip_issues,'The trip ends in a locked accounting period.');end if;
  if exists(select 1 from public.transactions where workspace_id=trip.workspace_id and source='trip' and description='TRIP:'||trip.id::text) then trip_issues:=array_append(trip_issues,'This trip already has a trip posting.');end if;
  if direct_count>0 then
   if not exists(select 1 from public.workspace_settings s join public.accounts a on a.id=s.default_trip_clearing_account_id where s.workspace_id=trip.workspace_id and a.workspace_id=trip.workspace_id and a.is_active) then trip_issues:=array_append(trip_issues,'Choose an active trip clearing account in company settings.');end if;
   if not exists(select 1 from public.tax_years where workspace_id=trip.workspace_id and trip.end_date between start_date and end_date and status='open') then trip_issues:=array_append(trip_issues,'An open tax year is required for the trip end date.');end if;
   if public.trip_company_amount(1,base,'AED',trip.end_date) is null then trip_issues:=array_append(trip_issues,'The company-currency to AED posting exchange rate is missing.');end if;
   if exists(select 1 from public.trip_expenses e join public.vat_codes v on v.id=e.vat_code_id where e.trip_id=trip.id and v.vat_rate>0)
    and not exists(select 1 from public.accounts where workspace_id=trip.workspace_id and code=case when base='EUR' then '2500' else '2210' end and type='asset' and is_active) then trip_issues:=array_append(trip_issues,'The company input VAT account is missing or inactive.');end if;
  end if;
 end if;
 return jsonb_build_object('ready',row_ok and cardinality(trip_issues)=0,'closed',frozen,'rows',rows,'trip_issues',to_jsonb(trip_issues),'checked_at',now());
end $$;
revoke all on function public.trip_closing_readiness(uuid) from public,anon;
grant execute on function public.trip_closing_readiness(uuid) to authenticated;

create or replace function public.close_trip(p_trip_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare trip public.trips%rowtype; checks jsonb; problems text;
begin
 select * into trip from public.trips where id=p_trip_id for update;
 if not found or auth.uid() is null or not coalesce(public.can_write(trip.workspace_id),false) then raise exception 'Trip not accessible';end if;
 if trip.status='filed' then return;end if;
 checks:=public.trip_closing_readiness(p_trip_id);
 if not coalesce((checks->>'ready')::boolean,false) then
  select string_agg(problem,E'\n') into problems from (
   select value as problem from jsonb_array_elements_text(checks->'trip_issues')
   union select issue.value from jsonb_array_elements(checks->'rows') row_check cross join lateral jsonb_array_elements_text(row_check->'issues') issue(value)
  ) all_problems;
  raise exception '%',coalesce(problems,'Resolve the receipt checks before closing.');
 end if;
 if trip.status='draft' then perform public.prepare_trip(p_trip_id);
 elsif trip.status<>'submitted' then raise exception 'Trip cannot be closed in this state';end if;
 perform public.submit_trip(p_trip_id);
 if exists(select 1 from public.trip_expenses e left join public.transactions t on t.id=e.transaction_id where e.trip_id=trip.id and (t.id is null or t.status is distinct from 'posted')) then
  raise exception 'Trip posting did not complete. The trip remains open; no closing changes were kept.';
 end if;
end $$;
revoke all on function public.close_trip(uuid) from public,anon;
grant execute on function public.close_trip(uuid) to authenticated;
commit;
notify pgrst, 'reload schema';
select to_regprocedure('public.trip_closing_readiness(uuid)') is not null as trip_closing_readiness;
