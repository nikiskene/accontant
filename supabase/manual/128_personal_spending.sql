-- Run manually in the Samly Supabase SQL editor. No accounting tables are touched.
begin;

create table public.personal_spending_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_label text not null check (length(trim(account_label)) between 1 and 80),
  file_name text not null check (length(file_name) between 1 and 200),
  file_hash text not null check (file_hash ~ '^[a-f0-9]{64}$'),
  file_path text not null,
  status text not null default 'uploaded' check (status in ('uploaded','processing','needs_review','confirmed','failed')),
  currency text,
  statement_from date,
  statement_to date,
  source_purchase_total numeric(16,2),
  source_refund_total numeric(16,2),
  notes text,
  error text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unique(user_id,file_hash),
  unique(user_id,id),
  check (file_path = user_id::text || '/' || id::text || '/statement')
);

create table public.personal_spending_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  import_id uuid not null,
  booked_date date not null,
  merchant text not null check (length(merchant) between 1 and 300),
  description text not null check (length(description) <= 1000),
  amount numeric(16,2) not null check (amount > 0 and amount < 100000000),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  kind text not null check (kind in ('spend','refund','payment','transfer','income')),
  category text not null check (category in ('Groceries','Dining','Travel','Transport','Shopping','Home','Health','Family','Entertainment','Subscriptions','Fees','Other')),
  included boolean not null default true,
  duplicate_candidate boolean not null default false,
  source_page integer,
  fingerprint text not null,
  occurrence integer not null,
  foreign key(user_id,import_id) references public.personal_spending_imports(user_id,id) on delete cascade,
  unique(import_id,fingerprint,occurrence)
);
create index on public.personal_spending_transactions(user_id,booked_date);
create index on public.personal_spending_transactions(user_id,fingerprint,occurrence);

create table public.personal_spending_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  goals text not null default '' check (length(goals) <= 2000)
);
create table public.personal_spending_insights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period text not null,
  currency text not null,
  data_hash text not null,
  content jsonb not null,
  model text not null,
  created_at timestamptz not null default now(),
  unique(user_id,period,currency,data_hash)
);
create table public.personal_spending_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  import_id uuid references public.personal_spending_imports(id) on delete set null,
  action text not null check (action in ('extract','insights','csv')),
  status text not null default 'running' check (status in ('running','completed','failed')),
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  created_at timestamptz not null default now()
);
create index on public.personal_spending_ai_jobs(user_id,created_at);

alter table public.personal_spending_imports enable row level security;
alter table public.personal_spending_transactions enable row level security;
alter table public.personal_spending_preferences enable row level security;
alter table public.personal_spending_insights enable row level security;
alter table public.personal_spending_ai_jobs enable row level security;
create policy spending_import_read on public.personal_spending_imports for select to authenticated using(user_id=auth.uid());
create policy spending_import_insert on public.personal_spending_imports for insert to authenticated with check(user_id=auth.uid());
create policy spending_import_delete on public.personal_spending_imports for delete to authenticated using(user_id=auth.uid() and status <> 'processing');
create policy spending_row_read on public.personal_spending_transactions for select to authenticated using(user_id=auth.uid());
create policy spending_row_edit on public.personal_spending_transactions for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy spending_preferences_owner on public.personal_spending_preferences for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy spending_insights_read on public.personal_spending_insights for select to authenticated using(user_id=auth.uid());
create policy spending_insights_delete on public.personal_spending_insights for delete to authenticated using(user_id=auth.uid());
create policy spending_jobs_read on public.personal_spending_ai_jobs for select to authenticated using(user_id=auth.uid());
revoke all on public.personal_spending_imports, public.personal_spending_transactions, public.personal_spending_preferences, public.personal_spending_insights, public.personal_spending_ai_jobs from anon, authenticated;
grant select,delete on public.personal_spending_imports to authenticated;
grant insert(id,account_label,file_name,file_hash,file_path) on public.personal_spending_imports to authenticated;
grant select on public.personal_spending_transactions to authenticated;
grant update(booked_date,merchant,description,amount,currency,kind,category,included) on public.personal_spending_transactions to authenticated;
grant select,insert,update,delete on public.personal_spending_preferences to authenticated;
grant select,delete on public.personal_spending_insights to authenticated;
grant select on public.personal_spending_ai_jobs to authenticated;
grant all on public.personal_spending_imports, public.personal_spending_transactions, public.personal_spending_preferences, public.personal_spending_insights, public.personal_spending_ai_jobs to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('personal-spending','personal-spending',false,12582912,array['application/pdf','text/csv','application/vnd.ms-excel'])
on conflict(id) do nothing;
create policy spending_file_read on storage.objects for select to authenticated
using(bucket_id='personal-spending' and (storage.foldername(name))[1]=auth.uid()::text);
create policy spending_file_upload on storage.objects for insert to authenticated
with check(bucket_id='personal-spending' and (storage.foldername(name))[1]=auth.uid()::text and exists(
  select 1 from public.personal_spending_imports i where i.user_id=auth.uid() and i.file_path=name and i.status='uploaded'
));
create policy spending_file_delete on storage.objects for delete to authenticated
using(bucket_id='personal-spending' and (storage.foldername(name))[1]=auth.uid()::text and not exists(
  select 1 from public.personal_spending_imports i where i.file_path=name and i.status='processing'
));

