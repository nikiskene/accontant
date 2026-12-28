-- Run once in Supabase SQL Editor. Existing receipts and aliases are retained.
begin;
create table if not exists public.receipt_company_inboxes (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 mailbox_id uuid unique not null references public.receipt_mailboxes(id)
);
alter table public.receipt_company_inboxes enable row level security;
drop policy if exists company_inbox_read on public.receipt_company_inboxes;
create policy company_inbox_read on public.receipt_company_inboxes for select to authenticated using(exists(select 1 from public.workspace_members m where m.workspace_id=receipt_company_inboxes.workspace_id and m.user_id=auth.uid()));
grant select on public.receipt_company_inboxes to authenticated;
create or replace function public.ensure_company_receipt_inbox(p_workspace uuid) returns text
language plpgsql security definer set search_path=public as $$
declare v_mailbox uuid; v_address text; v_owner uuid;
begin
 select owner_user_id into v_owner from public.workspaces where id=p_workspace for update;
 if not found then raise exception 'Company not found'; end if;
 select mailbox_id into v_mailbox from public.receipt_company_inboxes where workspace_id=p_workspace;
 if v_mailbox is null then
  v_address:='receipts-'||replace(p_workspace::text,'-','')||'@inbound.samly.cc';
  insert into public.receipt_mailboxes(mailbox,provider,enabled,ai_enabled,auto_book,start_at) values(v_address,'postmark_inbound',true,true,false,now()) returning id into v_mailbox;
  insert into public.receipt_aliases(alias,mailbox_id,workspace_id) values(v_address,v_mailbox,p_workspace);
  insert into public.receipt_company_inboxes values(p_workspace,v_mailbox);
 end if;
 insert into public.receipt_mailbox_members(mailbox_id,user_id)
 select v_mailbox,user_id from public.workspace_members where workspace_id=p_workspace and role in ('owner','admin') on conflict do nothing;
 if v_owner is not null then insert into public.receipt_mailbox_members values(v_mailbox,v_owner) on conflict do nothing; end if;
 select mailbox into v_address from public.receipt_mailboxes where id=v_mailbox;
 return v_address;
end $$;
revoke all on function public.ensure_company_receipt_inbox(uuid) from public,anon,authenticated;
create or replace function public.company_receipt_address(p_workspace_id uuid,p_local_part text default null) returns text
language plpgsql security definer set search_path=public as $$
declare v_address text; v_local text:=lower(trim(p_local_part)); v_mailbox uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=auth.uid() and role in ('owner','admin')) then raise exception 'Company administrator required'; end if;
 v_address:=public.ensure_company_receipt_inbox(p_workspace_id);
 if p_local_part is null then return v_address; end if;
 if v_local !~ '^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$' or v_local in ('admin','api','billing','contact','hello','legal','mail','noreply','privacy','support','team','samly') then raise exception 'Choose 3–32 letters, numbers or hyphens; this address may be reserved'; end if;
 v_address:=v_local||'@inbound.samly.cc';
 select mailbox_id into v_mailbox from public.receipt_company_inboxes where workspace_id=p_workspace_id;
 if exists(select 1 from public.receipt_aliases where alias=v_address and (mailbox_id<>v_mailbox or workspace_id<>p_workspace_id)) then raise exception 'That receipt address is already taken'; end if;
 insert into public.receipt_aliases(alias,mailbox_id,workspace_id) values(v_address,v_mailbox,p_workspace_id) on conflict(alias) do nothing;
 update public.receipt_mailboxes set mailbox=v_address where id=v_mailbox;
 return v_address;
