-- Run after 111 (already confirmed). Root receipt addresses, then account/company access.
-- Run after 111. Postmark inbound domain must already be samly.cc.
-- Retains old database aliases. Continued subdomain DELIVERY requires a separate
-- Postmark stream/server for inbound.samly.cc; its MX alone is insufficient.
begin;
do $$ begin
 if exists(select 1 from public.receipt_aliases old join public.receipt_mailboxes m on m.id=old.mailbox_id join public.receipt_aliases claimed on claimed.alias=replace(old.alias,'@inbound.samly.cc','@samly.cc') where m.provider='postmark_inbound' and old.alias like '%@inbound.samly.cc' and (claimed.mailbox_id<>old.mailbox_id or claimed.workspace_id<>old.workspace_id)) then raise exception 'A root-domain address is already assigned to a different company'; end if;
end $$;
insert into public.receipt_aliases(alias,mailbox_id,workspace_id)
select replace(a.alias,'@inbound.samly.cc','@samly.cc'),a.mailbox_id,a.workspace_id from public.receipt_aliases a join public.receipt_mailboxes m on m.id=a.mailbox_id where m.provider='postmark_inbound' and a.alias like '%@inbound.samly.cc' on conflict(alias) do nothing;
update public.receipt_mailboxes set mailbox=replace(mailbox,'@inbound.samly.cc','@samly.cc') where provider='postmark_inbound' and mailbox like '%@inbound.samly.cc';
create or replace function public.ensure_company_receipt_inbox(p_workspace uuid) returns text
language plpgsql security definer set search_path=public as $$
declare v_mailbox uuid; v_address text; v_owner uuid;
begin
 select owner_user_id into v_owner from public.workspaces where id=p_workspace for update;
 if not found then raise exception 'Company not found'; end if;
 select mailbox_id into v_mailbox from public.receipt_company_inboxes where workspace_id=p_workspace;
 if v_mailbox is null then
  v_address:='receipts-'||replace(p_workspace::text,'-','')||'@samly.cc';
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
 v_address:=v_local||'@samly.cc';
 select mailbox_id into v_mailbox from public.receipt_company_inboxes where workspace_id=p_workspace_id;
 if exists(select 1 from public.receipt_aliases where alias=v_address and (mailbox_id<>v_mailbox or workspace_id<>p_workspace_id)) then raise exception 'That receipt address is already taken'; end if;
 insert into public.receipt_aliases(alias,mailbox_id,workspace_id) values(v_address,v_mailbox,p_workspace_id) on conflict(alias) do nothing;
 update public.receipt_mailboxes set mailbox=v_address where id=v_mailbox;
 return v_address;
