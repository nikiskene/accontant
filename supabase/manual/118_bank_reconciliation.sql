-- Run manually in the Samly SQL editor. No existing bookings are rewritten.
begin;
create table if not exists public.bank_reconciliations (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id),
 bank_transaction_id uuid not null unique references public.bank_transactions(id),
 target_type text not null check(target_type in('transaction','payment','private','excluded')),
 transaction_id uuid references public.transactions(id),
 payment_id uuid references public.customer_payments(id),
 category text, note text, created_by uuid references auth.users(id), created_at timestamptz not null default now(),
 check ((target_type='transaction' and transaction_id is not null and payment_id is null) or
 (target_type='payment' and payment_id is not null and transaction_id is null) or
 (target_type in('private','excluded') and transaction_id is null and payment_id is null))
);
create unique index if not exists bank_reconciliation_transaction_unique on public.bank_reconciliations(transaction_id) where transaction_id is not null;
create unique index if not exists bank_reconciliation_payment_unique on public.bank_reconciliations(payment_id) where payment_id is not null;
alter table public.bank_reconciliations enable row level security;
drop policy if exists bank_reconciliations_read on public.bank_reconciliations;
create policy bank_reconciliations_read on public.bank_reconciliations for select to authenticated using(public.is_workspace_member(workspace_id));
grant select on public.bank_reconciliations to authenticated;

create or replace function public.bank_match_candidates(p_bank_id uuid,p_account_id uuid)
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

