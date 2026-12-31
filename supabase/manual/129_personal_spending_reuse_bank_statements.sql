-- Run once manually after 128_personal_spending.sql. Reuses extracted rows;
-- never changes accounting statements, bank transactions or stored source files.
begin;
alter table public.personal_spending_imports
  add column source_kind text not null default 'upload' check(source_kind in ('upload','bank_statement')),
  add column source_bank_import_id uuid references public.bank_statement_imports(id) on delete set null;
alter table public.personal_spending_transactions add column source_bank_row_id uuid;
create unique index personal_spending_source_statement_unique
  on public.personal_spending_imports(user_id,source_bank_import_id) where source_bank_import_id is not null;

create function public.personal_spending_reuse_bank_statement(p_source uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  owner_id uuid := auth.uid();
  source public.bank_statement_imports%rowtype;
  existing_id uuid;
  new_id uuid := gen_random_uuid();
  row_count integer;
begin
  if owner_id is null then raise exception 'Please sign in again.'; end if;
  -- Same permission as the existing bank statement reader. Never trust a
  -- workspace id or a source row list supplied by the browser.
  select * into source from public.bank_statement_imports
    where id=p_source and public.is_workspace_member(workspace_id);
  if not found then raise exception 'Bank statement not found or access denied.'; end if;
  if source.status in ('uploaded','rejected') then
    raise exception 'Extract this statement in Statement Imports before reusing it.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
  select id into existing_id from public.personal_spending_imports
    where user_id=owner_id and (source_bank_import_id=p_source or file_hash=lower(source.file_sha256)) limit 1;
  if existing_id is not null then
    return jsonb_build_object('import_id',existing_id,'already_exists',true);
  end if;
  if source.file_sha256 !~* '^[a-f0-9]{64}$' then raise exception 'The source statement has no valid file hash.'; end if;
  select count(*) into row_count from public.bank_statement_rows where statement_import_id=p_source and workspace_id=source.workspace_id and amount<>0;
  if row_count not between 1 and 500 then raise exception 'Choose an extracted statement containing 1–500 non-zero transactions.'; end if;
  if exists(select 1 from public.bank_statement_rows where statement_import_id=p_source and
    (workspace_id<>source.workspace_id or booked_date is null or amount is null or abs(amount)>=100000000
     or coalesce(currency,source.currency) !~ '^[A-Z]{3}$' or coalesce(currency,source.currency)<>source.currency)) then
    raise exception 'The bank statement contains incomplete or invalid dates, amounts or currencies. Correct its extraction first.';
  end if;
  insert into public.personal_spending_imports(id,user_id,account_label,file_name,file_hash,file_path,status,currency,statement_from,statement_to,source_kind,source_bank_import_id,notes)
  select new_id,owner_id,left(coalesce(nullif(trim(b.name),''),nullif(trim(source.institution_name),''),'Bank statement'),80),
    left(source.file_name,200),lower(source.file_sha256),owner_id::text||'/'||new_id::text||'/statement','needs_review',source.currency,
    (select min(booked_date) from public.bank_statement_rows where statement_import_id=p_source and amount<>0),
    (select max(booked_date) from public.bank_statement_rows where statement_import_id=p_source and amount<>0),
    'bank_statement',p_source,
    'Reused extracted bank rows on '||to_char(now() at time zone 'UTC','YYYY-MM-DD HH24:MI')||' UTC. No PDF was copied and no AI extraction was requested. This is a separate spending snapshot; later tax-side edits do not sync automatically. Business rows start excluded. Other debits start as spending unless marked as a transfer or card settlement. Incoming amounts start as income: change genuine purchase refunds to Refund. Categories start as Other. Tax-side ignored rows are retained because ignored for booking does not necessarily mean irrelevant to spending. Check cash withdrawals, unknown classifications and possible overlaps before confirming.'
  from (select 1) dummy left join public.bank_accounts b on b.id=source.bank_account_id and b.workspace_id=source.workspace_id;

  with prepared as (
    select r.*,
      left(coalesce(nullif(trim(r.counterparty),''),nullif(trim(r.description),''),'Unspecified merchant'),300) as merchant_name,
      case when r.classification='internal_transfer' then 'transfer' when r.classification='card_settlement' then 'payment'
        when r.amount<0 then 'spend' else 'income' end as spending_kind
    from public.bank_statement_rows r where r.statement_import_id=p_source and r.workspace_id=source.workspace_id and r.amount<>0
  ), signed as (
    select p.*,
      md5(lower(trim(i.account_label))||'|'||p.booked_date::text||'|'||lower(regexp_replace(trim(p.merchant_name),'\s+',' ','g'))||'|'||trim_scale(abs(p.amount))::text||'|'||coalesce(p.currency,source.currency)||'|'||p.spending_kind) as signature
    from prepared p cross join public.personal_spending_imports i where i.id=new_id
  ), numbered as (
    select s.*,row_number() over(partition by signature order by row_order,id)::integer as occurrence_no from signed s
  )
  insert into public.personal_spending_transactions(user_id,import_id,booked_date,merchant,description,amount,currency,kind,category,included,duplicate_candidate,source_page,fingerprint,occurrence,source_bank_row_id)
  select owner_id,new_id,n.booked_date,n.merchant_name,left(coalesce(n.description,''),1000),abs(n.amount),coalesce(n.currency,source.currency),n.spending_kind,'Other',
    coalesce(n.classification,'unknown')<>'business' and not overlap.found,overlap.found,n.source_page,n.signature,n.occurrence_no,n.id
  from numbered n cross join lateral (
    select exists(select 1 from public.personal_spending_transactions t where t.user_id=owner_id and t.fingerprint=n.signature and t.occurrence=n.occurrence_no) as found
  ) overlap;
  return jsonb_build_object('import_id',new_id,'already_exists',false,'rows',row_count);
end $$;
revoke all on function public.personal_spending_reuse_bank_statement(uuid) from public,anon,authenticated;
grant execute on function public.personal_spending_reuse_bank_statement(uuid) to authenticated;
commit;
