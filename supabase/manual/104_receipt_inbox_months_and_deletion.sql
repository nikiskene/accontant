-- Inbox organisation and explicit permanent removal of never-booked receipts.
-- Run in samly.cc before deploying the matching functions and frontend.
begin;
create or replace function public.receipt_date_token(p_text text) returns date
language plpgsql immutable set search_path=public as $$
declare m text[]; y integer; mon integer; d integer; name text;
begin
 p_text:=regexp_replace(coalesce(p_text,''),'^[[:space:]>]*(invoice[[:space:]]+date|receipt[[:space:]]+date|reminder[[:space:]]+date|rechnungsdatum|belegdatum|mahnungsdatum|sent|date|gesendet|datum)[[:space:]]*:[[:space:]]*','','i');
 p_text:=regexp_replace(trim(p_text),'^[[:alpha:]]+,[[:space:]]*','','i');
 m:=regexp_match(p_text,'^([12][0-9]{3})-([01][0-9])-([0-3][0-9])');
 if m is not null then return make_date(m[1]::integer,m[2]::integer,m[3]::integer);end if;
 m:=regexp_match(p_text,'^([0-3]?[0-9])\.?[[:space:]]+(jan[a-z]*|feb[a-z]*|mar[a-z]*|mär[a-z]*|maerz|apr[a-z]*|may|mai|jun[a-z]*|jul[a-z]*|aug[a-z]*|sep[a-z]*|oct[a-z]*|okt[a-z]*|nov[a-z]*|dec[a-z]*|dez[a-z]*)[[:space:]]+([12][0-9]{3})','i');
 if m is not null then d:=m[1]::integer;name:=lower(left(m[2],3));y:=m[3]::integer;
 else
  m:=regexp_match(p_text,'^(jan[a-z]*|feb[a-z]*|mar[a-z]*|mär[a-z]*|maerz|apr[a-z]*|may|mai|jun[a-z]*|jul[a-z]*|aug[a-z]*|sep[a-z]*|oct[a-z]*|okt[a-z]*|nov[a-z]*|dec[a-z]*|dez[a-z]*)[[:space:]]+([0-3]?[0-9]),?[[:space:]]+([12][0-9]{3})','i');
  if m is null then return null;end if;name:=lower(left(m[1],3));d:=m[2]::integer;y:=m[3]::integer;
 end if;
 mon:=case name when 'jan' then 1 when 'feb' then 2 when 'mar' then 3 when 'mär' then 3 when 'mae' then 3 when 'apr' then 4 when 'may' then 5 when 'mai' then 5 when 'jun' then 6 when 'jul' then 7 when 'aug' then 8 when 'sep' then 9 when 'oct' then 10 when 'okt' then 10 when 'nov' then 11 when 'dec' then 12 when 'dez' then 12 end;
 return make_date(y,mon,d);
exception when datetime_field_overflow or invalid_datetime_format then return null;
end $$;
create or replace function public.receipt_original_email_date(p_body text,p_headers jsonb,p_subject text) returns date
language plpgsql immutable set search_path=public as $$
declare dates date[]; candidates text[]; line text;
begin
 -- Invoice-labelled dates take precedence over forwarding/envelope dates.
 select array_agg(value) into candidates from regexp_split_to_table(coalesce(p_body,''),E'\n') value
 where value ~* '^[[:space:]>]*(invoice[[:space:]]+date|receipt[[:space:]]+date|reminder[[:space:]]+date|rechnungsdatum|belegdatum|mahnungsdatum)[[:space:]]*:';
 if cardinality(candidates)>0 then
  select array_agg(distinct public.receipt_date_token(value)) into dates from unnest(candidates) value;
  if cardinality(dates)=1 and dates[1] is not null then return dates[1];end if;return null;
 end if;
 -- A single original Date/Sent header in a forwarded message is usable. Mixed chains are not guessed.
 select array_agg(value) into candidates from regexp_split_to_table(coalesce(p_body,''),E'\n') value
 where value ~* '^[[:space:]>]*(sent|date|gesendet|datum)[[:space:]]*:';
 if cardinality(candidates)>0 then
  select array_agg(distinct public.receipt_date_token(value)) into dates from unnest(candidates) value;
  if cardinality(dates)=1 and dates[1] is not null then return dates[1];end if;return null;
 end if;
 if coalesce(p_subject,'') ~* '^[[:space:]]*(fw|fwd|wg|re|aw)[[:space:]]*:' or coalesce(p_body,'') ~* '(forwarded message|weitergeleitete nachricht|original message|ursprüngliche nachricht)' then return null;end if;
 select array_agg(coalesce(value->>'value',value->>'Value')) into candidates from jsonb_array_elements(case when jsonb_typeof(p_headers)='array' then p_headers else '[]'::jsonb end) value
 where lower(coalesce(value->>'name',value->>'Name'))='date';
 if cardinality(candidates)>0 then
  select array_agg(distinct public.receipt_date_token(value)) into dates from unnest(candidates) value;
  if cardinality(dates)=1 and dates[1] is not null then return dates[1];end if;
 end if;
 return null;
