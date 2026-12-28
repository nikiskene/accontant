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
