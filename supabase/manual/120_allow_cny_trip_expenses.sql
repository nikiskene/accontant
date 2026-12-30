-- Owner-run fix for the legacy trip currency allowlist.
-- Preserve every previously allowed currency and add the ISO code CNY.
begin;
do $$
declare previous_check text;
begin
 select pg_get_expr(c.conbin,c.conrelid) into previous_check
 from pg_constraint c
 where c.conrelid='public.trip_expenses'::regclass
   and c.conname='trip_expenses_currency_check' and c.contype='c';
 if previous_check is null then
  raise exception 'Expected trip_expenses_currency_check was not found; no changes made';
 end if;
 alter table public.trip_expenses drop constraint trip_expenses_currency_check;
 execute format('alter table public.trip_expenses add constraint trip_expenses_currency_check check ((%s) or currency = %L)',previous_check,'CNY');
end $$;
notify pgrst,'reload schema';
commit;
select position('CNY' in pg_get_constraintdef(c.oid))>0 as cny_trip_currency_ready,
 pg_get_constraintdef(c.oid) as currency_constraint
from pg_constraint c where c.conrelid='public.trip_expenses'::regclass
 and c.conname='trip_expenses_currency_check';
