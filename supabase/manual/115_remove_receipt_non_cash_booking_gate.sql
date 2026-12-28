-- Removes the mandatory miles/points confirmation. Receipt evidence and normal booking checks remain.
begin;
drop trigger if exists receipt_non_cash_payment_guard on public.receipt_candidates;
drop function if exists public.guard_receipt_non_cash_payment();
notify pgrst,'reload schema';
commit;
select not exists(select 1 from pg_trigger where tgname='receipt_non_cash_payment_guard' and not tgisinternal) as miles_points_booking_unblocked;