end $$;
revoke all on function public.company_receipt_address(uuid,text) from public,anon;
grant execute on function public.company_receipt_address(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
select w.legal_name,m.mailbox as receipt_address from public.receipt_company_inboxes c join public.workspaces w on w.id=c.workspace_id join public.receipt_mailboxes m on m.id=c.mailbox_id order by w.legal_name;

-- Owner-run. Adds company creation without granting platform administration.
begin;
create or replace function public.add_samly_company(p_legal_name text,p_template_workspace_id uuid,p_tax_year integer)
returns uuid language plpgsql security definer set search_path=public as $$
declare source public.workspaces%rowtype; target uuid; account uuid; account_map jsonb; vat_map jsonb; lifetime boolean;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if nullif(trim(p_legal_name),'') is null or char_length(trim(p_legal_name))>160 then raise exception 'Enter a company name of up to 160 characters'; end if;
 if p_tax_year is null or p_tax_year<2000 or p_tax_year>2100 then raise exception 'Choose a tax year from 2000 to 2100'; end if;
 select * into source from public.workspaces where id=p_template_workspace_id and owner_user_id=auth.uid();
 if not found or not exists(select 1 from public.workspace_members where workspace_id=p_template_workspace_id and user_id=auth.uid() and role='owner') then raise exception 'Choose a company you own as the accounting template'; end if;
 if source.country not in ('AT','AE') then raise exception 'Austria and UAE are supported'; end if;
 if not exists(select 1 from public.accounts where workspace_id=source.id and is_active) or not exists(select 1 from public.vat_codes where workspace_id=source.id) then raise exception 'Set up the template company chart of accounts and VAT codes first'; end if;
 perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
 select id into account from public.samly_accounts where owner_user_id=auth.uid();
 if account is null then
  lifetime:=exists(select 1 from public.samly_lifetime_entitlements where owner_user_id=auth.uid());
  insert into public.samly_accounts(owner_user_id,display_name,billing_email,plan_code,subscription_status)
  values(auth.uid(),trim(p_legal_name),(select email from auth.users where id=auth.uid()),case when lifetime then 'lifetime' else 'free_setup' end,case when lifetime then 'active' else 'trialing' end) returning id into account;
 end if;
 insert into public.workspaces(legal_name,trade_name,country,base_currency,owner_user_id) values(trim(p_legal_name),trim(p_legal_name),source.country,source.base_currency,auth.uid()) returning id into target;
 insert into public.workspace_members(workspace_id,user_id,role) values(target,auth.uid(),'owner');
 select jsonb_object_agg(id::text,gen_random_uuid()::text) into account_map from public.accounts where workspace_id=source.id;
 insert into public.accounts(id,workspace_id,code,name,type,is_active) select (account_map->>id::text)::uuid,target,code,name,type,is_active from public.accounts where workspace_id=source.id;
 update public.accounts a set parent_id=(account_map->>s.parent_id::text)::uuid from public.accounts s where s.workspace_id=source.id and a.id=(account_map->>s.id::text)::uuid and s.parent_id is not null;
 select jsonb_object_agg(id::text,gen_random_uuid()::text) into vat_map from public.vat_codes where workspace_id=source.id;
 insert into public.vat_codes(id,workspace_id,code,name,vat_rate,category,applies_to,is_default) select (vat_map->>id::text)::uuid,target,code,name,vat_rate,category,applies_to,is_default from public.vat_codes where workspace_id=source.id;
 insert into public.workspace_settings(workspace_id,company_name,base_currency,default_bank_account_id,default_expense_account_id,default_revenue_account_id,default_ar_account_id,default_ap_account_id,default_trip_clearing_account_id,default_vat_code_id)
 select target,trim(p_legal_name),source.base_currency,(account_map->>s.default_bank_account_id::text)::uuid,(account_map->>s.default_expense_account_id::text)::uuid,(account_map->>s.default_revenue_account_id::text)::uuid,(account_map->>s.default_ar_account_id::text)::uuid,(account_map->>s.default_ap_account_id::text)::uuid,(account_map->>s.default_trip_clearing_account_id::text)::uuid,(vat_map->>s.default_vat_code_id::text)::uuid from public.workspace_settings s where s.workspace_id=source.id;
 insert into public.workspace_settings(workspace_id) values(target) on conflict(workspace_id) do nothing;
 insert into public.tax_years(workspace_id,label,start_date,end_date,status,is_default) values(target,p_tax_year::text,make_date(p_tax_year,1,1),make_date(p_tax_year,12,31),'open',true);
 insert into public.samly_account_workspaces(account_id,workspace_id) values(account,target);
 perform public.ensure_company_receipt_inbox(target);
 return target;
end $$;
revoke all on function public.add_samly_company(text,uuid,integer) from public,anon;
grant execute on function public.add_samly_company(text,uuid,integer) to authenticated;
-- Invitations grant access to one company only and require the invited confirmed email.
create table if not exists public.samly_company_invitations(
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id) on delete cascade,
 email text not null,role text not null check(role in ('viewer','accountant')),token uuid not null unique default gen_random_uuid(),
 created_by uuid not null references auth.users(id),expires_at timestamptz not null default now()+interval '7 days',
 accepted_at timestamptz,revoked_at timestamptz,created_at timestamptz not null default now()
);
alter table public.samly_company_invitations enable row level security;
revoke all on public.samly_company_invitations from anon,authenticated;
grant select on public.samly_company_invitations to authenticated;
grant all on public.samly_company_invitations to service_role;
drop policy if exists company_invitation_owner_read on public.samly_company_invitations;
create policy company_invitation_owner_read on public.samly_company_invitations for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_user_id=auth.uid()));
create or replace function public.invite_samly_company_user(p_workspace_id uuid,p_email text,p_role text) returns uuid
language plpgsql security definer set search_path=public as $$
declare result uuid; address text:=lower(trim(p_email));
begin
 if auth.uid() is null or not exists(select 1 from public.workspaces where id=p_workspace_id and owner_user_id=auth.uid()) then raise exception 'Company owner required'; end if;
 if p_role is null or p_role not in ('viewer','accountant') then raise exception 'Choose Viewer or Accountant'; end if;
 if address is null or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Enter a valid email address'; end if;
 update public.samly_company_invitations set revoked_at=now() where workspace_id=p_workspace_id and email=address and accepted_at is null and revoked_at is null;
 insert into public.samly_company_invitations(workspace_id,email,role,created_by) values(p_workspace_id,address,p_role,auth.uid()) returning token into result;
 return result;
