-- Owner-run: year creation and matching displayed P&L totals. No ledger entries change.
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

-- Layout totals sum the same two-decimal account amounts shown in the P&L.
-- No postings, rates, invoice classifications or source-report rules change.
begin;
CREATE OR REPLACE FUNCTION public.profit_and_loss_layout(p_workspace_id uuid, p_from date, p_to date)
 RETURNS TABLE(sort_order integer, level integer, label text, amount numeric, row_type text)
 LANGUAGE sql
 SECURITY INVOKER
 SET search_path TO 'public'
AS $function$
with pl as (
 select r.type as acct_type,r.code,r.name,round(sum(r.amount),2) as amt
 from public.pl_source_rows(p_workspace_id,p_from,p_to) r
 group by r.type,r.code,r.name
),
income_lines as (
  select 11 as sort_order, 1 as level, name as label, amt as amount, 'line'::text as row_type
  from pl
  where acct_type = 'income' and amt <> 0
),
cogs_lines as (
  select 21 as sort_order, 1 as level, name as label, amt as amount, 'line'::text as row_type
  from pl
  where acct_type = 'cogs' and amt <> 0
),
expense_lines as (
  select 41 as sort_order, 1 as level, name as label, amt as amount, 'line'::text as row_type
  from pl
  where acct_type = 'expense' and amt <> 0
),
totals as (
  select
    round(coalesce((select sum(amount) from income_lines), 0), 2) as income_total,
    round(coalesce((select sum(amount) from cogs_lines), 0), 2) as cogs_total,
    round(coalesce((select sum(amount) from expense_lines), 0), 2) as expense_total
)
select
  q.sort_order,
  q.level,
  q.label,
  q.amount,
  q.row_type
from (
  -- Income
  select 10, 0, 'Income', null::numeric, 'header'
  union all
  select sort_order, level, label, amount, row_type from income_lines
  union all
  select 19, 0, 'Total for Income', (select income_total from totals), 'total'

  -- Cost of Sales
  union all
  select 20, 0, 'Cost of Sales', null::numeric, 'header'
  union all
  select sort_order, level, label, amount, row_type from cogs_lines
  union all
  select 29, 0, 'Total for Cost of Sales', (select cogs_total from totals), 'total'

  -- Gross Profit
  union all
  select 30, 0, 'Gross Profit', (select income_total + cogs_total from totals), 'calc'

  -- Expenses
  union all
  select 40, 0, 'Expenses', null::numeric, 'header'
  union all
  select sort_order, level, label, amount, row_type from expense_lines
  union all
  select 49, 0, 'Total for Expenses', (select expense_total from totals), 'total'

  -- Net earnings
  union all
  select 60, 0, 'Net earnings', (select income_total + cogs_total + expense_total from totals), 'calc'
) as q(sort_order, level, label, amount, row_type)
order by q.sort_order, q.level, q.label;
$function$
;
notify pgrst,'reload schema';
commit;
select jsonb_build_object(
 'declaration_year_creation',to_regprocedure('public.create_at_declaration_year(uuid,integer)') is not null,
 'pl_display_rounding',position('round(sum(r.amount),2)' in pg_get_functiondef('public.profit_and_loss_layout(uuid,date,date)'::regprocedure))>0
) as verification;