create or replace function public.reconcile_bank_line(p_bank_id uuid,p_kind text,p_target_id uuid default null,p_account_id uuid default null,p_category text default null,p_note text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;t public.transactions%rowtype;p public.customer_payments%rowtype;d public.sales_documents%rowtype;link_id uuid;bank_sum numeric;payment_id uuid;
begin
 select * into b from public.bank_transactions where id=p_bank_id for update;
 if not found or not coalesce(public.can_write(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 if b.status<>'unreconciled' or exists(select 1 from public.bank_reconciliations where bank_transaction_id=b.id) then raise exception 'This bank line has already been reconciled';end if;
 if p_kind='transaction' then
  if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=b.workspace_id and type in('asset','liability') and is_active) then raise exception 'Choose the correct bank ledger account';end if;
  select * into t from public.transactions where id=p_target_id and workspace_id=b.workspace_id for update;
  if not found or t.status<>'posted' or t.currency<>b.currency then raise exception 'Choose a posted transaction in the same company and currency';end if;
  if exists(select 1 from public.bank_transactions where matched_transaction_id=t.id) or exists(select 1 from public.bank_reconciliations where transaction_id=t.id) then raise exception 'This booking is already matched';end if;
  select sum(amount) into bank_sum from public.transaction_lines where transaction_id=t.id and account_id=p_account_id;
  if bank_sum is null or abs(bank_sum-b.amount)>=0.005 then raise exception 'Signed bank amount must match the ledger bank line exactly';end if;
  insert into public.bank_reconciliations(workspace_id,bank_transaction_id,target_type,transaction_id,note,created_by) values(b.workspace_id,b.id,'transaction',t.id,p_note,auth.uid()) returning id into link_id;
  update public.bank_transactions set matched_transaction_id=t.id where id=b.id;
  update public.supplier_invoices set amount_paid=total,status='paid' where workspace_id=b.workspace_id and transaction_id=t.id and status not in('draft','void') and currency=b.currency and abs(total-abs(b.amount))<0.005;
 elsif p_kind in('payment','invoice') then
  if b.amount<=0 then raise exception 'Customer payments require a credit';end if;
  if p_kind='invoice' then
   select * into d from public.sales_documents where id=p_target_id and workspace_id=b.workspace_id and currency=b.currency and document_type='invoice' and status not in('draft','void') for update;
   if not found then raise exception 'Invoice not available in this company and currency';end if;
   -- Existing payments must be linked instead of recorded a second time.
   if exists(select 1 from public.customer_payments cp join public.payment_allocations pa on pa.payment_id=cp.id where pa.invoice_id=d.id and cp.bank_transaction_id is null and cp.currency=b.currency and cp.amount=b.amount) then raise exception 'An unlinked payment already exists for this invoice. Match that payment instead';end if;
   payment_id:=public.record_customer_payment(d.id,b.booked_date,b.amount,coalesce(b.reference,b.description));
  else payment_id:=p_target_id;end if;
  select * into p from public.customer_payments where id=payment_id and workspace_id=b.workspace_id for update;
  if not found or p.currency<>b.currency or p.amount<>b.amount or p.bank_transaction_id is not null then raise exception 'Payment must match the company, currency and amount and be unmatched';end if;
  insert into public.bank_reconciliations(workspace_id,bank_transaction_id,target_type,payment_id,note,created_by) values(b.workspace_id,b.id,'payment',p.id,p_note,auth.uid()) returning id into link_id;
  update public.customer_payments set bank_transaction_id=b.id where id=p.id;
 elsif p_kind in('private','excluded') then
  if p_category is null or p_category not in('private','family_allowance','childcare_allowance','internal_transfer','card_settlement','other_excluded') then raise exception 'Choose a classification';end if;
  if p_category in('family_allowance','childcare_allowance') and (b.amount<=0 or not exists(select 1 from public.workspaces where id=b.workspace_id and country='AT')) then raise exception 'Austrian family benefits require a credit in an Austrian company';end if;
  if p_kind='excluded' and nullif(trim(p_note),'') is null then raise exception 'Give a reason for excluding this bank line';end if;
  insert into public.bank_reconciliations(workspace_id,bank_transaction_id,target_type,category,note,created_by) values(b.workspace_id,b.id,p_kind,p_category,p_note,auth.uid()) returning id into link_id;
 else raise exception 'Unsupported reconciliation';end if;
 update public.bank_transactions set status=case when p_kind in('private','excluded') then p_kind else 'matched' end,matched_amount=abs(b.amount) where id=b.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(b.workspace_id,'bank_transaction',b.id,'reconcile',auth.uid(),jsonb_build_object('kind',p_kind,'target_id',p_target_id,'category',p_category,'note',p_note));
 return link_id;
end $$;

create or replace function public.create_bank_expense(p_workspace_id uuid,p_bank_id uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;txn uuid;bank_account uuid;
begin
 select * into b from public.bank_transactions where id=p_bank_id and workspace_id=p_workspace_id for update;
 if not found or not coalesce(public.can_write(p_workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 if b.status<>'unreconciled' or b.amount>=0 then raise exception 'Choose an unreconciled debit';end if;
 if upper(p_data->>'currency') is distinct from b.currency or (p_data->>'gross_amount')::numeric is distinct from -b.amount or (p_data->>'document_date')::date is distinct from b.booked_date then raise exception 'Expense amount, currency and payment date must match the bank line';end if;
 bank_account:=nullif(p_data->'booking'->>'counter_account_id','')::uuid;
 txn:=public.create_manual_expense(p_workspace_id,p_data);
 perform public.reconcile_bank_line(b.id,'transaction',txn,bank_account,null,'Created from bank statement');
 return txn;
end $$;
revoke all on function public.bank_match_candidates(uuid,uuid),public.reconcile_bank_line(uuid,text,uuid,uuid,text,text),public.create_bank_expense(uuid,uuid,jsonb) from public,anon;
grant execute on function public.bank_match_candidates(uuid,uuid),public.reconcile_bank_line(uuid,text,uuid,uuid,text,text),public.create_bank_expense(uuid,uuid,jsonb) to authenticated;

-- Editing a reviewed statement invalidates its balance approval. Imported evidence is immutable.
create or replace function public.guard_bank_statement_row() returns trigger
language plpgsql security definer set search_path=public as $$
declare parent_id uuid; parent_status text;
begin
 parent_id:=case when tg_op='DELETE' then old.statement_import_id else new.statement_import_id end;
 select status into parent_status from public.bank_statement_imports where id=parent_id for update;
 if parent_status='imported' then raise exception 'Imported statement rows cannot be changed';end if;
 if tg_op='UPDATE' and (new.statement_import_id<>old.statement_import_id or new.workspace_id<>old.workspace_id) then raise exception 'Statement ownership cannot change';end if;
 if tg_op<>'DELETE' and not exists(select 1 from public.bank_statement_imports where id=parent_id and workspace_id=new.workspace_id) then raise exception 'Statement company does not match';end if;
 update public.bank_statement_imports set status='needs_review' where id=parent_id;
 if tg_op='DELETE' then return old;else return new;end if;
end $$;
drop trigger if exists bank_statement_row_guard on public.bank_statement_rows;
create trigger bank_statement_row_guard before insert or update or delete on public.bank_statement_rows for each row execute function public.guard_bank_statement_row();

create or replace function public.reconcile_bank_statement(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.bank_statement_imports%rowtype; movement numeric; pending integer; delta numeric;ready boolean;
begin
 select * into s from public.bank_statement_imports where id=p_import_id for update;
 if not found or not coalesce(public.can_write(s.workspace_id),false) then raise exception 'Statement not found or unauthorized';end if;
 if s.status='imported' then raise exception 'Statement already imported';end if;
 select coalesce(sum(amount),0),count(*) filter(where review_status not in('approved','corrected') or amount is null or booked_date is null or currency is distinct from s.currency) into movement,pending from public.bank_statement_rows where statement_import_id=s.id;
 delta:=round(s.opening_balance+movement-s.closing_balance,2);
 ready:=s.opening_balance is not null and s.closing_balance is not null and pending=0 and coalesce(delta=0,false);
 update public.bank_statement_imports set status=case when ready then 'reconciled' else 'needs_review' end where id=s.id;
 return jsonb_build_object('movement_total',movement,'balance_delta',delta,'unreviewed_rows',pending,'reconciled',ready);
end $$;

create or replace function public.import_reconciled_bank_statement(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.bank_statement_imports%rowtype;import_id uuid;added integer;controls jsonb;
begin
 select * into s from public.bank_statement_imports where id=p_import_id for update;
 if not found or not coalesce(public.can_write(s.workspace_id),false) then raise exception 'Statement not found or unauthorized';end if;
 if s.status<>'reconciled' then raise exception 'Review and reconcile the statement before importing';end if;
 controls:=public.reconcile_bank_statement(s.id);
 if not (controls->>'reconciled')::boolean then raise exception 'Statement controls no longer pass';end if;
 if not exists(select 1 from public.bank_accounts where id=s.bank_account_id and workspace_id=s.workspace_id and currency=s.currency and is_active) then raise exception 'Choose an active bank account in the same company and currency';end if;
 perform 1 from public.bank_accounts where id=s.bank_account_id for update;
 insert into public.bank_imports(workspace_id,bank_account_id,source,file_name,imported_at,imported_by) values(s.workspace_id,s.bank_account_id,'reviewed_statement',s.file_name,now(),auth.uid()) returning id into import_id;
 insert into public.bank_transactions(workspace_id,bank_account_id,bank_import_id,booked_date,value_date,amount,currency,description,counterparty,reference,hash,status,created_at)
 select s.workspace_id,s.bank_account_id,import_id,r.booked_date,r.value_date,r.amount,s.currency,r.description,r.counterparty,r.reference,r.row_hash,'unreconciled',now()
 from (select r.*,md5(concat_ws('|',s.workspace_id,s.bank_account_id,r.booked_date,r.amount,s.currency,coalesce(r.description,''),coalesce(r.reference,''),row_number() over(partition by r.booked_date,r.amount,r.description,r.reference order by r.row_order))) as row_hash,row_number() over(partition by r.booked_date,r.amount,r.description,r.reference order by r.row_order) as occurrence from public.bank_statement_rows r where statement_import_id=s.id) r
 where not exists(select 1 from public.bank_transactions b where b.workspace_id=s.workspace_id and b.bank_account_id=s.bank_account_id and (b.hash=r.row_hash or (r.occurrence=1 and b.hash=md5(concat_ws('|',s.workspace_id,s.bank_account_id,r.booked_date,r.amount,s.currency,coalesce(r.description,''),coalesce(r.reference,''))))));
 get diagnostics added=row_count;
 update public.bank_statement_imports set status='imported',imported_at=now() where id=s.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(s.workspace_id,'bank_statement_import',s.id,'import',auth.uid(),jsonb_build_object('bank_import_id',import_id,'rows',added));
 return jsonb_build_object('bank_import_id',import_id,'rows_imported',added);
end $$;
commit;
select to_regprocedure('public.reconcile_bank_line(uuid,text,uuid,uuid,text,text)') is not null as bank_reconciliation_ready;