end $$;
revoke all on function public.receipt_date_token(text),public.receipt_original_email_date(text,jsonb,text) from public,anon;
grant execute on function public.receipt_date_token(text),public.receipt_original_email_date(text,jsonb,text) to authenticated,service_role;
create or replace view public.receipt_inbox_items with (security_invoker=true) as
 select r.*,case when r.status='booked' then exists(select 1 from public.transactions t where t.id=r.transaction_id and t.workspace_id=r.workspace_id and t.status='posted') else null end as booking_posted,coalesce(r.document_date,public.receipt_original_email_date(e.body_text,e.headers,e.subject)) as inbox_date,
 case when r.document_date is not null then 'receipt' else 'original_email_or_undated' end::text as inbox_date_source,
 case when r.status='failed' or r.workspace_id is null or w.country not in('AT','AE') or w.country is null then 'lost' when w.country='AT' then 'eu' else 'fzco' end::text as inbox_tab
 from public.receipt_candidates r left join public.receipt_emails e on e.id=r.email_id left join public.workspaces w on w.id=r.workspace_id;
revoke all on public.receipt_inbox_items from anon;
grant select on public.receipt_inbox_items to authenticated,service_role;
create or replace function public.receipt_inbox_months()
returns table(inbox_tab text,inbox_month text,status text,item_count bigint)
language sql stable security invoker set search_path=public as $$
 select i.inbox_tab,coalesce(to_char(i.inbox_date,'YYYY-MM'),'undated'),i.status,count(*)
 from public.receipt_inbox_items i group by i.inbox_tab,coalesce(to_char(i.inbox_date,'YYYY-MM'),'undated'),i.status;
$$;
revoke all on function public.receipt_inbox_months() from public,anon;
grant execute on function public.receipt_inbox_months() to authenticated;

