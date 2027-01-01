-- Run manually once (or rerun safely) after SQL 128–130.
begin;
alter table public.personal_spending_imports add column if not exists verification jsonb;
create table if not exists public.personal_spending_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null check(length(label) between 1 and 150),
  pattern text not null check(length(pattern) between 2 and 150 and pattern=lower(trim(pattern))),
  match_mode text not null default 'exact' check(match_mode in ('exact','prefix','contains')),
  match_scope text not null default 'merchant' check(match_scope in ('merchant','transaction_text','kind')),
  applies_to_kind text not null default 'all' check(applies_to_kind in ('all','spend','refund','income','transfer','payment')),
  set_category text check(set_category in ('Groceries','Dining','Travel','Transport','Shopping','Home','Health','Family','Entertainment','Subscriptions','Fees','Other')),
  set_kind text check(set_kind in ('spend','refund','payment','transfer','income')),
  set_included boolean,
  created_at timestamptz not null default now(),
  unique(user_id,pattern,match_mode,match_scope,applies_to_kind),
  check(set_category is not null or set_kind is not null or set_included is not null)
);
alter table public.personal_spending_rules enable row level security;
drop policy if exists spending_rules_owner on public.personal_spending_rules;
create policy spending_rules_owner on public.personal_spending_rules for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
revoke all on public.personal_spending_rules from public,anon,authenticated;
grant select,delete on public.personal_spending_rules to authenticated;
grant all on public.personal_spending_rules to service_role;

create or replace function public.personal_spending_rule_matches(r public.personal_spending_rules,p_merchant text,p_description text,p_kind text)
returns boolean language sql immutable set search_path=public,pg_temp as $$
 select (r.applies_to_kind='all' or r.applies_to_kind=p_kind) and case r.match_mode
   when 'exact' then haystack=r.pattern when 'prefix' then left(haystack,length(r.pattern))=r.pattern else strpos(haystack,r.pattern)>0 end
 from (select lower(regexp_replace(trim(case r.match_scope when 'kind' then p_kind when 'transaction_text' then coalesce(p_merchant,'')||' '||coalesce(p_description,'') else coalesce(p_merchant,'') end),'\s+',' ','g')) as haystack) s;
$$;
create or replace function public.personal_spending_apply_saved_rules()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.personal_spending_rules; category_set boolean:=false; kind_set boolean:=false; included_set boolean:=false; original_kind text:=new.kind;
begin
  for r in select * from personal_spending_rules where user_id=new.user_id and personal_spending_rule_matches(personal_spending_rules,new.merchant,new.description,original_kind)
    order by case match_mode when 'exact' then 0 when 'prefix' then 1 else 2 end,length(pattern) desc,id loop
    if not category_set and r.set_category is not null then new.category:=r.set_category;category_set:=true;end if;
    if not kind_set and r.set_kind is not null then new.kind:=r.set_kind;kind_set:=true;end if;
    if not included_set and r.set_included is not null then new.included:=r.set_included;included_set:=true;end if;
  end loop;
  return new;
end $$;
drop trigger if exists personal_spending_apply_saved_rules on public.personal_spending_transactions;
create trigger personal_spending_apply_saved_rules before insert on public.personal_spending_transactions for each row execute function public.personal_spending_apply_saved_rules();

create or replace function public.personal_spending_save_rule(p_rule jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare owner_id uuid:=auth.uid(); saved public.personal_spending_rules; affected integer;
begin
 if owner_id is null then raise exception 'Sign in again.';end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 insert into personal_spending_rules(user_id,label,pattern,match_mode,match_scope,applies_to_kind,set_category,set_kind,set_included)
 values(owner_id,p_rule->>'label',lower(trim(p_rule->>'pattern')),coalesce(p_rule->>'match_mode','exact'),coalesce(p_rule->>'match_scope','merchant'),coalesce(p_rule->>'applies_to_kind','all'),nullif(p_rule->>'set_category',''),nullif(p_rule->>'set_kind',''),(p_rule->>'set_included')::boolean)
 on conflict(user_id,pattern,match_mode,match_scope,applies_to_kind) do update set label=excluded.label,set_category=excluded.set_category,set_kind=excluded.set_kind,set_included=excluded.set_included
 returning * into saved;
 update personal_spending_transactions t set category=coalesce(saved.set_category,t.category),kind=coalesce(saved.set_kind,t.kind),included=coalesce(saved.set_included,t.included)
 where t.user_id=owner_id and personal_spending_rule_matches(saved,t.merchant,t.description,t.kind);
 get diagnostics affected=row_count;
 return jsonb_build_object('rule',to_jsonb(saved),'affected',affected);
end $$;

create or replace function public.personal_spending_invalidate_verification()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='DELETE' or old.amount is distinct from new.amount or old.booked_date is distinct from new.booked_date or old.currency is distinct from new.currency then
  update personal_spending_imports set verification=null where id=old.import_id and user_id=old.user_id;
 end if;
 return null;
end $$;
drop trigger if exists personal_spending_invalidate_verification on public.personal_spending_transactions;
create trigger personal_spending_invalidate_verification after update or delete on public.personal_spending_transactions for each row execute function public.personal_spending_invalidate_verification();

create or replace function public.personal_spending_confirm_verified()
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare affected integer;
begin
 update personal_spending_imports i set status='confirmed',confirmed_at=now()
 where user_id=auth.uid() and status='needs_review' and verification->>'method'='n26_text'
 and (verification->>'version')::integer>=2
 and (verification->>'balanced_accounts')::integer=(verification->>'account_count')::integer
 and (verification->>'row_count')::integer=(select count(*) from personal_spending_transactions t where t.import_id=i.id and t.user_id=auth.uid());
 get diagnostics affected=row_count;return affected;
end $$;
revoke all on function public.personal_spending_rule_matches(public.personal_spending_rules,text,text,text),public.personal_spending_apply_saved_rules(),public.personal_spending_invalidate_verification(),public.personal_spending_save_rule(jsonb),public.personal_spending_confirm_verified() from public,anon,authenticated;
grant execute on function public.personal_spending_save_rule(jsonb),public.personal_spending_confirm_verified() to authenticated;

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
    source_refund_total=(p_data->>'refund_total')::numeric,notes=p_data->>'notes',verification=p_data->'verification',error=null where id=p_import;
  update personal_spending_ai_jobs set status='completed' where id=p_job;
end $$;


commit;
