-- Owner-run automatic receipt intake, every five minutes. No credential copying required.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create table if not exists public.receipt_job_auth(id boolean primary key default true check(id),secret text not null);
alter table public.receipt_job_auth enable row level security;
revoke all on public.receipt_job_auth from anon,authenticated;
insert into public.receipt_job_auth(id,secret)values(true,gen_random_uuid()::text||gen_random_uuid()::text)on conflict(id)do nothing;
create or replace function public.valid_receipt_job_key(p_secret text) returns boolean
language sql stable security definer set search_path=public as $$
 select p_secret is not null and length(p_secret)>=64 and exists(select 1 from public.receipt_job_auth where id and secret=p_secret);
$$;
revoke all on function public.valid_receipt_job_key(text) from public,anon,authenticated;
grant execute on function public.valid_receipt_job_key(text) to service_role;
select cron.schedule('samly-receipt-ingestion','*/5 * * * *',$job$
 select net.http_post(
  url:='https://ndktajhxihahgfdcsuij.supabase.co/functions/v1/ingest-receipts',
  headers:=jsonb_build_object('Content-Type','application/json','x-receipt-job-key',(select secret from public.receipt_job_auth where id)),
  body:='{}'::jsonb,timeout_milliseconds:=120000
 );
$job$);
notify pgrst,'reload schema';
commit;
select jsonb_build_object('scheduled_receipt_sync',exists(select 1 from cron.job where jobname='samly-receipt-ingestion' and active),'job_key_validation',to_regprocedure('public.valid_receipt_job_key(text)')is not null)as verification;