end $$;
create or replace function public.accept_samly_company_invitation(p_token uuid) returns uuid
language plpgsql security definer set search_path=public as $$
declare invitation public.samly_company_invitations%rowtype; mailbox uuid; current_role text;
begin
 if auth.uid() is null then raise exception 'Sign in with the invited email first'; end if;
 select * into invitation from public.samly_company_invitations where token=p_token and revoked_at is null and accepted_at is null and expires_at>now() for update;
 if not found then raise exception 'Invitation is expired, revoked or already accepted'; end if;
 if not exists(select 1 from auth.users where id=auth.uid() and lower(email)=invitation.email and email_confirmed_at is not null) then raise exception 'Sign in with the confirmed email this invitation was sent to'; end if;
 insert into public.workspace_members(workspace_id,user_id,role) values(invitation.workspace_id,auth.uid(),invitation.role) on conflict(workspace_id,user_id) do nothing;
 select role into current_role from public.workspace_members where workspace_id=invitation.workspace_id and user_id=auth.uid();
 if current_role in ('owner','admin','accountant','writer') then
  select mailbox_id into mailbox from public.receipt_company_inboxes where workspace_id=invitation.workspace_id;
  if mailbox is not null then insert into public.receipt_mailbox_members(mailbox_id,user_id) values(mailbox,auth.uid()) on conflict do nothing; end if;
 end if;
 update public.samly_company_invitations set accepted_at=now() where id=invitation.id;
 return invitation.workspace_id;
end $$;
create or replace function public.samly_company_members(p_workspace_id uuid) returns table(user_id uuid,email text,role text)
language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.workspaces where id=p_workspace_id and owner_user_id=auth.uid()) then raise exception 'Company owner required'; end if;
 return query select m.user_id,u.email::text,m.role::text from public.workspace_members m join auth.users u on u.id=m.user_id where m.workspace_id=p_workspace_id;
end $$;
create or replace function public.change_samly_company_access(p_workspace_id uuid,p_user_id uuid,p_role text) returns void
language plpgsql security definer set search_path=public as $$
declare mailbox uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.workspaces where id=p_workspace_id and owner_user_id=auth.uid()) then raise exception 'Company owner required'; end if;
 if p_user_id=auth.uid() or exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_user_id and role='owner') then raise exception 'The owner role cannot be changed here'; end if;
 if p_role is not null and p_role not in ('viewer','accountant') then raise exception 'Choose Viewer or Accountant'; end if;
 select mailbox_id into mailbox from public.receipt_company_inboxes where workspace_id=p_workspace_id;
 delete from public.receipt_mailbox_members where mailbox_id=mailbox and user_id=p_user_id;
 if p_role is null then delete from public.workspace_members where workspace_id=p_workspace_id and user_id=p_user_id;
 else
  update public.workspace_members set role=p_role where workspace_id=p_workspace_id and user_id=p_user_id;
  if p_role='accountant' and mailbox is not null and exists(select 1 from public.workspace_members where workspace_id=p_workspace_id and user_id=p_user_id) then insert into public.receipt_mailbox_members(mailbox_id,user_id) values(mailbox,p_user_id) on conflict do nothing; end if;
 end if;
end $$;
create or replace function public.revoke_samly_company_invitation(p_id uuid) returns void
language plpgsql security definer set search_path=public as $$
begin
 update public.samly_company_invitations i set revoked_at=now() where i.id=p_id and exists(select 1 from public.workspaces w where w.id=i.workspace_id and w.owner_user_id=auth.uid());
 if not found then raise exception 'Invitation not found or company owner required'; end if;
end $$;
revoke all on function public.invite_samly_company_user(uuid,text,text),public.accept_samly_company_invitation(uuid),public.samly_company_members(uuid),public.change_samly_company_access(uuid,uuid,text),public.revoke_samly_company_invitation(uuid) from public,anon;
grant execute on function public.invite_samly_company_user(uuid,text,text),public.accept_samly_company_invitation(uuid),public.samly_company_members(uuid),public.change_samly_company_access(uuid,uuid,text),public.revoke_samly_company_invitation(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
select jsonb_build_object('company_creation',to_regprocedure('public.add_samly_company(text,uuid,integer)')is not null,'company_receipt_addresses',to_regprocedure('public.ensure_company_receipt_inbox(uuid)')is not null) as verification;

select w.legal_name,m.mailbox as receipt_address from public.receipt_company_inboxes c join public.workspaces w on w.id=c.workspace_id join public.receipt_mailboxes m on m.id=c.mailbox_id order by w.legal_name;
