-- Owner-run activation after 118. Existing ledger entries are not rewritten.
begin;
alter table public.bank_statement_rows add column if not exists bank_transaction_id uuid references public.bank_transactions(id),add column if not exists review_note text;
alter table public.bank_accounts add column if not exists ledger_account_id uuid references public.accounts(id);
alter table public.bank_reconciliations add column if not exists booking_details jsonb not null default '{}';
create unique index if not exists statement_bank_row_unique on public.bank_statement_rows(statement_import_id,bank_transaction_id) where bank_transaction_id is not null;

create or replace function public.guard_bank_statement_row() returns trigger
language plpgsql security definer set search_path=public as $$
declare parent_id uuid;parent_status text;parent_bank uuid;
begin
 parent_id:=case when tg_op='DELETE' then old.statement_import_id else new.statement_import_id end;
 select status,bank_account_id into parent_status,parent_bank from public.bank_statement_imports where id=parent_id for update;
 if parent_status='imported' then
  if tg_op<>'UPDATE' then raise exception 'Imported statement rows cannot be changed';end if;
  if (to_jsonb(new)-'bank_transaction_id') is distinct from (to_jsonb(old)-'bank_transaction_id') then raise exception 'Imported statement rows cannot be changed';end if;
  if old.bank_transaction_id is not null and new.bank_transaction_id is distinct from old.bank_transaction_id then raise exception 'Imported bank links cannot change';end if;
  if new.bank_transaction_id is not null and not exists(select 1 from public.bank_transactions b where b.id=new.bank_transaction_id and b.workspace_id=new.workspace_id and b.bank_account_id=parent_bank and b.booked_date=new.booked_date and b.amount=new.amount and b.currency=coalesce(new.currency,(select currency from public.bank_statement_imports where id=parent_id)) and coalesce(b.description,'')=coalesce(new.description,'') and coalesce(b.reference,'')=coalesce(new.reference,'')) then raise exception 'Bank link does not match the statement row';end if;
  return new;
 end if;
 if tg_op='UPDATE' and (new.statement_import_id<>old.statement_import_id or new.workspace_id<>old.workspace_id) then raise exception 'Statement ownership cannot change';end if;
 if tg_op<>'DELETE' and not exists(select 1 from public.bank_statement_imports where id=parent_id and workspace_id=new.workspace_id) then raise exception 'Statement company does not match';end if;
 update public.bank_statement_imports set status='needs_review' where id=parent_id;
 if tg_op='DELETE' then return old;else return new;end if;
end $$;

-- Internal helper: deterministic links support both current and older import hashes.
create or replace function public.link_statement_bank_rows(p_import_id uuid) returns void
language sql security definer set search_path=public as $$
 with keyed as (
  select r.*,s.bank_account_id,s.currency statement_currency,
   row_number() over(partition by r.booked_date,r.amount,r.description,r.reference order by r.row_order) occurrence
  from public.bank_statement_rows r join public.bank_statement_imports s on s.id=r.statement_import_id
  where s.id=p_import_id and s.status='imported'
 ), matches as (
  select k.id,b.id bank_id from keyed k join lateral (
   select b.id from public.bank_transactions b where b.workspace_id=k.workspace_id and b.bank_account_id=k.bank_account_id
    and (b.hash=md5(concat_ws('|',k.workspace_id,k.bank_account_id,k.booked_date,k.amount,k.statement_currency,coalesce(k.description,''),coalesce(k.reference,''),k.occurrence))
     or (k.occurrence=1 and b.hash=md5(concat_ws('|',k.workspace_id,k.bank_account_id,k.booked_date,k.amount,k.statement_currency,coalesce(k.description,''),coalesce(k.reference,'')))))
   order by b.created_at,b.id limit 1
  ) b on true
 ) update public.bank_statement_rows r set bank_transaction_id=m.bank_id from matches m where r.id=m.id and r.bank_transaction_id is null;
$$;
revoke all on function public.link_statement_bank_rows(uuid) from public,anon,authenticated;
do $$declare statement record;begin
 for statement in select id from public.bank_statement_imports where status='imported' loop perform public.link_statement_bank_rows(statement.id);end loop;
end $$;