create table if not exists public.receipt_deleted_sources(fingerprint text primary key,created_at timestamptz not null default now());
alter table public.receipt_deleted_sources enable row level security;
revoke all on public.receipt_deleted_sources from public,anon,authenticated;
grant all on public.receipt_deleted_sources to service_role;
create or replace function public.receipt_source_deleted(p_mailbox_id uuid,p_graph_id text,p_source_key text)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.receipt_deleted_sources where fingerprint=md5(jsonb_build_array(p_mailbox_id,p_graph_id,p_source_key)::text));
$$;
revoke all on function public.receipt_source_deleted(uuid,text,text) from public,anon,authenticated;
grant execute on function public.receipt_source_deleted(uuid,text,text) to service_role;
create table if not exists public.receipt_file_deletions(
 id uuid primary key default gen_random_uuid(),receipt_id uuid not null,created_by uuid not null references auth.users(id),
 bucket text not null check(bucket in('receipt-originals','receipt-quarantine')),path text not null,
 created_at timestamptz not null default now(),last_error text,unique(bucket,path)
);
alter table public.receipt_file_deletions enable row level security;
revoke all on public.receipt_file_deletions from public,anon,authenticated;
grant all on public.receipt_file_deletions to service_role;
create or replace function public.delete_unbooked_receipt(p_id uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.receipt_candidates%rowtype;e public.receipt_emails%rowtype;dependent record;file record;
begin
 if auth.uid() is null then raise exception 'Sign in before deleting a receipt';end if;
 select * into r from public.receipt_candidates where id=p_id for update;
 if not found then return jsonb_build_object('deleted',true);end if;
 if not coalesce(public.can_read_receipt(r.id),false) then raise exception 'Receipt not accessible';end if;
 select * into e from public.receipt_emails where id=r.email_id;
 if not (coalesce(public.can_write(r.workspace_id),false) or coalesce(public.can_review_receipt_mailbox(e.mailbox_id),false)) then raise exception 'No permission to delete this receipt';end if;
 if r.revision<>p_revision then raise exception 'Receipt changed. Reopen it before deleting';end if;
 if r.status='booked' or r.transaction_id is not null
  or exists(select 1 from public.receipt_revisions where receipt_id=r.id and (snapshot->>'status'='booked' or nullif(snapshot->>'transaction_id','') is not null))
  or exists(select 1 from public.receipt_learning_rules where source_receipt_id=r.id)
  or exists(select 1 from public.receipt_candidates where duplicate_of=r.id and (status='booked' or transaction_id is not null)) then
  raise exception 'Booked receipts and documents supporting a booked receipt cannot be permanently deleted. Use an accounting correction';
 end if;
 -- Preserve no invoice facts in the re-import blocker, only a one-way source fingerprint.
 if e.id is not null then
  insert into public.receipt_deleted_sources(fingerprint) values(md5(jsonb_build_array(e.mailbox_id,e.graph_id,r.source_key)::text)) on conflict do nothing;
 end if;
 for file in
  select coalesce(r.file_bucket,'receipt-originals') as bucket,r.file_path as path where r.file_path is not null
  union select coalesce(snapshot->>'file_bucket','receipt-originals'),snapshot->>'file_path' from public.receipt_revisions where receipt_id=r.id and snapshot->>'file_path' is not null
 loop
  if file.bucket in('receipt-originals','receipt-quarantine') and not exists(select 1 from public.receipt_candidates x where x.id<>r.id and x.file_bucket=file.bucket and x.file_path=file.path) then
   insert into public.receipt_file_deletions(receipt_id,created_by,bucket,path) values(r.id,auth.uid(),file.bucket,file.path) on conflict(bucket,path) do nothing;
  end if;
 end loop;
 for dependent in select * from public.receipt_candidates where duplicate_of=r.id for update loop
  if dependent.status='booked' or dependent.transaction_id is not null then raise exception 'A booked receipt references this document; use a correction';end if;
  insert into public.receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor)
  values(dependent.id,dependent.workspace_id,dependent.revision,to_jsonb(dependent),'Unbooked duplicate source permanently removed',auth.uid());
  update public.receipt_candidates set duplicate_of=null,revision=revision+1,updated_at=now() where id=dependent.id;
 end loop;
 delete from public.receipt_processing_events where receipt_id=r.id;
 delete from public.receipt_ai_usage where receipt_id=r.id;
 delete from public.receipt_revisions where receipt_id=r.id;
 delete from public.audit_events where entity_type='receipt' and entity_id=r.id;
 delete from public.receipt_candidates where id=r.id;
 if e.id is not null and not exists(select 1 from public.receipt_candidates where email_id=e.id) then
  insert into public.receipt_deleted_sources(fingerprint) values(md5(jsonb_build_array(e.mailbox_id,e.graph_id,'*')::text)) on conflict do nothing;
  delete from public.receipt_processing_events where email_id=e.id;
  delete from public.receipt_emails where id=e.id;
 end if;
 if r.workspace_id is not null then
  insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
  values(r.workspace_id,'receipt_deletion',r.id,'deleted_unbooked_receipt',auth.uid(),'{}');
 end if;
 return jsonb_build_object('deleted',true);
end $$;
revoke all on function public.delete_unbooked_receipt(uuid,integer) from public,anon;
grant execute on function public.delete_unbooked_receipt(uuid,integer) to authenticated;
commit;
notify pgrst, 'reload schema';
select to_regclass('public.receipt_inbox_items') is not null as inbox_month_tabs,
 to_regprocedure('public.delete_unbooked_receipt(uuid,integer)') is not null as permanent_unbooked_deletion;
