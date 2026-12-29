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
