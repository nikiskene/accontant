-- Owner-run after 122-125. No historical transactions or import states are changed.
begin;

-- Keep 'imported' as the immutable import lifecycle state. Booking completion is
-- derived on every read so overlapping statements and reversals cannot go stale.
create or replace function public.statement_booking_progress(p_workspace_id uuid)
returns table(statement_id uuid, row_count bigint, pending_row_ids uuid[])
language sql stable security definer set search_path=public as $$
 select s.id, count(r.id),
  coalesce(array_agg(r.id order by r.row_order) filter(where r.id is not null and not coalesce(
   case
    when b.id is null then r.bank_transaction_id is null and r.review_status='ignored'
    when b.status='excluded' then
      b.matched_transaction_id is null and (br.id is null or br.target_type='excluded')
    when b.status in ('matched','private') then
      case when br.target_type='payment' then b.status='matched' and p.id is not null
       else t.id is not null and t.status='posted'
        and (br.id is null or br.target_type='transaction')
        and not exists(select 1 from public.transactions rev where rev.workspace_id=s.workspace_id and rev.reversal_of=t.id and rev.status='posted')
      end
    else false
   end,false)), '{}'::uuid[])
 from public.bank_statement_imports s
 left join public.bank_statement_rows r on r.statement_import_id=s.id and r.workspace_id=s.workspace_id
 left join public.bank_transactions b on b.id=r.bank_transaction_id and b.workspace_id=s.workspace_id and b.bank_account_id=s.bank_account_id
 left join public.bank_reconciliations br on br.bank_transaction_id=b.id and br.workspace_id=s.workspace_id
 left join public.transactions t on t.id=coalesce(br.transaction_id,b.matched_transaction_id) and t.workspace_id=s.workspace_id
 left join public.customer_payments p on p.id=br.payment_id and p.workspace_id=s.workspace_id and p.bank_transaction_id=b.id
 where s.workspace_id=p_workspace_id and s.status='imported'
 and auth.uid() is not null and coalesce(public.is_workspace_member(p_workspace_id),false)
 group by s.id;
$$;
revoke all on function public.statement_booking_progress(uuid) from public,anon;
grant execute on function public.statement_booking_progress(uuid) to authenticated;

-- The historical RPC used p_from_date/p_to_date and obsolete VAT-code column
-- names. PostgreSQL cannot rename existing IN arguments with CREATE OR REPLACE.
-- Drop only this signature (no CASCADE; dependencies cause a safe rollback).
drop function if exists public.vat_summary(uuid,date,date);
create function public.vat_summary(p_workspace_id uuid,p_from date,p_to date)
returns table(vat_code text,vat_description text,vat_rate numeric,net_amount numeric,vat_amount numeric,gross_amount numeric)
language plpgsql stable security definer set search_path=public as $$
begin
 if auth.uid() is null or not coalesce(public.is_workspace_member(p_workspace_id),false) then
  raise exception 'Not authorized for this company';
 end if;
 if p_from is null or p_to is null or p_from>p_to then raise exception 'Choose a valid date range';end if;
 return query
 with coded as (
  select l.transaction_id,l.vat_code_id,vc.code,coalesce(to_jsonb(vc)->>'name',to_jsonb(vc)->>'description',vc.code) as label,
   coalesce((to_jsonb(vc)->>'vat_rate')::numeric,(to_jsonb(vc)->>'rate')::numeric,0) as rate,
   l.amount,coalesce((to_jsonb(l)->>'vat_amount')::numeric,0) as recorded_vat,
   case when w.country='AT' then a.code in ('2500','3500') else a.code in ('2200','2210') end as is_tax
  from public.transaction_lines l
  join public.transactions t on t.id=l.transaction_id and t.workspace_id=l.workspace_id
  join public.accounts a on a.id=l.account_id and a.workspace_id=l.workspace_id
  join public.vat_codes vc on vc.id=l.vat_code_id and vc.workspace_id=l.workspace_id
  join public.workspaces w on w.id=l.workspace_id
  where l.workspace_id=p_workspace_id and t.status='posted' and t.txn_date between p_from and p_to
 ), amounts as (
  select c.code,c.label,c.rate,
   case when c.is_tax then 0 else c.amount end as net,
   case when c.is_tax then c.amount
    -- Receipt postings carry recoverable VAT on the coded expense line and
    -- an uncoded balancing tax-account line. Do not count it twice when a
    -- coded tax-account line is already present (e.g. trip postings).
    when not exists(select 1 from coded v where v.transaction_id=c.transaction_id and v.vat_code_id=c.vat_code_id and v.is_tax)
      then sign(c.amount)*abs(c.recorded_vat)
    else 0 end as tax
  from coded c
 )
 select a.code,a.label,a.rate,sum(a.net),sum(a.tax),sum(a.net+a.tax)
 from amounts a group by a.code,a.label,a.rate order by a.code;
end $$;
revoke all on function public.vat_summary(uuid,date,date) from public,anon;
grant execute on function public.vat_summary(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
