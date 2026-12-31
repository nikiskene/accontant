-- Run once manually after SQL 128. Independent of bank-reuse SQL 129.
-- Persists completed PDF batches so large files never need re-uploading to resume.
begin;
alter table public.personal_spending_imports
  add column extraction_next_page integer not null default 1,
  add column extraction_total_pages integer;
create table public.personal_spending_extraction_chunks (
  import_id uuid not null,
  user_id uuid not null,
  page_from integer not null,
  page_to integer not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  primary key(import_id,page_from),
  foreign key(user_id,import_id) references public.personal_spending_imports(user_id,id) on delete cascade,
  check(page_from>=1 and page_to>=page_from and page_to<=500)
);
alter table public.personal_spending_extraction_chunks enable row level security;
revoke all on public.personal_spending_extraction_chunks from public,anon,authenticated;
grant all on public.personal_spending_extraction_chunks to service_role;

create or replace function public.personal_spending_claim(p_user uuid,p_action text,p_import uuid default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare job uuid; item public.personal_spending_imports;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
  if p_action not in ('extract','insights','csv') then raise exception 'Invalid action'; end if;
  -- Recover requests interrupted by a function timeout. Attempts still count toward limits.
  update personal_spending_imports set status='failed',error='Processing was interrupted. You can retry.'
    where user_id=p_user and status='processing' and id in (
      select import_id from personal_spending_ai_jobs where user_id=p_user and status='running' and created_at<now()-interval '10 minutes');
  update personal_spending_ai_jobs set status='failed' where user_id=p_user and status='running' and created_at<now()-interval '10 minutes';
  if exists(select 1 from personal_spending_ai_jobs where user_id=p_user and status='running') then raise exception 'Another spending request is running. Please wait.'; end if;
  if p_action<>'csv' and ((select count(*) from personal_spending_ai_jobs where user_id=p_user and action<>'csv' and created_at>=now()-interval '24 hours')>=100
    or (select count(*) from personal_spending_ai_jobs where user_id=p_user and action<>'csv' and created_at>=now()-interval '30 days')>=300)
    then raise exception 'Spending AI limit reached (100 requests per 24 hours, 300 per 30 days).'; end if;
  if p_action in ('extract','csv') then
    select * into item from personal_spending_imports where id=p_import and user_id=p_user for update;
    if not found or item.status not in ('uploaded','failed') then raise exception 'Statement is unavailable or already extracted.'; end if;
    update personal_spending_imports set status='processing',error=null where id=p_import;
  end if;
  insert into personal_spending_ai_jobs(user_id,action,import_id) values(p_user,p_action,p_import) returning id into job;
  return job;
end $$;

create or replace function public.personal_spending_finish(p_user uuid,p_import uuid,p_job uuid,p_data jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.personal_spending_imports; r jsonb; sig text; ordinal integer; duplicate boolean;
begin
  select * into item from personal_spending_imports where id=p_import and user_id=p_user for update;
  if not found or item.status<>'processing' or not exists(select 1 from personal_spending_ai_jobs where id=p_job and user_id=p_user and import_id=p_import and status='running') then raise exception 'Extraction is no longer active.'; end if;
  if jsonb_array_length(p_data->'rows') not between 1 and 5000 then raise exception 'Statement must contain 1–5000 transactions.'; end if;
  delete from personal_spending_transactions where import_id=p_import;
  for r in select value from jsonb_array_elements(p_data->'rows') loop
    sig := md5(lower(trim(item.account_label))||'|'||(r->>'booked_date')||'|'||lower(regexp_replace(trim(r->>'merchant'),'\s+',' ','g'))||'|'||((r->>'amount')::numeric)::text||'|'||(r->>'currency')||'|'||(r->>'kind'));
    select count(*)+1 into ordinal from personal_spending_transactions where import_id=p_import and fingerprint=sig;
    select exists(select 1 from personal_spending_transactions where user_id=p_user and import_id<>p_import and fingerprint=sig and occurrence=ordinal) into duplicate;
    insert into personal_spending_transactions(user_id,import_id,booked_date,merchant,description,amount,currency,kind,category,included,duplicate_candidate,source_page,fingerprint,occurrence)
      values(p_user,p_import,(r->>'booked_date')::date,r->>'merchant',r->>'description',(r->>'amount')::numeric,r->>'currency',r->>'kind',r->>'category',not duplicate,duplicate,nullif(r->>'source_page','')::integer,sig,ordinal);
  end loop;
  update personal_spending_imports set status='needs_review',currency=p_data->>'currency',statement_from=(p_data->>'statement_from')::date,
    statement_to=(p_data->>'statement_to')::date, source_purchase_total=(p_data->>'purchase_total')::numeric,
    source_refund_total=(p_data->>'refund_total')::numeric,notes=p_data->>'notes',error=null where id=p_import;
  update personal_spending_ai_jobs set status='completed' where id=p_job;
end $$;

create function public.personal_spending_save_chunk(p_user uuid,p_import uuid,p_job uuid,p_from integer,p_to integer,p_total integer,p_data jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.personal_spending_imports;
begin
  select * into item from personal_spending_imports where id=p_import and user_id=p_user for update;
  if not found or item.status<>'processing' or not exists(select 1 from personal_spending_ai_jobs where id=p_job and user_id=p_user and import_id=p_import and status='running') then raise exception 'Extraction is no longer active.'; end if;
  if p_total not between 1 and 500 or p_from<>item.extraction_next_page or p_to<>least(p_from+19,p_total) or p_to<p_from
     or (item.extraction_total_pages is not null and item.extraction_total_pages<>p_total) then raise exception 'PDF progress changed. Refresh and retry.'; end if;
  insert into personal_spending_extraction_chunks(import_id,user_id,page_from,page_to,data)
    values(p_import,p_user,p_from,p_to,p_data);
  update personal_spending_imports set extraction_next_page=p_to+1,extraction_total_pages=p_total,
    currency=coalesce(currency,p_data->>'currency'),
    status=case when p_to<p_total then 'uploaded' else 'processing' end,error=null
    where id=p_import;
  -- The final job stays active until personal_spending_finish commits the rows.
  if p_to<p_total then update personal_spending_ai_jobs set status='completed' where id=p_job; end if;
end $$;
revoke all on function public.personal_spending_save_chunk(uuid,uuid,uuid,integer,integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.personal_spending_save_chunk(uuid,uuid,uuid,integer,integer,integer,jsonb) to service_role;
commit;
