-- USER-RUN: account-deletion initiation. This script does not delete any account.
begin;
create table if not exists public.samly_deletion_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null unique references auth.users(id),
 requested_at timestamptz not null default now(),
 due_at timestamptz not null default (now()+interval '30 days'),
 status text not null default 'requested' check(status in('requested','retention_review','completed')),
 completed_at timestamptz,
 retention_note text
);
alter table public.samly_deletion_requests enable row level security;
revoke all on public.samly_deletion_requests from public,anon,authenticated;
grant select on public.samly_deletion_requests to authenticated;
grant all on public.samly_deletion_requests to service_role;
drop policy if exists samly_deletion_owner_read on public.samly_deletion_requests;
create policy samly_deletion_owner_read on public.samly_deletion_requests for select to authenticated using(user_id=auth.uid());
create or replace function public.request_samly_account_deletion()
returns jsonb language plpgsql security definer set search_path=public as $$
declare request public.samly_deletion_requests%rowtype;
begin
 if auth.uid() is null or not public.samly_user_not_removed() then raise exception 'Sign in required';end if;
 if exists(select 1 from public.samly_admin_users where user_id=auth.uid()) then raise exception 'Operator accounts need an administrator-assisted deletion to preserve company access';end if;
 insert into public.samly_deletion_requests(user_id) values(auth.uid()) on conflict(user_id) do nothing;
 select * into request from public.samly_deletion_requests where user_id=auth.uid();
 return jsonb_build_object('id',request.id,'status',request.status,'dueAt',request.due_at,'requestedAt',request.requested_at);
end $$;
revoke all on function public.request_samly_account_deletion() from public,anon;
grant execute on function public.request_samly_account_deletion() to authenticated;
commit;
