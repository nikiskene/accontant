begin;

-- Refresh the postal address, optionally the legal name for a confirmed same-entity PDF correction.
drop function if exists public.refresh_invoice_customer_address(uuid);
create or replace function public.refresh_invoice_customer_address(p_document_id uuid,p_include_name boolean default false,p_confirm_same_entity boolean default false,p_confirm_pdf_only boolean default false)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 d public.sales_documents%rowtype;
 c public.counterparties%rowtype;
 v_address jsonb;
 v_snapshot jsonb;
 v_lines jsonb;
 v_revision integer;
 v_country text;
 v_pdf boolean;
 v_reason text;
begin
 p_include_name:=coalesce(p_include_name,false);p_confirm_same_entity:=coalesce(p_confirm_same_entity,false);p_confirm_pdf_only:=coalesce(p_confirm_pdf_only,false);
 select * into d from public.sales_documents where id=p_document_id for update;
 if not found or auth.uid() is null or not coalesce(public.can_write(d.workspace_id),false) then raise exception 'Not authorized';end if;
 if d.document_type<>'invoice' or d.status='void' then raise exception 'A non-void invoice is required';end if;
 select country into v_country from public.workspaces where id=d.workspace_id;
 v_pdf:=coalesce(d.issuer_snapshot#>>'{einvoice_settings,vat_status}'='not_registered' and d.tax_total=0,false);
 if d.status<>'draft' and (p_include_name or v_country='AE' or d.einvoice_data_snapshot is not null) and not (v_pdf and p_confirm_same_entity and p_confirm_pdf_only) then
  raise exception 'Confirm the same legal entity and PDF-only correction for a confirmed non-VAT invoice; otherwise use the credit-note correction workflow';
 end if;
 if exists(select 1 from public.einvoice_submissions where document_id=d.id and environment='production') then
  raise exception 'Submitted invoices are immutable. Use a linked credit note and replacement invoice';
 end if;
 select * into c from public.counterparties where id=d.customer_id and workspace_id=d.workspace_id for share;
 if not found then raise exception 'Customer not found in this company';end if;
 if d.status<>'draft' and nullif(d.customer_snapshot->>'vat_trn','') is not null and nullif(c.vat_trn,'') is not null and d.customer_snapshot->>'vat_trn' is distinct from c.vat_trn then raise exception 'Customer tax identity changed; review the legal entity before correcting this invoice';end if;
 if d.status<>'draft' and (d.customer_snapshot is null or jsonb_typeof(d.customer_snapshot)<>'object') then
  raise exception 'Original customer identity is missing; address-only refresh is unavailable';
 end if;
 v_address:=jsonb_build_object('street_address',c.street_address,'city',c.city,'state',c.state,'zip',c.zip,'country',c.country);
 if p_include_name then
  if nullif(trim(c.company_name),'') is null then raise exception 'Customer legal name is missing';end if;
  v_address:=v_address||jsonb_build_object('company_name',c.company_name);
 end if;
 v_reason:=case when v_pdf and d.status<>'draft' then 'Same-entity non-VAT PDF customer correction' else 'Customer postal address refreshed from customer record' end;
 v_snapshot:=coalesce(d.customer_snapshot,to_jsonb(c))||v_address;
 if d.customer_snapshot is not distinct from v_snapshot then return jsonb_build_object('changed',false);end if;
 v_revision:=d.revision_number;
 if d.status<>'draft' then
  v_revision:=v_revision+1;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.line_no),'[]'::jsonb) into v_lines from public.sales_document_lines l where l.document_id=d.id;
  insert into public.sales_document_revisions(workspace_id,document_id,revision_number,reason,document_snapshot,lines_snapshot,corrected_by)
  values(d.workspace_id,d.id,v_revision,v_reason,to_jsonb(d),v_lines,auth.uid());
 end if;
 update public.sales_documents set customer_snapshot=v_snapshot,
  revision_number=v_revision,
  correction_pending_resend=case when d.status='draft' then d.correction_pending_resend else true end,
  corrected_at=case when d.status='draft' then d.corrected_at else now() end,
  updated_at=now()
 where id=d.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
 values(d.workspace_id,'invoice',d.id,'customer_address_refreshed',auth.uid(),jsonb_build_object('fields',jsonb_build_array('street_address','city','state','zip','country')||case when p_include_name then jsonb_build_array('company_name') else '[]'::jsonb end,'revision_number',v_revision,'requires_resend',d.status<>'draft','includes_name',p_include_name,'same_entity_confirmed',p_confirm_same_entity,'pdf_only_confirmed',p_confirm_pdf_only));
 return jsonb_build_object('changed',true,'revision_number',v_revision,'requires_resend',d.status<>'draft');
