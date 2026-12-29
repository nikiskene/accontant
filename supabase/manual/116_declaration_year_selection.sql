-- Creates/reuses a calendar tax year without copying a different year's declaration.
begin;
create or replace function public.create_at_declaration_year(p_workspace_id uuid,p_year integer) returns uuid
language plpgsql security definer set search_path=public as $$
declare result uuid;
begin
 if auth.uid() is null or not coalesce(public.can_write(p_workspace_id),false) or not exists(select 1 from public.workspaces where id=p_workspace_id and country='AT' and base_currency='EUR') then raise exception 'Authorized Austrian EUR company required';end if;
 if p_year is null or p_year<2000 or p_year>2100 then raise exception 'Choose a year from 2000 to 2100';end if;
 perform pg_advisory_xact_lock(hashtext(p_workspace_id::text||':'||p_year::text));
 select id into result from public.tax_years where workspace_id=p_workspace_id and start_date=make_date(p_year,1,1) and end_date=make_date(p_year,12,31) order by id limit 1;
 if result is not null then return result;end if;
 if exists(select 1 from public.tax_years where workspace_id=p_workspace_id and label=p_year::text) then raise exception 'This year label already exists with different dates';end if;
 insert into public.tax_years(workspace_id,label,start_date,end_date,status,is_default) values(p_workspace_id,p_year::text,make_date(p_year,1,1),make_date(p_year,12,31),'open',false) returning id into result;
 return result;
end $$;
revoke all on function public.create_at_declaration_year(uuid,integer) from public,anon;
grant execute on function public.create_at_declaration_year(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
select to_regprocedure('public.create_at_declaration_year(uuid,integer)') is not null as declaration_year_creation;