-- Service-only reservation serializes requests per user and limits API calls.
create function public.personal_spending_claim(p_user uuid,p_action text,p_import uuid default null)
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
  if p_action<>'csv' and ((select count(*) from personal_spending_ai_jobs where user_id=p_user and action<>'csv' and created_at>=now()-interval '24 hours')>=20
    or (select count(*) from personal_spending_ai_jobs where user_id=p_user and action<>'csv' and created_at>=now()-interval '30 days')>=60)
    then raise exception 'Spending AI limit reached (20 requests per 24 hours, 60 per 30 days).'; end if;
  if p_action in ('extract','csv') then
    select * into item from personal_spending_imports where id=p_import and user_id=p_user for update;
    if not found or item.status not in ('uploaded','failed') then raise exception 'Statement is unavailable or already extracted.'; end if;
    update personal_spending_imports set status='processing',error=null where id=p_import;
  end if;
  insert into personal_spending_ai_jobs(user_id,action,import_id) values(p_user,p_action,p_import) returning id into job;
  return job;
end $$;

-- Atomically replace staging rows and mark them ready for human review.
create function public.personal_spending_finish(p_user uuid,p_import uuid,p_job uuid,p_data jsonb)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare item public.personal_spending_imports; r jsonb; sig text; ordinal integer; duplicate boolean;
begin
  select * into item from personal_spending_imports where id=p_import and user_id=p_user for update;
  if not found or item.status<>'processing' or not exists(select 1 from personal_spending_ai_jobs where id=p_job and user_id=p_user and import_id=p_import and status='running') then raise exception 'Extraction is no longer active.'; end if;
  if jsonb_array_length(p_data->'rows') not between 1 and 500 then raise exception 'Statement must contain 1–500 transactions.'; end if;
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

create function public.personal_spending_confirm(p_import uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform 1 from personal_spending_imports where id=p_import and user_id=auth.uid() and status='needs_review' for update;
  if not found then raise exception 'Statement is not ready for confirmation.'; end if;
  if not exists(select 1 from personal_spending_transactions where import_id=p_import) then raise exception 'Statement has no transactions.'; end if;
  update personal_spending_imports set status='confirmed',confirmed_at=now() where id=p_import;
end $$;

-- Deleting a statement also removes reports derived from its transactions.
create function public.personal_spending_forget_reports()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  delete from personal_spending_insights where user_id=old.user_id;
  return old;
end $$;
create trigger personal_spending_forget_reports after delete on public.personal_spending_imports
for each row execute function public.personal_spending_forget_reports();
revoke all on function public.personal_spending_forget_reports() from public,anon,authenticated;

revoke all on function public.personal_spending_claim(uuid,text,uuid),public.personal_spending_finish(uuid,uuid,uuid,jsonb),public.personal_spending_confirm(uuid) from public,anon,authenticated;
grant execute on function public.personal_spending_claim(uuid,text,uuid),public.personal_spending_finish(uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.personal_spending_confirm(uuid) to authenticated;
commit;
