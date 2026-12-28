-- Run once in Supabase SQL Editor. Keeps posted receipts and ambiguous evidence untouched.
begin;
do $$
declare mapping public.receipt_aliases%rowtype; r record; aliases uuid[];
begin
 select * into strict mapping from public.receipt_aliases where alias='eu@iacy.com';
 if not exists(select 1 from public.workspaces where id=mapping.workspace_id and country='AT' and legal_name='Nikolaus SKENE') then
  raise exception 'EU alias does not target the expected EU entity';
 end if;
 if exists(select 1 from public.receipt_aliases where alias='iacyeu@iacy.com' and (workspace_id<>mapping.workspace_id or mailbox_id<>mapping.mailbox_id)) then
  raise exception 'Legacy alias already has a conflicting mapping';
 end if;
 insert into public.receipt_aliases(alias,mailbox_id,workspace_id)
 values('iacyeu@iacy.com',mapping.mailbox_id,mapping.workspace_id) on conflict(alias) do nothing;
 for r in
  select c.* from public.receipt_candidates c join public.receipt_emails e on e.id=c.email_id
  where e.mailbox_id=mapping.mailbox_id and c.workspace_id is null and c.transaction_id is null
    and c.status in('received','needs_review','failed')
    and exists(select 1 from jsonb_array_elements(coalesce(c.entity_evidence->'evidence','[]')) h,
      lateral regexp_matches(lower(h->>'value'),'[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9.-]+','g') a(address)
      where a.address[1]='iacyeu@iacy.com')
  for update of c
 loop
  select array_agg(distinct a.workspace_id) into aliases
  from jsonb_array_elements(coalesce(r.entity_evidence->'evidence','[]')) h,
    lateral regexp_matches(lower(h->>'value'),'[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9.-]+','g') matched_address(address)
    join public.receipt_aliases a on a.alias=matched_address.address[1] and a.mailbox_id=mapping.mailbox_id;
  if cardinality(aliases) is distinct from 1 or aliases[1]<>mapping.workspace_id then continue; end if;
  insert into public.receipt_revisions(receipt_id,workspace_id,revision,snapshot,reason,actor)
  values(r.id,r.workspace_id,r.revision,to_jsonb(r),'Map confirmed legacy iacyeu alias to EU entity',auth.uid());
  update public.receipt_candidates set workspace_id=mapping.workspace_id,receiving_alias='iacyeu@iacy.com',
   entity_evidence=entity_evidence||jsonb_build_object('workspace_id',mapping.workspace_id,'receiving_alias','iacyeu@iacy.com','confidence',1),
   review_reasons=array_remove(review_reasons,'Receiving alias unknown or conflicting'),
   confidence=confidence||'{"entity":1}'::jsonb,revision=revision+1,updated_at=now() where id=r.id;
  insert into public.receipt_processing_events(receipt_id,event,details)
  values(r.id,'legacy_alias_matched',jsonb_build_object('alias','iacyeu@iacy.com','workspace_id',mapping.workspace_id));
 end loop;
end $$;
commit;
select a.alias,w.legal_name from public.receipt_aliases a join public.workspaces w on w.id=a.workspace_id
where a.alias in('eu@iacy.com','iacyeu@iacy.com','fzco@iacy.com') order by a.alias;
select status,count(*) from public.receipt_candidates where receiving_alias='iacyeu@iacy.com' group by status;
