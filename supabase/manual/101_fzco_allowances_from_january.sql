-- Owner-requested effective date amendment. Rates and historical approval date are preserved.
begin;
do $$
declare previous public.trip_travel_policies%rowtype;
begin
 select p.* into strict previous from public.trip_travel_policies p
 join public.workspaces w on w.id=p.workspace_id
 where w.id='fb3a9c15-a7b2-4c57-b7d5-24e6d104eca9' and w.country='AE' and w.legal_name='IACy International FZCO'
 for update of p;
 if previous.effective_from is distinct from date '2026-01-01' then
  update public.trip_travel_policies set effective_from=date '2026-01-01' where workspace_id=previous.workspace_id;
  insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
  values(previous.workspace_id,'trip_policy',previous.workspace_id,'effective_date_amended',auth.uid(),
   jsonb_build_object('previous_effective_from',previous.effective_from,'effective_from','2026-01-01',
    'approved_on_preserved',previous.approved_on,'reason','Owner requested allowance policy to apply from 1 January 2026',
    'daily_uae_gcc',previous.daily_uae_gcc,'daily_international',previous.daily_international));
 end if;
end $$;
commit;
select effective_from,approved_on,daily_uae_gcc,daily_international
from public.trip_travel_policies where workspace_id='fb3a9c15-a7b2-4c57-b7d5-24e6d104eca9';
