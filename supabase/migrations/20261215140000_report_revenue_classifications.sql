-- Separate reporting classifications preserve frozen issued invoice lines.
-- No document values, VAT codes, snapshots, templates or layouts are modified.
begin;
create table if not exists public.report_revenue_classifications (
 line_id uuid primary key references public.sales_document_lines(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 account_id uuid not null references public.accounts(id),
 reason text not null,
 created_at timestamptz not null default now()
);
create index if not exists report_revenue_classifications_workspace_idx on public.report_revenue_classifications(workspace_id);
alter table public.report_revenue_classifications enable row level security;
drop policy if exists report_revenue_classifications_read on public.report_revenue_classifications;
create policy report_revenue_classifications_read on public.report_revenue_classifications for select to authenticated using (public.is_workspace_member(workspace_id));
drop policy if exists samly_removed_user_denied on public.report_revenue_classifications;
create policy samly_removed_user_denied on public.report_revenue_classifications as restrictive for all to authenticated using ((select public.samly_user_not_removed())) with check ((select public.samly_user_not_removed()));
revoke all on public.report_revenue_classifications from anon,authenticated;
grant select on public.report_revenue_classifications to authenticated;
grant all on public.report_revenue_classifications to service_role;

create or replace function public.guard_report_revenue_classification()
returns trigger language plpgsql security invoker set search_path=public as $$
begin
 if not exists(select 1 from public.sales_document_lines l where l.id=new.line_id and l.workspace_id=new.workspace_id)
 or not exists(select 1 from public.accounts a where a.id=new.account_id and a.workspace_id=new.workspace_id and a.type='income')
 then raise exception 'Reporting classification must use the same company and an income account';end if;
 return new;
end $$;
drop trigger if exists guard_report_revenue_classification on public.report_revenue_classifications;
create trigger guard_report_revenue_classification before insert or update on public.report_revenue_classifications for each row execute function public.guard_report_revenue_classification();

create or replace function public.pl_source_rows(p_workspace_id uuid,p_from date,p_to date)
returns table(code text,name text,type text,amount numeric)
language sql stable security invoker set search_path=public as $$
 with ws as (
 select id,base_currency from public.workspaces where id=p_workspace_id
 ), ledger as (
 select a.code,a.name,a.type,
 public.pl_currency_amount(l.amount,t.currency,w.base_currency,t.txn_date) as amount
 from ws w join public.transactions t on t.workspace_id=w.id and t.status='posted'
 join public.transaction_lines l on l.transaction_id=t.id and l.workspace_id=w.id
 join public.accounts a on a.id=l.account_id and a.workspace_id=w.id
 where t.txn_date between p_from and p_to and a.type in ('income','cogs','expense')
 ), commercial as (
 select a.code,a.name,a.type,
 -public.pl_currency_amount(l.net_amount,d.currency,w.base_currency,d.issue_date) as amount
 from ws w join public.sales_documents d on d.workspace_id=w.id
 join public.sales_document_lines l on l.document_id=d.id and l.workspace_id=w.id
 left join public.workspace_settings s on s.workspace_id=w.id
 left join public.report_revenue_classifications rc on rc.line_id=l.id and rc.workspace_id=w.id
 join public.accounts a on a.id=coalesce(rc.account_id,l.revenue_account_id,s.default_revenue_account_id,
 (select aa.id from public.accounts aa where aa.workspace_id=w.id and aa.type='income' and aa.is_active order by aa.code limit 1))
 and a.workspace_id=w.id and a.type='income'
 where d.document_type in ('invoice','credit_note') and d.status in ('sent','partially_paid','paid','overdue')
 and d.issue_date between p_from and p_to
 -- Invoice numbers are scoped to the entity; require matching currency, customer
 -- (when recorded), and full net income to identify an existing ledger posting.
 and not exists (
 select 1 from public.transactions t
 join public.transaction_lines tl on tl.transaction_id=t.id and tl.workspace_id=w.id
 join public.accounts aa on aa.id=tl.account_id and aa.workspace_id=w.id and aa.type='income'
 where t.workspace_id=w.id and t.status='posted' and t.invoice_number=d.document_number
 and t.currency=d.currency and (t.counterparty_id=d.customer_id or t.counterparty_id is null)
 group by t.id having abs(sum(tl.amount)+d.subtotal)<0.01
 )
 ) select * from ledger union all select * from commercial;
$$;

commit;
