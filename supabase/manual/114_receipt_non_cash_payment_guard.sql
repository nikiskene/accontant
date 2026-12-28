-- Run after 113. No ledger entries or automatic bookings are created.
begin;
create or replace function public.guard_receipt_non_cash_payment() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.status='booked' and (coalesce(new.extraction->'payment'->>'review_required','false')='true' or new.extraction->'payment'->>'method' in ('miles','points','mixed')) and (coalesce(new.booking->>'non_cash_reviewed','false')<>'true' or length(trim(coalesce(new.booking->>'payment_review_reason','')))<10) then
  raise exception 'Miles/points payment: review the non-cash settlement and document the posting account before booking';
 end if;
 return new;
end $$;
revoke all on function public.guard_receipt_non_cash_payment() from public,anon,authenticated;
drop trigger if exists receipt_non_cash_payment_guard on public.receipt_candidates;
create trigger receipt_non_cash_payment_guard before insert or update on public.receipt_candidates for each row execute function public.guard_receipt_non_cash_payment();
notify pgrst,'reload schema';
commit;
select exists(select 1 from pg_trigger where tgname='receipt_non_cash_payment_guard' and not tgisinternal) as non_cash_booking_guard;
