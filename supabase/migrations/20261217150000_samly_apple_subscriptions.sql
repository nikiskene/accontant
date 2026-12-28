begin;
create table if not exists public.samly_apple_entitlements (
 account_id uuid not null references public.samly_accounts(id) on delete cascade,
 environment text not null check(environment in ('Production','Sandbox')),
 original_transaction_id text not null,
 product_id text not null check(product_id='cc.samly.app.monthly'),
 status text not null check(status in ('active','expired','revoked')),
 expires_at timestamptz not null,
 signed_at timestamptz not null,
 updated_at timestamptz not null default now(),
 primary key(environment,original_transaction_id)
);
create index if not exists samly_apple_entitlements_account_idx on public.samly_apple_entitlements(account_id);
create table if not exists public.samly_apple_review_accounts (
 account_id uuid primary key references public.samly_accounts(id) on delete cascade,
 expires_at timestamptz not null
);
alter table public.samly_apple_entitlements enable row level security;
alter table public.samly_apple_review_accounts enable row level security;
revoke all on public.samly_apple_entitlements,public.samly_apple_review_accounts from public,anon,authenticated;
grant select on public.samly_apple_entitlements to authenticated;
grant all on public.samly_apple_entitlements,public.samly_apple_review_accounts to service_role;
drop policy if exists samly_apple_owner_read on public.samly_apple_entitlements;
create policy samly_apple_owner_read on public.samly_apple_entitlements for select to authenticated using (public.is_samly_account_owner(account_id) and (select public.samly_user_not_removed()));

create or replace function public.samly_plan_access(p_account_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.samly_accounts a where a.id=p_account_id and (
  (a.plan_code='lifetime' and a.subscription_status='active') or a.complimentary_until>now()
  or (a.plan_code in('monthly','annual') and a.subscription_status in('active','trialing') and (a.subscription_current_period_end is null or a.subscription_current_period_end>now()))
  or exists(select 1 from public.samly_apple_entitlements e where e.account_id=a.id and e.status='active' and e.expires_at>now() and (
    e.environment='Production' or exists(select 1 from public.samly_apple_review_accounts r where r.account_id=a.id and r.expires_at>now())
  ))
 ));
$$;
revoke all on function public.samly_plan_access(uuid) from public,anon,authenticated;
grant execute on function public.samly_plan_access(uuid) to service_role;

create or replace function public.record_samly_apple_entitlement(p_account_id uuid,p_environment text,p_original_transaction_id text,p_product_id text,p_status text,p_expires_at timestamptz,p_signed_at timestamptz,p_allow_create boolean default false)
returns boolean language plpgsql security definer set search_path=public as $$
declare previous public.samly_apple_entitlements%rowtype;
begin
 if p_product_id<>'cc.samly.app.monthly' or p_environment not in('Production','Sandbox') or p_status not in('active','expired','revoked') or p_signed_at>now()+interval '5 minutes' then raise exception 'Invalid Apple entitlement';end if;
 -- A single original Apple subscription cannot be claimed by two Samly accounts.
 perform pg_advisory_xact_lock(hashtextextended(p_environment||':'||p_original_transaction_id,0));
 select * into previous from public.samly_apple_entitlements where environment=p_environment and original_transaction_id=p_original_transaction_id;
 if found then
  if previous.account_id<>p_account_id then raise exception 'Purchase already belongs to another Samly account';end if;
  if previous.signed_at>p_signed_at or (previous.status='revoked' and previous.signed_at=p_signed_at and p_status<>'revoked') then return false;end if;
 elsif not p_allow_create then return false;
 end if;
 insert into public.samly_apple_entitlements(account_id,environment,original_transaction_id,product_id,status,expires_at,signed_at)
 values(p_account_id,p_environment,p_original_transaction_id,p_product_id,p_status,p_expires_at,p_signed_at)
 on conflict(environment,original_transaction_id) do update set status=excluded.status,expires_at=excluded.expires_at,signed_at=excluded.signed_at,updated_at=now();
 return true;
