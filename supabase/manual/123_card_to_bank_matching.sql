-- Owner-run activation after 122. Suggestions never change a booking automatically.
begin;
alter table public.transactions add column if not exists reversal_of uuid references public.transactions(id),add column if not exists reversal_reason text;
create index if not exists bank_payment_reversal_lookup on public.transactions(reversal_of) where reversal_of is not null;
create table if not exists public.bank_payment_account_corrections (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id),
 bank_transaction_id uuid not null unique references public.bank_transactions(id),
 original_transaction_id uuid not null unique references public.transactions(id),
 original_payment_line_id uuid not null references public.transaction_lines(id),
 old_account_id uuid not null references public.accounts(id),new_account_id uuid not null references public.accounts(id),
 reversal_transaction_id uuid not null unique references public.transactions(id),
 replacement_transaction_id uuid not null unique references public.transactions(id),
 reason text not null,created_by uuid references auth.users(id),created_at timestamptz not null default now()
);
alter table public.bank_payment_account_corrections enable row level security;
revoke all on public.bank_payment_account_corrections from public,anon,authenticated;
grant select on public.bank_payment_account_corrections to authenticated;
drop policy if exists bank_payment_account_corrections_read on public.bank_payment_account_corrections;
create policy bank_payment_account_corrections_read on public.bank_payment_account_corrections for select to authenticated using(public.is_workspace_member(workspace_id));