create or replace function public.reconcile_bank_statement(p_import_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.bank_statement_imports%rowtype;movement numeric;pending integer;delta numeric;ready boolean;
begin
 select * into s from public.bank_statement_imports where id=p_import_id for update;
 if not found or not coalesce(public.can_write(s.workspace_id),false) then raise exception 'Statement not found or unauthorized';end if;
 if s.status='imported' then raise exception 'Statement already imported';end if;
 -- Ignored rows remain in the movement total and still need valid dates/amounts/currencies.
 select coalesce(sum(amount),0),count(*) filter(where review_status not in('approved','corrected','ignored') or amount is null or booked_date is null or currency is distinct from s.currency) into movement,pending from public.bank_statement_rows where statement_import_id=s.id;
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
 select s.workspace_id,s.bank_account_id,import_id,r.booked_date,r.value_date,r.amount,s.currency,r.description,r.counterparty,r.reference,r.row_hash,case when r.review_status='ignored' then 'excluded' else 'unreconciled' end,now()
 from (select r.*,md5(concat_ws('|',s.workspace_id,s.bank_account_id,r.booked_date,r.amount,s.currency,coalesce(r.description,''),coalesce(r.reference,''),row_number() over(partition by r.booked_date,r.amount,r.description,r.reference order by r.row_order))) row_hash,row_number() over(partition by r.booked_date,r.amount,r.description,r.reference order by r.row_order) occurrence from public.bank_statement_rows r where statement_import_id=s.id) r
 where not exists(select 1 from public.bank_transactions b where b.workspace_id=s.workspace_id and b.bank_account_id=s.bank_account_id and (b.hash=r.row_hash or (r.occurrence=1 and b.hash=md5(concat_ws('|',s.workspace_id,s.bank_account_id,r.booked_date,r.amount,s.currency,coalesce(r.description,''),coalesce(r.reference,''))))));
 get diagnostics added=row_count;
 update public.bank_statement_imports set status='imported',imported_at=now() where id=s.id;
 perform public.link_statement_bank_rows(s.id);
 update public.bank_transactions b set status='excluded' from public.bank_statement_rows r where r.statement_import_id=s.id and r.bank_transaction_id=b.id and r.review_status='ignored' and b.status='unreconciled' and not exists(select 1 from public.bank_reconciliations br where br.bank_transaction_id=b.id);
 insert into public.bank_reconciliations(workspace_id,bank_transaction_id,target_type,category,note,created_by)
 select s.workspace_id,b.id,'excluded','other_excluded',coalesce(nullif(trim(r.review_note),''),'Ignored for booking during statement review'),auth.uid()
 from public.bank_statement_rows r join public.bank_transactions b on b.id=r.bank_transaction_id
 where r.statement_import_id=s.id and r.review_status='ignored' and b.status='excluded'
 on conflict(bank_transaction_id) do nothing;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(s.workspace_id,'bank_statement_import',s.id,'import',auth.uid(),jsonb_build_object('bank_import_id',import_id,'rows',added,'ignored_rows',(select count(*) from public.bank_statement_rows where statement_import_id=s.id and review_status='ignored')));
 return jsonb_build_object('bank_import_id',import_id,'rows_imported',added);
end $$;

create or replace function public.set_statement_bank_ledger(p_import_id uuid,p_account_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare s public.bank_statement_imports%rowtype;
begin
 select * into s from public.bank_statement_imports where id=p_import_id;
 if not found or not coalesce(public.can_write(s.workspace_id),false) then raise exception 'Statement not found or unauthorized';end if;
 if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=s.workspace_id and is_active and type in('asset','liability')) then raise exception 'Choose the active bank ledger account in this company';end if;
 update public.bank_accounts set ledger_account_id=p_account_id where id=s.bank_account_id and workspace_id=s.workspace_id;
end $$;

create or replace function public.get_statement_workbench(p_import_id uuid,p_account_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare s public.bank_statement_imports%rowtype;result jsonb;
begin
 select * into s from public.bank_statement_imports where id=p_import_id;
 if not found or not coalesce(public.is_workspace_member(s.workspace_id),false) then raise exception 'Statement not found or unauthorized';end if;
 if p_account_id is not null and not exists(select 1 from public.accounts where id=p_account_id and workspace_id=s.workspace_id and is_active and type in('asset','liability')) then raise exception 'Choose the bank ledger account in this company';end if;
 select coalesce(jsonb_agg(jsonb_build_object('row_id',r.id,'bank_transaction',case when b.id is null then null else to_jsonb(b) end,
  'reconciliation',case when br.id is null then null else jsonb_build_object('target_type',br.target_type,'transaction_id',br.transaction_id,'category',br.category,'note',br.note) end,
  'matches',case when b.status='unreconciled' and p_account_id is not null and b.amount<>0 then public.bank_match_candidates(b.id,p_account_id) else '[]'::jsonb end) order by r.row_order),'[]') into result
 from public.bank_statement_rows r left join public.bank_transactions b on b.id=r.bank_transaction_id and b.workspace_id=s.workspace_id left join public.bank_reconciliations br on br.bank_transaction_id=b.id where r.statement_import_id=s.id;
 return result;
end $$;

-- Private movements and simple incoming refunds post as balanced journals, then link atomically.
create or replace function public.post_bank_statement_booking(p_bank_id uuid,p_bank_account_id uuid,p_counter_account_id uuid,p_kind text,p_category text,p_note text,p_fx_rate numeric default 1) returns uuid
language plpgsql security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;br public.bank_reconciliations%rowtype;counter_row public.accounts%rowtype;
 base text;country_code text;fx numeric;bank_amount numeric;year_id uuid;txn_id uuid;request_details jsonb;
begin
 select * into b from public.bank_transactions where id=p_bank_id for update;
 if not found or not coalesce(public.can_write(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 select base_currency,country into base,country_code from public.workspaces where id=b.workspace_id;
 if p_kind not in('private','refund','bank_fee') or p_kind is null then raise exception 'Choose a booking type';end if;
 if nullif(trim(p_note),'') is null then raise exception 'Enter the booking purpose';end if;
 if not exists(select 1 from public.accounts where id=p_bank_account_id and workspace_id=b.workspace_id and is_active and type in('asset','liability')) then raise exception 'Choose the active bank ledger account in this company';end if;
 select * into counter_row from public.accounts where id=p_counter_account_id and workspace_id=b.workspace_id and is_active;
 if not found or p_counter_account_id=p_bank_account_id then raise exception 'Choose a different active counter account in this company';end if;
 if p_kind='private' and counter_row.type not in('equity','asset','liability') then raise exception 'Private movements require an equity or owner clearing account';end if;
 if p_kind='refund' and (b.amount<=0 or p_category not in('tax_refund','svs_refund','other_refund') or p_category is null) then raise exception 'Choose a refund category for an incoming credit';end if;
 if p_kind='refund' and p_category='tax_refund' and counter_row.type not in('asset','liability','equity') then raise exception 'Choose the tax clearing or private account for this refund';end if;
 if p_kind='bank_fee' and (b.amount>=0 or counter_row.type not in('expense','cogs') or p_category is distinct from 'bank_fee') then raise exception 'Bank fees require an outgoing debit and an expense account';end if;
 if p_kind='private' and (p_category not in('private','family_allowance','childcare_allowance') or p_category is null) then raise exception 'Choose a private movement category';end if;
 if p_kind='private' and p_category in('family_allowance','childcare_allowance') and (country_code is distinct from 'AT' or b.amount<=0) then raise exception 'Austrian family benefits require a credit in an Austrian company';end if;
 fx:=case when b.currency=base then 1 else p_fx_rate end;
 if fx is null or fx<=0 or fx='NaN'::numeric then raise exception 'Enter a verified exchange rate to the company currency';end if;
 bank_amount:=round(b.amount*fx,2);
 if bank_amount=0 then raise exception 'A nonzero bank movement is required';end if;
 request_details:=jsonb_build_object('bank_account_id',p_bank_account_id,'counter_account_id',p_counter_account_id,'kind',p_kind,'category',p_category,'note',trim(p_note),'fx_rate',fx);
 select * into br from public.bank_reconciliations where bank_transaction_id=b.id for update;
 if found and br.transaction_id is not null then
  if br.booking_details->'request'=request_details then return br.transaction_id;end if;
  raise exception 'This bank line already has a booking. Open the existing entry instead';
 end if;
 if b.status<>'unreconciled' and not coalesce((b.status='private' and br.target_type='private' and br.transaction_id is null and br.payment_id is null and p_kind='private'),false) then raise exception 'This bank line has already been reconciled';end if;
 if exists(select 1 from public.customer_payments where bank_transaction_id=b.id) then raise exception 'This bank line is already linked to a customer payment';end if;
 if br.id is not null and not (br.target_type='private' and p_kind='private') then raise exception 'This bank line is already linked';end if;
 select id into year_id from public.tax_years where workspace_id=b.workspace_id and b.booked_date between start_date and end_date and status='open';
 if year_id is null then raise exception 'An open tax year is required for the bank booking date';end if;
 if exists(select 1 from public.accounting_periods where workspace_id=b.workspace_id and b.booked_date between period_start and period_end and status='locked') then raise exception 'Accounting period is locked';end if;
 insert into public.transactions(workspace_id,txn_date,txn_type,description,currency,status,tax_year_id,source,invoice_number)
 values(b.workspace_id,b.booked_date,'journal',trim(p_note),base,'draft',year_id,'bank_statement',b.reference) returning id into txn_id;
 insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,memo) values
  (b.workspace_id,txn_id,1,p_bank_account_id,bank_amount,bank_amount,0,coalesce(b.reference,b.description)),
  (b.workspace_id,txn_id,2,p_counter_account_id,-bank_amount,-bank_amount,0,trim(p_note));
 perform public.post_transaction(txn_id,auth.uid());
 if not exists(select 1 from public.transactions where id=txn_id and status='posted') then raise exception 'Posting did not complete; no booking was kept';end if;
 if br.id is not null then
  update public.bank_reconciliations set target_type='transaction',transaction_id=txn_id,category=p_category,note=trim(p_note),booking_details=jsonb_build_object('request',request_details,'source_currency',b.currency,'source_amount',b.amount,'company_currency',base,'company_amount',bank_amount,'previous_classification',br.category) where id=br.id;
 else
  insert into public.bank_reconciliations(workspace_id,bank_transaction_id,target_type,transaction_id,category,note,created_by,booking_details)
  values(b.workspace_id,b.id,'transaction',txn_id,p_category,trim(p_note),auth.uid(),jsonb_build_object('request',request_details,'source_currency',b.currency,'source_amount',b.amount,'company_currency',base,'company_amount',bank_amount));
 end if;
 update public.bank_transactions set status=case when p_kind='private' then 'private' else 'matched' end,matched_transaction_id=txn_id,matched_amount=abs(b.amount) where id=b.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(b.workspace_id,'bank_transaction',b.id,'booking_posted',auth.uid(),jsonb_build_object('transaction_id',txn_id,'request',request_details,'source_amount',b.amount,'source_currency',b.currency,'company_amount',bank_amount));
 return txn_id;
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
 elsif p_kind='private' then
  raise exception 'Private movements now need a ledger booking. Use Create booking and choose Private';
 elsif p_kind='excluded' then
  if p_category is null or p_category not in('internal_transfer','card_settlement','other_excluded') then raise exception 'Choose a classification';end if;
  if p_category in('family_allowance','childcare_allowance') and (b.amount<=0 or not exists(select 1 from public.workspaces where id=b.workspace_id and country='AT')) then raise exception 'Austrian family benefits require a credit in an Austrian company';end if;
  if p_kind='excluded' and nullif(trim(p_note),'') is null then raise exception 'Give a reason for excluding this bank line';end if;
  insert into public.bank_reconciliations(workspace_id,bank_transaction_id,target_type,category,note,created_by) values(b.workspace_id,b.id,p_kind,p_category,p_note,auth.uid()) returning id into link_id;
 else raise exception 'Unsupported reconciliation';end if;
 update public.bank_transactions set status=case when p_kind in('private','excluded') then p_kind else 'matched' end,matched_amount=abs(b.amount) where id=b.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(b.workspace_id,'bank_transaction',b.id,'reconcile',auth.uid(),jsonb_build_object('kind',p_kind,'target_id',p_target_id,'category',p_category,'note',p_note));
 return link_id;
end $$;


create or replace function public.restore_ignored_bank_line(p_bank_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;r public.bank_reconciliations%rowtype;
begin
 select * into b from public.bank_transactions where id=p_bank_id for update;
 if not found or not coalesce(public.can_write(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 select * into r from public.bank_reconciliations where bank_transaction_id=b.id for update;
 if b.status<>'excluded' or (r.id is not null and (r.target_type<>'excluded' or r.transaction_id is not null or r.payment_id is not null)) or b.matched_transaction_id is not null or exists(select 1 from public.customer_payments where bank_transaction_id=b.id) then raise exception 'Only ignored rows without a booking can be restored';end if;
 if r.id is not null then delete from public.bank_reconciliations where id=r.id;end if;
 update public.bank_transactions set status='unreconciled',matched_amount=null where id=b.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(b.workspace_id,'bank_transaction',b.id,'restored_for_booking',auth.uid(),jsonb_build_object('previous_note',r.note));
end $$;
revoke all on function public.restore_ignored_bank_line(uuid) from public,anon;
grant execute on function public.restore_ignored_bank_line(uuid) to authenticated;

revoke all on function public.set_statement_bank_ledger(uuid,uuid),public.get_statement_workbench(uuid,uuid),public.post_bank_statement_booking(uuid,uuid,uuid,text,text,text,numeric) from public,anon;
grant execute on function public.set_statement_bank_ledger(uuid,uuid),public.get_statement_workbench(uuid,uuid),public.post_bank_statement_booking(uuid,uuid,uuid,text,text,text,numeric) to authenticated;
notify pgrst,'reload schema';
commit;
select to_regprocedure('public.get_statement_workbench(uuid,uuid)') is not null
 and to_regprocedure('public.post_bank_statement_booking(uuid,uuid,uuid,text,text,text,numeric)') is not null
 as statement_booking_workbench_ready;