end $$;
revoke all on function public.record_samly_apple_entitlement(uuid,text,text,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.record_samly_apple_entitlement(uuid,text,text,text,text,timestamptz,timestamptz,boolean) to service_role;

create or replace function public.samly_native_plan_status()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare a public.samly_accounts%rowtype; entitled boolean; kind text;
begin
 if auth.uid() is null or not public.samly_user_not_removed() then raise exception 'Sign in required';end if;
 select * into a from public.samly_accounts where owner_user_id=auth.uid();
 if not found then return null;end if;
 entitled:=public.samly_plan_access(a.id);
 kind:=case when a.plan_code='lifetime' and a.subscription_status='active' then 'lifetime' when a.complimentary_until>now() then 'complimentary' when entitled then 'paid' else 'free_setup' end;
 return jsonb_build_object('accountId',a.id,'unlimited',entitled,'kind',kind,'usage',jsonb_build_object(
 'customers',(select count(*) from public.counterparties c join public.samly_account_workspaces aw on aw.workspace_id=c.workspace_id where aw.account_id=a.id and c.kind in('customer','both')),
 'invoices',(select count(*) from public.sales_documents d join public.samly_account_workspaces aw on aw.workspace_id=d.workspace_id where aw.account_id=a.id and d.document_type='invoice' and d.status<>'draft'),
 'receipts',(select count(*) from public.receipt_candidates r join public.samly_account_workspaces aw on aw.workspace_id=r.workspace_id where aw.account_id=a.id)));
end $$;
revoke all on function public.samly_native_plan_status() from public,anon;
grant execute on function public.samly_native_plan_status() to authenticated,service_role;

create or replace function public.samly_assert_free_setup_capacity(p_workspace_id uuid,p_resource text)
returns void language plpgsql security definer set search_path=public as $$
declare v_account_id uuid; used integer;
begin
 select a.id into v_account_id from public.samly_accounts a join public.samly_account_workspaces aw on aw.account_id=a.id where aw.workspace_id=p_workspace_id for update of a;
 if v_account_id is null or public.samly_plan_access(v_account_id) then return;end if;
 if p_resource='customer' then select count(*) into used from public.counterparties c join public.samly_account_workspaces aw on aw.workspace_id=c.workspace_id where aw.account_id=v_account_id and c.kind in('customer','both');
 elsif p_resource='invoice' then select count(*) into used from public.sales_documents d join public.samly_account_workspaces aw on aw.workspace_id=d.workspace_id where aw.account_id=v_account_id and d.document_type='invoice' and d.status<>'draft';
 elsif p_resource='receipt' then select count(*) into used from public.receipt_candidates r join public.samly_account_workspaces aw on aw.workspace_id=r.workspace_id where aw.account_id=v_account_id;
 else raise exception 'Unknown Samly usage resource';end if;
 if used>=10 then raise exception 'Samly Free includes 10 %s. Open Your plan to upgrade, or keep reading and exporting your existing records.',p_resource;end if;
end $$;
-- Existing invoice issuance/customer/receipt triggers continue calling this guard.
commit;

begin;
create or replace function public.samly_free_setup_usage()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare a public.samly_accounts%rowtype; status jsonb;
begin
 select * into a from public.samly_accounts where owner_user_id=auth.uid();
 if not found then return null;end if;
 status:=public.samly_native_plan_status();
 return jsonb_build_object('complimentary_until',a.complimentary_until,
 'plan_code',case when (status->>'unlimited')::boolean then case when a.plan_code='lifetime' then 'lifetime' else 'monthly' end else 'free_setup' end,
 'subscription_status',case when (status->>'unlimited')::boolean then 'active' else 'trialing' end,
 'limits',jsonb_build_object('customers',10,'invoices',10,'receipts',10),'usage',status->'usage');
end $$;
commit;
