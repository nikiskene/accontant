-- SAMLY: company-specific supplier expense defaults. Run once before using defaults.
-- Additive only: does not modify existing receipts, bookings, or supplier identity.
begin;
alter table public.counterparties
 add column if not exists default_purchase_vat_code_id uuid references public.vat_codes(id) on delete set null,
 add column if not exists default_expense_account_id uuid references public.accounts(id) on delete set null,
 add column if not exists default_private_percent numeric(5,2),
 add column if not exists default_payment_account_id uuid references public.accounts(id) on delete set null;

create or replace function public.validate_supplier_expense_defaults() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.default_private_percent is not null and
    (new.default_private_percent<0 or new.default_private_percent>100 or new.default_private_percent='NaN'::numeric) then
  raise exception 'Supplier private share must be between 0 and 100 percent';
 end if;
 if new.default_purchase_vat_code_id is not null and not exists(
  select 1 from public.vat_codes v where v.id=new.default_purchase_vat_code_id
   and v.workspace_id=new.workspace_id and v.applies_to in('purchases','both')) then
  raise exception 'Supplier VAT default must be a purchase VAT code in this company';
 end if;
 if new.default_expense_account_id is not null and not exists(
  select 1 from public.accounts a where a.id=new.default_expense_account_id
   and a.workspace_id=new.workspace_id and a.is_active and a.type in('expense','cogs','asset')) then
  raise exception 'Supplier expense default must be an active expense or asset account in this company';
 end if;
 if new.default_payment_account_id is not null and not exists(
  select 1 from public.accounts a where a.id=new.default_payment_account_id
   and a.workspace_id=new.workspace_id and a.is_active and a.type in('asset','liability','equity')) then
  raise exception 'Supplier payment default must be an active payment or clearing account in this company';
 end if;
 return new;
end $$;
revoke all on function public.validate_supplier_expense_defaults() from public,anon,authenticated;
drop trigger if exists counterparties_validate_expense_defaults on public.counterparties;
create trigger counterparties_validate_expense_defaults
 before insert or update of workspace_id,default_purchase_vat_code_id,default_expense_account_id,default_private_percent,default_payment_account_id
 on public.counterparties for each row execute function public.validate_supplier_expense_defaults();
comment on column public.counterparties.default_purchase_vat_code_id is 'Company-local purchase default; separate from customer sales VAT defaults. Receipt choices remain editable.';
notify pgrst,'reload schema';
commit;
select jsonb_build_object(
 'supplier_expense_defaults',exists(select 1 from information_schema.columns where table_schema='public' and table_name='counterparties' and column_name='default_purchase_vat_code_id'),
 'company_validation',exists(select 1 from pg_trigger where tgname='counterparties_validate_expense_defaults' and not tgisinternal)
) as verification;
