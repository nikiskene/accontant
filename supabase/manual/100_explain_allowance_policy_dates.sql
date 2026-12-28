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