end $$;
revoke all on function public.company_receipt_address(uuid,text) from public,anon;
grant execute on function public.company_receipt_address(uuid,text) to authenticated;
create or replace function public.provision_company_receipt_inbox() returns trigger language plpgsql security definer set search_path=public as $$
begin perform public.ensure_company_receipt_inbox(new.id); return new; end $$;
revoke all on function public.provision_company_receipt_inbox() from public,anon,authenticated;
drop trigger if exists provision_company_receipts on public.workspaces;
create trigger provision_company_receipts after insert on public.workspaces for each row execute function public.provision_company_receipt_inbox();
do $$ declare w record; begin for w in select id from public.workspaces loop perform public.ensure_company_receipt_inbox(w.id); end loop; end $$;
create or replace function public.create_samly_account(p_company_name text,p_country text,p_language_code text default 'en')
returns table(account_id uuid, workspace_id uuid)
language plpgsql security definer set search_path=public as $$
#variable_conflict use_column
declare v_account uuid; v_workspace uuid; v_mailbox uuid; v_address text; v_country text:=upper(trim(coalesce(p_country,''))); v_language text:=lower(trim(coalesce(p_language_code,'en'))); v_currency text; v_year integer:=extract(year from current_date)::integer; v_lifetime boolean:=false;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if nullif(trim(p_company_name),'') is null or char_length(trim(p_company_name))>160 then raise exception 'Enter a company name of up to 160 characters'; end if;
 if v_country not in ('AT','AE') then raise exception 'Choose Austria or United Arab Emirates'; end if;
 if v_language not in ('en','de') then raise exception 'Unsupported language'; end if;
 if exists(select 1 from public.samly_accounts a where a.owner_user_id=auth.uid()) then raise exception 'A Samly account already exists for this user'; end if;
 v_currency:=case v_country when 'AT' then 'EUR' else 'AED' end;
 v_lifetime:=exists(select 1 from public.samly_lifetime_entitlements e where e.owner_user_id=auth.uid());
 insert into public.samly_accounts(owner_user_id,display_name,language_code,billing_email,plan_code,subscription_status)
 values(auth.uid(),trim(p_company_name),v_language,(select u.email from auth.users u where u.id=auth.uid()),case when v_lifetime then 'lifetime' else 'free_setup' end,case when v_lifetime then 'active' else 'trialing' end) returning id into v_account;
 insert into public.workspaces(legal_name,trade_name,country,base_currency,owner_user_id) values(trim(p_company_name),trim(p_company_name),v_country,v_currency,auth.uid()) returning id into v_workspace;
 insert into public.workspace_members(workspace_id,user_id,role) values(v_workspace,auth.uid(),'owner');
 insert into public.workspace_settings(workspace_id) values(v_workspace) on conflict(workspace_id) do nothing;
 insert into public.tax_years(workspace_id,label,start_date,end_date,status,is_default) values(v_workspace,v_year::text,make_date(v_year,1,1),make_date(v_year,12,31),'open',true);
 insert into public.samly_account_workspaces(account_id,workspace_id) values(v_account,v_workspace);
 -- The workspace trigger creates exactly one company-specific inbox.
 return query select v_account,v_workspace;
end $$;


-- Retire the ambiguous account-wide setter. Addresses now always require a company.
revoke execute on function public.set_samly_receipt_address(text) from authenticated;
notify pgrst,'reload schema';
commit;
select w.legal_name,m.mailbox as receipt_address from public.receipt_company_inboxes c join public.workspaces w on w.id=c.workspace_id join public.receipt_mailboxes m on m.id=c.mailbox_id order by w.legal_name;

-- Personal readable addresses; generic company provisioning above applies to every user.
begin;
do $$
declare item record; target uuid; claimed uuid;
begin
 for item in select * from (values
  ('d621017c-e9bd-4334-a07f-5e7b6d31ef6e'::uuid,'niki-eu@inbound.samly.cc'),
  ('fb3a9c15-a7b2-4c57-b7d5-24e6d104eca9'::uuid,'niki-fzco@inbound.samly.cc')
 ) as names(workspace_id,address)
 loop
  select mailbox_id into target from public.receipt_company_inboxes where workspace_id=item.workspace_id;
  if target is null then raise exception 'Company inbox missing'; end if;
  select mailbox_id into claimed from public.receipt_aliases where alias=item.address;
  if claimed is not null and claimed<>target then raise exception 'Requested receipt address is already taken'; end if;
  insert into public.receipt_aliases(alias,mailbox_id,workspace_id) values(item.address,target,item.workspace_id) on conflict(alias) do nothing;
  update public.receipt_mailboxes set mailbox=item.address where id=target;
 end loop;
end $$;
commit;
select w.legal_name,m.mailbox as receipt_address from public.receipt_company_inboxes c join public.workspaces w on w.id=c.workspace_id join public.receipt_mailboxes m on m.id=c.mailbox_id where c.workspace_id in ('d621017c-e9bd-4334-a07f-5e7b6d31ef6e','fb3a9c15-a7b2-4c57-b7d5-24e6d104eca9') order by w.legal_name;
