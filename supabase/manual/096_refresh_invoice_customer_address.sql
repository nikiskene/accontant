begin;

-- Refresh postal address only. Customer identity and all invoice content stay intact.
create or replace function public.refresh_invoice_customer_address(p_document_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 d public.sales_documents%rowtype;
 c public.counterparties%rowtype;
 v_address jsonb;
 v_snapshot jsonb;
 v_lines jsonb;
 v_revision integer;
 v_country text;
begin
 select * into d from public.sales_documents where id=p_document_id for update;
 if not found or auth.uid() is null or not coalesce(public.can_write(d.workspace_id),false) then raise exception 'Not authorized';end if;
 if d.document_type<>'invoice' or d.status='void' then raise exception 'A non-void invoice is required';end if;
 select country into v_country from public.workspaces where id=d.workspace_id;
 if d.status<>'draft' and (v_country='AE' or d.einvoice_data_snapshot is not null) then
  raise exception 'Issued UAE invoice details are frozen. Use a linked credit note and a replacement invoice to correct the address';
 end if;
 if exists(select 1 from public.einvoice_submissions where document_id=d.id and environment='production') then
  raise exception 'Submitted invoices are immutable. Use a linked credit note and replacement invoice';
 end if;
 select * into c from public.counterparties where id=d.customer_id and workspace_id=d.workspace_id for share;
 if not found then raise exception 'Customer not found in this company';end if;
 if d.status<>'draft' and (d.customer_snapshot is null or jsonb_typeof(d.customer_snapshot)<>'object') then
  raise exception 'Original customer identity is missing; address-only refresh is unavailable';
 end if;
 v_address:=jsonb_build_object('street_address',c.street_address,'city',c.city,'state',c.state,'zip',c.zip,'country',c.country);
 v_snapshot:=coalesce(d.customer_snapshot,to_jsonb(c))||v_address;
 if d.customer_snapshot is not distinct from v_snapshot then return jsonb_build_object('changed',false);end if;
 v_revision:=d.revision_number;
 if d.status<>'draft' then
  v_revision:=v_revision+1;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.line_no),'[]'::jsonb) into v_lines from public.sales_document_lines l where l.document_id=d.id;
  insert into public.sales_document_revisions(workspace_id,document_id,revision_number,reason,document_snapshot,lines_snapshot,corrected_by)
  values(d.workspace_id,d.id,v_revision,'Customer postal address refreshed from customer record',to_jsonb(d),v_lines,auth.uid());
 end if;
 update public.sales_documents set customer_snapshot=v_snapshot,
  revision_number=v_revision,
  correction_pending_resend=case when d.status='draft' then d.correction_pending_resend else true end,
  corrected_at=case when d.status='draft' then d.corrected_at else now() end,
  updated_at=now()
 where id=d.id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)
 values(d.workspace_id,'invoice',d.id,'customer_address_refreshed',auth.uid(),jsonb_build_object('fields',jsonb_build_array('street_address','city','state','zip','country'),'revision_number',v_revision,'requires_resend',d.status<>'draft'));
 return jsonb_build_object('changed',true,'revision_number',v_revision,'requires_resend',d.status<>'draft');
end $$;
revoke all on function public.refresh_invoice_customer_address(uuid) from public,anon;
grant execute on function public.refresh_invoice_customer_address(uuid) to authenticated;
commit;

-- Read-only installation check.
select to_regprocedure('public.refresh_invoice_customer_address(uuid)') is not null as address_refresh_installed;
