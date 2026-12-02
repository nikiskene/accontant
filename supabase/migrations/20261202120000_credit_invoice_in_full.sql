begin;
-- Serialize on the original invoice and reuse a previous full credit on retry.
create or replace function public.credit_invoice_in_full(p_invoice_id uuid,p_reason_code text,p_reason text,p_issue_date date default current_date)
returns uuid language plpgsql security definer set search_path=public as $$
declare original public.sales_documents%rowtype; credit public.sales_documents%rowtype; credit_id uuid;
begin
 select * into original from public.sales_documents where id=p_invoice_id and document_type='invoice' for update;
 if not found then raise exception 'Invoice not found'; end if;
 if auth.uid() is null or not coalesce(public.can_write(original.workspace_id),false) then raise exception 'Not authorized'; end if;
 if original.status in ('draft','void') then raise exception 'Only issued invoices can be credited'; end if;
 if p_reason_code is null or p_reason_code not in ('DL8.61.1.A','DL8.61.1.B','DL8.61.1.C','DL8.61.1.D','DL8.61.1.E') or nullif(trim(p_reason),'') is null then
  raise exception 'Choose a credit reason and enter an explanation';
 end if;
 select c.* into credit from public.sales_document_links l join public.sales_documents c
 on c.id=l.target_document_id and c.workspace_id=original.workspace_id
 where l.source_document_id=original.id and l.link_type='invoice_to_credit_note' and c.status<>'void'
 order by c.created_at limit 1;
 if credit.id is not null then
  if abs(credit.total)<>original.total or exists (
   select 1 from public.sales_document_links l join public.sales_documents c on c.id=l.target_document_id
   where l.source_document_id=original.id and l.link_type='invoice_to_credit_note' and c.status<>'void' and c.id<>credit.id
  ) then raise exception 'This invoice already has partial credits. Use the existing credit-note workflow for the remaining amount.'; end if;
  if credit.status<>'draft' then return credit.id; end if;
  credit_id:=credit.id;
 else
  credit_id:=public.create_credit_note(original.id,1,p_issue_date);
 end if;
 perform public.prepare_linked_credit_note(credit_id,p_reason_code,trim(p_reason));
 update public.sales_documents set notes=trim(p_reason),header_text='Credits invoice '||original.document_number||' dated '||original.issue_date::text||E'\nReason: '||trim(p_reason) where id=credit_id and status='draft';
 perform public.issue_sales_document(credit_id);
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
 values(original.workspace_id,'invoice',original.id,'credited_in_full',auth.uid(),jsonb_build_object('credit_note_id',credit_id,'reason_code',p_reason_code,'reason',trim(p_reason)));
 -- No fake payment and no void: the signed credit reverses revenue and receivables.
 return credit_id;
end $$;
revoke all on function public.credit_invoice_in_full(uuid,text,text,date) from public,anon;
grant execute on function public.credit_invoice_in_full(uuid,text,text,date) to authenticated;
-- Keep receivables and sales summaries consistent with issued credits.
create or replace view public.v_invoice_balances with (security_invoker=true) as
select d.workspace_id,d.id invoice_id,d.document_number,d.customer_id,d.issue_date,d.due_date,d.currency,
 d.status,d.total,d.amount_paid,
 round(greatest(0,d.total-d.amount_paid-coalesce(c.credited,0)),2) amount_due,
 d.due_date<current_date and d.total-d.amount_paid-coalesce(c.credited,0)>0 as is_overdue,
 coalesce(c.credited,0) as credited_amount,
 case when d.total>0 and coalesce(c.credited,0)>=d.total then 'Fully credited'
      when d.total-d.amount_paid-coalesce(c.credited,0)<=0 then 'Settled' else d.status end as settlement_status
from public.sales_documents d
left join lateral (
 select sum(abs(credit.total)) credited from public.sales_document_links l
 join public.sales_documents credit on credit.id=l.target_document_id and credit.workspace_id=d.workspace_id
 where l.source_document_id=d.id and l.link_type='invoice_to_credit_note'
 and credit.document_type='credit_note' and credit.currency=d.currency and credit.status not in ('draft','void')
) c on true
where d.document_type='invoice' and d.status not in ('draft','void');
create or replace view public.v_sales_analysis_monthly with (security_invoker=true) as
select workspace_id,date_trunc('month',issue_date)::date as period_month,
 extract(year from issue_date)::integer as fiscal_year,currency,
 count(*) filter(where document_type='invoice') as invoices,
 round(sum(total),2) as invoiced_revenue,
 round(sum(case when document_type='invoice' then amount_paid else 0 end),2) as collected_revenue
from public.sales_documents where document_type in ('invoice','credit_note') and status not in ('draft','void')
group by workspace_id,date_trunc('month',issue_date),extract(year from issue_date),currency;
-- Claim one automatic delivery even if two browser requests arrive concurrently.
alter table public.email_outbox add column if not exists full_credit_delivery boolean not null default false;
create unique index if not exists email_outbox_one_full_credit_delivery
 on public.email_outbox(document_id) where full_credit_delivery and status in ('sending','sent');
notify pgrst,'reload schema';
commit;
