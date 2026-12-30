-- Restore the transaction pointer required by statement matching and posting.
-- No amounts, dates or ledger entries are changed.
begin;
alter table public.bank_transactions
 add column if not exists matched_transaction_id uuid references public.transactions(id);
create index if not exists bank_matched_transaction_lookup
 on public.bank_transactions(matched_transaction_id) where matched_transaction_id is not null;
update public.bank_transactions b
set matched_transaction_id=r.transaction_id
from public.bank_reconciliations r join public.transactions t on t.id=r.transaction_id
where r.bank_transaction_id=b.id and r.workspace_id=b.workspace_id
 and t.workspace_id=b.workspace_id and r.target_type='transaction'
 and b.matched_transaction_id is null;
notify pgrst,'reload schema';
commit;
select exists(select 1 from information_schema.columns
 where table_schema='public' and table_name='bank_transactions'
 and column_name='matched_transaction_id') as bank_match_pointer_ready;
