-- Review-only prefill from confirmed bank bookings; no automatic posting.
begin;
create or replace function public.bank_booking_signature(p_description text,p_counterparty text,p_amount numeric) returns text
language sql immutable set search_path=public as $$
 select case when p_amount<0 and lower(coalesce(p_description,'')) ~ '(stornospesen|entgelt für info nicht.durchführung)'
  then 'stornospesen'
  else lower(regexp_replace(trim(coalesce(p_description,'')||'|'||coalesce(p_counterparty,'')),'\s+',' ','g'))||'|'||round(p_amount,2)::text end;
$$;
revoke all on function public.bank_booking_signature(text,text,numeric) from public,anon,authenticated;

create or replace function public.bank_booking_defaults(p_bank_id uuid,p_account_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare b public.bank_transactions%rowtype;signature text;choices integer;examples integer;latest jsonb;counter_name text;source_id uuid;
begin
 select * into b from public.bank_transactions where id=p_bank_id;
 if not found or not coalesce(public.can_write(b.workspace_id),false) then raise exception 'Bank line not found or unauthorized';end if;
 if not exists(select 1 from public.accounts where id=p_account_id and workspace_id=b.workspace_id and is_active and type in('asset','liability')) then raise exception 'Choose the active bank ledger account in this company';end if;
 if b.status<>'unreconciled' then return null;end if;
 signature:=public.bank_booking_signature(b.description,b.counterparty,b.amount);
 with history as (
  select r.booking_details->'request' request,r.created_at,r.id,r.transaction_id
  from public.bank_reconciliations r join public.bank_transactions previous on previous.id=r.bank_transaction_id
  join public.transactions t on t.id=r.transaction_id and t.workspace_id=r.workspace_id
  where r.workspace_id=b.workspace_id and r.target_type='transaction' and t.status='posted'
   and previous.workspace_id=b.workspace_id and previous.bank_account_id=b.bank_account_id
   and previous.currency=b.currency and sign(previous.amount)=sign(b.amount) and previous.id<>b.id
   and previous.status in('matched','private')
   and r.booking_details->'request'->>'bank_account_id'=p_account_id::text
   and r.booking_details->'request'->>'kind' in('private','refund','bank_fee')
   and public.bank_booking_signature(previous.description,previous.counterparty,previous.amount)=signature
   and (signature<>'stornospesen' or r.booking_details->'request'->>'kind'='bank_fee')
   and not exists(select 1 from public.transactions rev where rev.reversal_of=t.id and rev.status='posted')
 ) select count(*),count(distinct jsonb_build_object('kind',request->>'kind','category',request->>'category','counter_account_id',request->>'counter_account_id')),
  (array_agg(request order by created_at desc,id desc))[1],(array_agg(transaction_id order by created_at desc,id desc))[1]
 into examples,choices,latest,source_id from history;
 if examples=0 then return null;end if;
 if choices<>1 then return jsonb_build_object('conflicting',true,'examples',examples);end if;
 select code||' · '||name into counter_name from public.accounts where workspace_id=b.workspace_id and is_active and id::text=latest->>'counter_account_id' and id<>p_account_id;
 if counter_name is null then return jsonb_build_object('unavailable_account',true,'examples',examples);end if;
 return jsonb_build_object('examples',examples,'counter_account_name',counter_name,'source_transaction_id',source_id,'signature',signature,
  'booking',jsonb_build_object('kind',latest->>'kind','category',latest->>'category','counter_account_id',latest->>'counter_account_id',
   'note',case when signature='stornospesen' then 'STORNOSPESEN' else coalesce(b.description,b.reference,'') end));
end $$;
revoke all on function public.bank_booking_defaults(uuid,uuid) from public,anon;
grant execute on function public.bank_booking_defaults(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
select to_regprocedure('public.bank_booking_defaults(uuid,uuid)') is not null as bank_booking_defaults_ready;