create or replace function public.bank_card_payment_candidates(p_bank_id uuid,p_account_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;result jsonb;
begin
 select * into b from public.bank_transactions where id=p_bank_id;
 if not found or not coalesce(public.is_workspace_member(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=b.workspace_id and is_active and type in('asset','liability')) then raise exception 'Choose the active bank ledger account in this company';end if;
 if b.amount>=0 or b.status<>'unreconciled' then return '[]'::jsonb;end if;
 select coalesce(jsonb_agg(jsonb_build_object('kind','card_correction','id',t.id,'date',t.txn_date,
  'label',concat_ws(' · ',t.invoice_number,(select r.vendor from public.receipt_candidates r where r.transaction_id=t.id and r.workspace_id=b.workspace_id limit 1),t.description),
  'amount',l.amount,'currency',t.currency,
  'score',45+case when abs(t.txn_date-b.booked_date)<=3 then 20 else 0 end+case when length(coalesce(t.invoice_number,''))>2 and position(lower(t.invoice_number) in lower(coalesce(b.reference,'')||' '||coalesce(b.description,'')))>0 then 20 else 0 end,
  'payment_line_id',l.id,'payment_account_id',a.id,'payment_account_name',a.code||' · '||a.name,
  'receipt_id',(select r.id from public.receipt_candidates r where r.transaction_id=t.id and r.workspace_id=b.workspace_id limit 1)
 ) order by abs(t.txn_date-b.booked_date),t.id),'[]') into result
 from public.transactions t join public.transaction_lines l on l.transaction_id=t.id and l.workspace_id=b.workspace_id
 join public.accounts a on a.id=l.account_id and a.workspace_id=b.workspace_id
 where t.workspace_id=b.workspace_id and t.status='posted' and t.txn_type in('purchase','journal')
  and t.reversal_of is null and t.bank_transaction_id is null and t.currency=b.currency and abs(t.txn_date-b.booked_date)<=90
  and l.amount=b.amount and l.amount<0 and a.id<>p_account_id and a.is_active and a.type in('asset','liability')
  and (lower(a.name) ~ '(credit.?card|kredit|visa|master.?card|amex|american express|karten)'
   or exists(select 1 from public.bank_accounts ba join public.bank_statement_imports bs on bs.bank_account_id=ba.id and bs.workspace_id=ba.workspace_id where ba.workspace_id=b.workspace_id and ba.ledger_account_id=a.id and bs.account_role='credit_card'))
  and (select count(*) from public.transaction_lines x where x.transaction_id=t.id and x.amount<0)=1
  and exists(select 1 from public.transaction_lines x join public.accounts xa on xa.id=x.account_id where x.transaction_id=t.id and x.amount>0 and xa.type in('expense','cogs'))
  and not exists(select 1 from public.transaction_lines x join public.accounts xa on xa.id=x.account_id where x.transaction_id=t.id and (xa.type='income' or (xa.type='asset' and xa.code like '0%')))
  and public.is_transaction_balanced(t.id)
  and not exists(select 1 from public.transaction_lines x join public.accounts xa on xa.id=x.account_id where x.transaction_id=t.id and (x.workspace_id<>b.workspace_id or xa.workspace_id<>b.workspace_id))
  and not exists(select 1 from public.supplier_invoices si where si.transaction_id=t.id and si.workspace_id<>b.workspace_id)
  and not exists(select 1 from public.transactions rev where rev.reversal_of=t.id and rev.status='posted')
  and not exists(select 1 from public.bank_reconciliations r where r.transaction_id=t.id)
  and not exists(select 1 from public.bank_transactions bt where bt.matched_transaction_id=t.id)
  and not exists(select 1 from public.bank_payment_account_corrections c where c.original_transaction_id=t.id or c.replacement_transaction_id=t.id)
  and (select count(*) from public.receipt_candidates r where r.transaction_id=t.id)<=1
  and not exists(select 1 from public.receipt_candidates r where r.transaction_id=t.id and (r.workspace_id<>b.workspace_id or r.status<>'booked' or (nullif(r.booking->>'counter_account_id','') is not null and (r.booking->>'counter_account_id')<>a.id::text)))
  and not exists(select 1 from public.trip_expenses te join public.trips tr on tr.id=te.trip_id where te.transaction_id=t.id and (te.workspace_id<>b.workspace_id or tr.status<>'draft'))
  and not exists(select 1 from public.receipt_candidates r join public.trips tr on tr.id=r.trip_id where r.transaction_id=t.id and (tr.workspace_id<>b.workspace_id or tr.status<>'draft'))
  and not exists(select 1 from public.transaction_lines x join public.trips tr on tr.id=x.trip_id where x.transaction_id=t.id and (tr.workspace_id<>b.workspace_id or tr.status<>'draft'))
  and not exists(select 1 from public.accounting_periods ap where ap.workspace_id=b.workspace_id and ap.status='locked' and (t.txn_date between ap.period_start and ap.period_end or b.booked_date between ap.period_start and ap.period_end));
 return result;
end $$;
revoke all on function public.bank_card_payment_candidates(uuid,uuid) from public,anon,authenticated;

create or replace function public.bank_ledger_match_candidates(p_bank_id uuid,p_account_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare b public.bank_transactions%rowtype; result jsonb;
begin
 select * into b from public.bank_transactions where id=p_bank_id;
 if not found or not coalesce(public.is_workspace_member(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=b.workspace_id and type in('asset','liability') and is_active) then raise exception 'Choose the ledger account for this bank';end if;
 select coalesce(jsonb_agg(to_jsonb(c) order by c.score desc,c.date desc),'[]') into result from (
 select * from (
 select 'transaction'::text as kind,t.id,t.txn_date as date,coalesce(t.description,'Booked transaction') as label,
 b.amount as amount,b.currency as currency,
 60+case when abs(t.txn_date-b.booked_date)<=3 then 20 else 0 end+case when length(coalesce(t.invoice_number,''))>2 and position(lower(t.invoice_number) in lower(coalesce(b.reference,'')||' '||coalesce(b.description,'')))>0 then 20 else 0 end as score
 from public.transactions t join public.transaction_lines l on l.transaction_id=t.id and l.account_id=p_account_id
 where t.workspace_id=b.workspace_id and t.status='posted' and t.currency=b.currency and abs(t.txn_date-b.booked_date)<=90
 and not exists(select 1 from public.transactions rev where rev.reversal_of=t.id and rev.status='posted')
 and not exists(select 1 from public.bank_payment_account_corrections corr where corr.original_transaction_id=t.id)
 and not exists(select 1 from public.bank_reconciliations r where r.transaction_id=t.id)
 and not exists(select 1 from public.bank_transactions bt where bt.matched_transaction_id=t.id)
 group by t.id having abs(sum(l.amount)-b.amount)<0.005
 union all
 select 'payment',p.id,p.payment_date,coalesce(p.reference,'Recorded customer payment'),p.amount,p.currency,
 70+case when abs(p.payment_date-b.booked_date)<=3 then 20 else 0 end
 from public.customer_payments p where p.workspace_id=b.workspace_id and b.amount>0 and p.currency=b.currency and abs(p.amount-b.amount)<0.005 and p.bank_transaction_id is null and abs(p.payment_date-b.booked_date)<=90
 and not exists(select 1 from public.bank_reconciliations r where r.payment_id=p.id)
 union all
 select 'invoice',d.id,d.issue_date,coalesce(d.document_number,'Invoice'),d.total-d.amount_paid,d.currency,
 30+case when abs(d.total-d.amount_paid-b.amount)<0.005 then 30 else 0 end+
 case when length(coalesce(d.document_number,''))>2 and position(lower(d.document_number) in lower(coalesce(b.reference,'')||' '||coalesce(b.description,'')))>0 then 40 else 0 end
 from public.sales_documents d where d.workspace_id=b.workspace_id and b.amount>0 and d.currency=b.currency and d.document_type='invoice' and d.status not in('draft','void') and d.total-d.amount_paid>=b.amount and abs(d.issue_date-b.booked_date)<=365
 ) candidates order by score desc,date desc limit 40
 ) c;
 return result;
end $$;


revoke all on function public.bank_ledger_match_candidates(uuid,uuid) from public,anon,authenticated;
create or replace function public.bank_match_candidates(p_bank_id uuid,p_account_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare normal jsonb;card jsonb;result jsonb;
begin
 normal:=public.bank_ledger_match_candidates(p_bank_id,p_account_id);
 card:=public.bank_card_payment_candidates(p_bank_id,p_account_id);
 select coalesce(jsonb_agg(item order by (item->>'score')::integer desc,item->>'date' desc),'[]') into result
 from (select item from jsonb_array_elements(normal||card) valueset(item) order by (item->>'score')::integer desc,item->>'date' desc limit 60) candidates;
 return result;
end $$;

create or replace function public.correct_card_payment_and_match(p_bank_id uuid,p_transaction_id uuid,p_payment_line_id uuid,p_account_id uuid,p_confirm_direct_payment boolean,p_reason text) returns uuid
language plpgsql security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;t public.transactions%rowtype;correction public.bank_payment_account_corrections%rowtype;
 candidate jsonb;year_id uuid;reversal_id uuid;replacement_id uuid;trip_row record;receipt public.receipt_candidates%rowtype;
begin
 select * into b from public.bank_transactions where id=p_bank_id for update;
 if not found or not coalesce(public.can_write(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 if p_confirm_direct_payment is distinct from true then raise exception 'Confirm this is a direct purchase payment, not a credit-card bill settlement';end if;
 if length(trim(coalesce(p_reason,'')))<5 then raise exception 'Enter a correction reason';end if;
 select * into correction from public.bank_payment_account_corrections where bank_transaction_id=b.id;
 if found then
  if correction.original_transaction_id=p_transaction_id and correction.original_payment_line_id=p_payment_line_id and correction.new_account_id=p_account_id then return correction.replacement_transaction_id;end if;
  raise exception 'This bank row has already been corrected and matched';
 end if;
 if b.status<>'unreconciled' or b.amount>=0 or exists(select 1 from public.bank_reconciliations where bank_transaction_id=b.id) or b.matched_transaction_id is not null then raise exception 'Choose an unreconciled outgoing bank row';end if;
 -- Lock source receipts before their transaction, matching the existing receipt correction order.
 perform 1 from public.receipt_candidates where workspace_id=b.workspace_id and transaction_id=p_transaction_id for update;
 select * into t from public.transactions where id=p_transaction_id and workspace_id=b.workspace_id for update;
 if not found or t.status<>'posted' then raise exception 'The posted expense changed; refresh the suggestions';end if;
 for trip_row in select tr.id,tr.status from public.trips tr where tr.workspace_id=b.workspace_id and tr.id in(
  select r.trip_id from public.receipt_candidates r where r.transaction_id=t.id
  union select tl.trip_id from public.transaction_lines tl where tl.transaction_id=t.id
  union select te.trip_id from public.trip_expenses te where te.transaction_id=t.id
 ) for update loop
  if trip_row.status<>'draft' then raise exception 'This expense belongs to a submitted or closed trip';end if;
 end loop;
 select item into candidate from jsonb_array_elements(public.bank_card_payment_candidates(b.id,p_account_id)) valueset(item)
 where item->>'id'=t.id::text and item->>'payment_line_id'=p_payment_line_id::text limit 1;
 if candidate is null then raise exception 'No eligible exact card-account match remains. Refresh and check the amount, currency, period and existing links';end if;
 select id into year_id from public.tax_years where workspace_id=b.workspace_id and t.txn_date between start_date and end_date and status='open' for share;
 if year_id is null or (t.tax_year_id is not null and t.tax_year_id<>year_id) then raise exception 'The expense date needs a consistent open tax year';end if;
 if not exists(select 1 from public.tax_years where workspace_id=b.workspace_id and b.booked_date between start_date and end_date and status='open') then raise exception 'The bank date needs an open tax year';end if;
 if exists(select 1 from public.transaction_lines where transaction_id=t.id and tax_year_id is not null and tax_year_id<>year_id) then raise exception 'The expense has inconsistent line tax years; review it manually';end if;
 if exists(select 1 from public.accounting_periods where workspace_id=b.workspace_id and status='locked' and (t.txn_date between period_start and period_end or b.booked_date between period_start and period_end)) then raise exception 'The expense or bank accounting period is locked';end if;

 -- Keep the original posted entry. The posted negative copy cancels it in reports;
 -- the replacement keeps all expense/VAT allocations and changes only the payment account.
 insert into public.transactions(workspace_id,batch_id,txn_date,txn_type,description,counterparty_id,invoice_number,currency,status,tax_year_id,source,reversal_of,reversal_reason,amount_aed,total_aed)
 values(t.workspace_id,t.batch_id,t.txn_date,'journal','Payment correction reversal · '||coalesce(t.description,''),t.counterparty_id,t.invoice_number,t.currency,'draft',year_id,'bank_payment_reversal',t.id,trim(p_reason),-t.amount_aed,-t.total_aed) returning id into reversal_id;
 insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,vat_code_id,cost_center_id,counterparty_id,memo,trip_id,tax_year_id,fx_rate_to_aed,amount_aed)
 select t.workspace_id,reversal_id,row_number() over(order by coalesce(l.line_no,2147483647),l.id),l.account_id,-l.amount,-l.net_amount,-l.vat_amount,l.vat_code_id,l.cost_center_id,l.counterparty_id,l.memo,l.trip_id,year_id,l.fx_rate_to_aed,-l.amount_aed
 from public.transaction_lines l where l.transaction_id=t.id;
 perform public.post_transaction(reversal_id,auth.uid());
 if not exists(select 1 from public.transactions where id=reversal_id and status='posted') then raise exception 'Reversal could not post; no correction was kept';end if;
 insert into public.transactions(workspace_id,batch_id,txn_date,txn_type,description,counterparty_id,invoice_number,currency,status,tax_year_id,source,bank_transaction_id,amount_aed,total_aed)
 values(t.workspace_id,t.batch_id,t.txn_date,t.txn_type,t.description,t.counterparty_id,t.invoice_number,t.currency,'draft',year_id,'bank_payment_correction',b.id,t.amount_aed,t.total_aed) returning id into replacement_id;
 insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,vat_code_id,cost_center_id,counterparty_id,memo,trip_id,tax_year_id,fx_rate_to_aed,amount_aed)
 select t.workspace_id,replacement_id,row_number() over(order by coalesce(l.line_no,2147483647),l.id),case when l.id=p_payment_line_id then p_account_id else l.account_id end,l.amount,l.net_amount,l.vat_amount,l.vat_code_id,l.cost_center_id,l.counterparty_id,l.memo,l.trip_id,year_id,l.fx_rate_to_aed,l.amount_aed
 from public.transaction_lines l where l.transaction_id=t.id;
 perform public.post_transaction(replacement_id,auth.uid());
 if not exists(select 1 from public.transactions where id=replacement_id and status='posted') then raise exception 'Replacement could not post; no correction was kept';end if;
 for receipt in select * from public.receipt_candidates where workspace_id=t.workspace_id and transaction_id=t.id for update loop
  insert into public.receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor) values(receipt.id,receipt.workspace_id,receipt.revision,to_jsonb(receipt),trim(p_reason),auth.uid());
  update public.receipt_candidates set transaction_id=replacement_id,booking=jsonb_set(coalesce(booking,'{}'),'{counter_account_id}',to_jsonb(p_account_id::text),true),revision=revision+1,updated_at=now() where id=receipt.id;
  insert into public.receipt_processing_events(receipt_id,event,details) values(receipt.id,'payment_account_corrected',jsonb_build_object('original_transaction_id',t.id,'reversal_transaction_id',reversal_id,'replacement_transaction_id',replacement_id,'bank_transaction_id',b.id));
 end loop;
 update public.trip_expenses set transaction_id=replacement_id where workspace_id=t.workspace_id and transaction_id=t.id;
 update public.supplier_invoices set transaction_id=replacement_id where workspace_id=t.workspace_id and transaction_id=t.id;
 perform public.reconcile_bank_line(b.id,'transaction',replacement_id,p_account_id,null,trim(p_reason));
 insert into public.bank_payment_account_corrections(workspace_id,bank_transaction_id,original_transaction_id,original_payment_line_id,old_account_id,new_account_id,reversal_transaction_id,replacement_transaction_id,reason,created_by)
 values(t.workspace_id,b.id,t.id,p_payment_line_id,(candidate->>'payment_account_id')::uuid,p_account_id,reversal_id,replacement_id,trim(p_reason),auth.uid());
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(t.workspace_id,'transaction',t.id,'payment_account_corrected',auth.uid(),jsonb_build_object('bank_transaction_id',b.id,'old_account_id',candidate->>'payment_account_id','new_account_id',p_account_id,'reversal_transaction_id',reversal_id,'replacement_transaction_id',replacement_id,'reason',trim(p_reason),'expense_date_preserved',t.txn_date));
 return replacement_id;
end $$;
revoke all on function public.correct_card_payment_and_match(uuid,uuid,uuid,uuid,boolean,text) from public,anon;
grant execute on function public.correct_card_payment_and_match(uuid,uuid,uuid,uuid,boolean,text),public.bank_match_candidates(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
select to_regprocedure('public.correct_card_payment_and_match(uuid,uuid,uuid,uuid,boolean,text)') is not null as card_to_bank_matching_ready;
