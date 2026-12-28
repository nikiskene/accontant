-- USER-RUN ONLY. Replace the email before executing. No Production entitlement is created.
-- First inspect the selected account. It must be your separate, non-exempt review account.
select id, billing_email, plan_code, subscription_status
from public.samly_accounts where lower(billing_email)=lower('REPLACE_REVIEWER_EMAIL');

-- Run this block only after confirming the row above.
insert into public.samly_apple_review_accounts(account_id,expires_at)
select id,now()+interval '30 days' from public.samly_accounts
where lower(billing_email)=lower('REPLACE_REVIEWER_EMAIL') and plan_code='free_setup'
 and (complimentary_until is null or complimentary_until<=now())
on conflict(account_id) do update set expires_at=excluded.expires_at;

-- After review, remove the exception using the confirmed account ID:
-- delete from public.samly_apple_review_accounts where account_id='REPLACE_CONFIRMED_ACCOUNT_UUID';