end $$;
revoke all on function public.refresh_invoice_customer_address(uuid,boolean,boolean,boolean) from public,anon;
grant execute on function public.refresh_invoice_customer_address(uuid,boolean,boolean,boolean) to authenticated;

-- A revision may update only the customer's postal fields and legal name.
-- The original issued electronic preparation snapshot itself remains unchanged.
create or replace function public.is_logged_pdf_customer_correction(old_doc jsonb,new_doc jsonb)
returns boolean language sql stable security definer set search_path=public as $$
 select coalesce(
  old_doc#>>'{issuer_snapshot,einvoice_settings,vat_status}'='not_registered'
  and (old_doc->>'tax_total')::numeric=0
  and new_doc->>'status'=old_doc->>'status'
  and (new_doc->>'revision_number')::integer=(old_doc->>'revision_number')::integer+1
  and (new_doc->>'correction_pending_resend')::boolean=true
  and (new_doc-array['customer_snapshot','revision_number','correction_pending_resend','corrected_at','updated_at'])=(old_doc-array['customer_snapshot','revision_number','correction_pending_resend','corrected_at','updated_at'])
  and ((new_doc->'customer_snapshot')-array['street_address','city','state','zip','country','company_name'])=((old_doc->'customer_snapshot')-array['street_address','city','state','zip','country','company_name'])
  and exists(select 1 from public.sales_document_revisions r where r.document_id=(old_doc->>'id')::uuid and r.workspace_id=(old_doc->>'workspace_id')::uuid and r.revision_number=(new_doc->>'revision_number')::integer and r.document_snapshot=old_doc and r.reason='Same-entity non-VAT PDF customer correction' and r.corrected_by=auth.uid())
  and not exists(select 1 from public.einvoice_submissions s where s.document_id=(old_doc->>'id')::uuid and s.environment='production')
 ,false)
$$;
revoke all on function public.is_logged_pdf_customer_correction(jsonb,jsonb) from public,anon,authenticated;

-- Keep the existing issuance and frozen-data checks, adding only this audited exception.
do $$
declare definition text;
begin
 select pg_get_functiondef('public.guard_new_uae_invoice_data()'::regprocedure) into definition;
 if position('public.is_logged_pdf_customer_correction' in definition)=0 then
  if position('if old.einvoice_data_snapshot is not null and old.status<>''draft'' then' in definition)=0 then
   raise exception 'Unexpected invoice guard; review this migration before applying';
  end if;
  definition:=replace(definition,'if old.einvoice_data_snapshot is not null and old.status<>''draft'' then','if old.einvoice_data_snapshot is not null and old.status<>''draft'' and not public.is_logged_pdf_customer_correction(to_jsonb(old),to_jsonb(new)) then');
  execute definition;
 end if;
end $$;

commit;
-- Read-only installation checks.
select to_regprocedure('public.refresh_invoice_customer_address(uuid,boolean,boolean,boolean)') is not null as address_refresh_installed, position('public.is_logged_pdf_customer_correction' in pg_get_functiondef('public.guard_new_uae_invoice_data()'::regprocedure))>0 as logged_pdf_correction_installed;
