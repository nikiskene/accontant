-- Austrian asset register, annual AfA and controlled posting. Owner-run installation.
begin;
alter table public.fixed_assets
 add column if not exists supplier_address text,
 add column if not exists expense_account_id uuid references public.accounts(id),
 add column if not exists private_account_id uuid references public.accounts(id),
 add column if not exists disposal_account_id uuid references public.accounts(id),
 add column if not exists source_transaction_line_id uuid references public.transaction_lines(id),
 add column if not exists opening_year integer,
 add column if not exists opening_value numeric(15,2),
 add column if not exists remaining_life_years numeric(8,2),
 add column if not exists private_percent numeric(5,2) not null default 0,
 add column if not exists asset_class text not null default 'equipment',
 add column if not exists register_notes text,
 add column if not exists register_confirmed boolean not null default false,
 add column if not exists asset_revision integer not null default 0;
create unique index if not exists fixed_assets_source_line_unique on public.fixed_assets(source_transaction_line_id) where source_transaction_line_id is not null;
alter table public.fixed_asset_depreciation_schedule
 add column if not exists private_amount numeric(15,2) not null default 0,
 add column if not exists deductible_amount numeric(15,2) not null default 0,
 add column if not exists disposal_book_value numeric(15,2) not null default 0,
 add column if not exists applied_method text,
 add column if not exists schedule_revision integer not null default 0;
-- Mutations go through audited RPCs. Existing rows are retained, never silently rebuilt.
drop policy if exists fixed_assets_write on public.fixed_assets;
drop policy if exists fixed_asset_depreciation_schedule_write on public.fixed_asset_depreciation_schedule;

create or replace function public.save_austrian_asset(p_workspace_id uuid,p_data jsonb,p_id uuid default null,p_revision integer default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare old_asset public.fixed_assets%rowtype;asset_id_value uuid;capital uuid;expense_id uuid;private_id uuid;disposal_id uuid;source_line uuid;
 cost numeric;opening numeric;life numeric;remaining numeric;private_pct numeric;rate numeric;method_value text;class_value text;
 acquired date;in_service date;disposed date;first_year integer;year_value integer;open_value numeric;dep numeric;private_value numeric;writeoff numeric;
 annual_linear numeric;period_life numeric;elapsed numeric:=0;half boolean;switch_linear boolean:=false;gwg boolean;booked_source numeric;previous jsonb;
begin
 if not coalesce(public.can_write(p_workspace_id),false) or not exists(select 1 from public.workspaces where id=p_workspace_id and country='AT' and base_currency='EUR') then raise exception 'Authorized Austrian EUR company required';end if;
 if p_id is not null then
  select * into old_asset from public.fixed_assets where id=p_id and workspace_id=p_workspace_id for update;
  if not found or p_revision is distinct from old_asset.asset_revision then raise exception 'Asset changed; reopen it before saving';end if;
  if exists(select 1 from public.fixed_asset_depreciation_schedule ds where ds.asset_id=p_id and ds.status='posted') then raise exception 'Posted assets are locked. Use an explicit accounting correction; do not overwrite their history';end if;
  previous:=to_jsonb(old_asset);
 end if;
 capital:=nullif(p_data->>'account_id','')::uuid;expense_id:=nullif(p_data->>'expense_account_id','')::uuid;
 private_id:=nullif(p_data->>'private_account_id','')::uuid;disposal_id:=nullif(p_data->>'disposal_account_id','')::uuid;source_line:=nullif(p_data->>'source_transaction_line_id','')::uuid;
 cost:=(p_data->>'acquisition_cost')::numeric;opening:=(p_data->>'opening_value')::numeric;
 life:=(p_data->>'useful_life_years')::numeric;remaining:=coalesce(nullif(p_data->>'remaining_life_years','')::numeric,life);
 private_pct:=coalesce(nullif(p_data->>'private_percent','')::numeric,0);rate:=nullif(p_data->>'depreciation_rate','')::numeric;
 method_value:=p_data->>'depreciation_method';class_value:=coalesce(p_data->>'asset_class','equipment');gwg:=method_value='gwg_immediate';
 acquired:=(p_data->>'acquisition_date')::date;in_service:=(p_data->>'placed_in_service_date')::date;disposed:=nullif(p_data->>'disposed_on','')::date;first_year:=(p_data->>'opening_year')::integer;
 if nullif(trim(p_data->>'description'),'') is null or nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'supplier_address'),'') is null then raise exception 'Asset description, supplier and supplier address are required';end if;
 if not coalesce((p_data->>'register_confirmed')::boolean,false) then raise exception 'Confirm the acquisition/opening balance and tax basis before saving';end if;
 if acquired is null or in_service is null or in_service<acquired or first_year is null or first_year<2026 or first_year>2100 or extract(year from in_service)>first_year then raise exception 'Check acquisition date, in-service date and opening year (2026 or later)';end if;
 if cost is null or cost<=0 or cost='NaN'::numeric or cost<>round(cost,2) or opening is null or opening<0 or opening>cost or opening<>round(opening,2) then raise exception 'Enter positive original tax cost and an opening book value between zero and that cost, to the cent';end if;
 if extract(year from in_service)=first_year and (opening<>cost or remaining<>life) then raise exception 'A new asset must start with its full tax cost; use a documented carryover for an older asset';end if;
 if life is null or life<=0 or life>100 or remaining is null or remaining<=0 or remaining>life or private_pct<0 or private_pct>100 or private_pct='NaN'::numeric then raise exception 'Check useful life, remaining life and private share';end if;
 if method_value is null or method_value not in('linear','degressive','gwg_immediate') then raise exception 'Choose a supported depreciation method';end if;
 if gwg and (cost>1000 or not coalesce((p_data->>'gwg_eligible_confirmed')::boolean,false)) then raise exception 'GWG requires cost at most EUR 1,000, a current-year acquisition and confirmed eligibility/payment-year treatment';end if;
 if method_value='degressive' and (rate is null or rate<=0 or rate>.30 or rate='NaN'::numeric or acquired<'2020-07-01' or class_value not in('equipment','digital') or not coalesce((p_data->>'degressive_eligible_confirmed')::boolean,false)) then raise exception 'Degressive AfA needs an eligible new asset, acquisition from July 2020, an explicit eligibility confirmation and a rate up to 30%%';end if;
 if class_value not in('equipment','digital','car','building','land','other_special') then raise exception 'Unsupported asset class';end if;
 if class_value='car' and (method_value<>'linear' or life<8 or not coalesce((p_data->>'car_rules_confirmed')::boolean,false)) then raise exception 'Cars require linear AfA, a useful life of at least eight years and confirmation of the correct tax basis/VAT treatment';end if;
 if class_value in('building','land','other_special') then raise exception 'This asset class needs special tax treatment; ordinary AfA cannot be applied automatically';end if;
 if disposed is not null and (disposed<in_service or extract(year from disposed)<first_year or not coalesce((p_data->>'disposal_proceeds_confirmed')::boolean,false)) then raise exception 'Check disposal date and confirm that any sale proceeds are recorded separately';end if;
 if not exists(select 1 from public.accounts where id=capital and workspace_id=p_workspace_id and is_active and type='asset' and code like '0%') then raise exception 'Select an active asset account in this company';end if;
 if not exists(select 1 from public.accounts where id=expense_id and workspace_id=p_workspace_id and is_active and type='expense') then raise exception 'Select an active AfA expense account in this company';end if;
 if private_pct>0 and not exists(select 1 from public.accounts where id=private_id and workspace_id=p_workspace_id and is_active and type in('equity','asset','liability')) then raise exception 'Select a private-share clearing account in this company';end if;
 if disposed is not null and not exists(select 1 from public.accounts where id=disposal_id and workspace_id=p_workspace_id and is_active and type='expense') then raise exception 'Select an expense account for the disposed asset book value';end if;
 if source_line is not null then
  select tl.amount into booked_source from public.transaction_lines tl join public.transactions tr on tr.id=tl.transaction_id and tr.workspace_id=tl.workspace_id
   where tl.id=source_line and tl.workspace_id=p_workspace_id and tl.account_id=capital and tr.status='posted';
  if booked_source is null or booked_source<=0 or booked_source<>cost then raise exception 'Linked acquisition must be posted to this asset account, match the entered tax basis';end if;
  if private_pct>0 and exists(select 1 from public.receipt_candidates rc join public.transaction_lines sl on sl.transaction_id=rc.transaction_id where sl.id=source_line and rc.workspace_id=p_workspace_id and (coalesce((rc.booking->>'receipt_private_percent')::numeric,0)>0 or exists(select 1 from jsonb_array_elements(coalesce(rc.booking->'lines','[]')) as allocation(value) where allocation.value->>'account_id'=capital::text and coalesce((allocation.value->>'private_percent')::numeric,0)>0))) then raise exception 'The acquisition already excludes a private share. Do not deduct it again in AfA';end if;
 end if;
 asset_id_value:=coalesce(p_id,gen_random_uuid());
 insert into public.fixed_assets(id,workspace_id,account_id,description,supplier,supplier_address,acquisition_date,placed_in_service_date,acquisition_cost,original_cost,book_value,useful_life_years,depreciation_method,depreciation_rate,gwg_elected,status,expense_account_id,private_account_id,disposal_account_id,source_transaction_line_id,opening_year,opening_value,remaining_life_years,private_percent,asset_class,register_notes,register_confirmed,asset_revision,disposed_on,source_system,source_asset_number)
 values(asset_id_value,p_workspace_id,capital,trim(p_data->>'description'),trim(p_data->>'supplier'),trim(p_data->>'supplier_address'),acquired,in_service,cost,cost,opening,life,method_value,rate,gwg,case when opening=0 then 'fully_depreciated' else 'active' end,expense_id,private_id,disposal_id,source_line,first_year,opening,remaining,private_pct,class_value,p_data->>'register_notes',true,coalesce(old_asset.asset_revision,0)+1,disposed,coalesce(nullif(p_data->>'source_system',''),'manual_entry'),nullif(p_data->>'source_asset_number',''))
 on conflict(id) do update set account_id=excluded.account_id,description=excluded.description,supplier=excluded.supplier,supplier_address=excluded.supplier_address,acquisition_date=excluded.acquisition_date,placed_in_service_date=excluded.placed_in_service_date,acquisition_cost=excluded.acquisition_cost,original_cost=excluded.original_cost,book_value=excluded.book_value,useful_life_years=excluded.useful_life_years,depreciation_method=excluded.depreciation_method,depreciation_rate=excluded.depreciation_rate,gwg_elected=excluded.gwg_elected,status=excluded.status,expense_account_id=excluded.expense_account_id,private_account_id=excluded.private_account_id,disposal_account_id=excluded.disposal_account_id,source_transaction_line_id=excluded.source_transaction_line_id,opening_year=excluded.opening_year,opening_value=excluded.opening_value,remaining_life_years=excluded.remaining_life_years,private_percent=excluded.private_percent,asset_class=excluded.asset_class,register_notes=excluded.register_notes,register_confirmed=excluded.register_confirmed,asset_revision=excluded.asset_revision,disposed_on=excluded.disposed_on,source_system=excluded.source_system,source_asset_number=excluded.source_asset_number;
 delete from public.fixed_asset_depreciation_schedule where asset_id=asset_id_value;
 open_value:=opening;annual_linear:=round(case when extract(year from in_service)<first_year then opening/remaining else cost/life end,2);
 for year_value in first_year..least(first_year+101,2199) loop
  exit when open_value<=0 or (disposed is not null and year_value>extract(year from disposed));
  half:=least(coalesce(disposed,make_date(year_value,12,31)),make_date(year_value,12,31))<=greatest(in_service,make_date(year_value,1,1))+interval '6 months';
  period_life:=case when half then .5 else 1 end;
  if gwg then dep:=open_value;half:=false;
  elsif method_value='linear' then dep:=least(open_value,round(annual_linear*period_life,2));
  else
   if remaining-elapsed<=0 then dep:=open_value;switch_linear:=true;
   else
    if switch_linear or open_value/(remaining-elapsed)>=open_value*rate then switch_linear:=true;end if;
    dep:=least(open_value,round(case when switch_linear then open_value/(remaining-elapsed) else open_value*rate end*period_life,2));
   end if;
  end if;
  if dep<=0 and open_value>0 then dep:=least(open_value,.01);end if;
  private_value:=round(dep*private_pct/100,2);
  writeoff:=case when disposed is not null and year_value=extract(year from disposed) then open_value-dep else 0 end;
  insert into public.fixed_asset_depreciation_schedule(workspace_id,asset_id,fiscal_year,opening_book_value,depreciation_amount,closing_book_value,half_year_rule_applied,private_amount,deductible_amount,disposal_book_value,applied_method,schedule_revision)
   values(p_workspace_id,asset_id_value,year_value,open_value,dep,open_value-dep-writeoff,half,private_value,dep-private_value,writeoff,case when gwg then 'gwg_immediate' when method_value='degressive' and not switch_linear then 'degressive' else 'linear' end,coalesce(old_asset.asset_revision,0)+1);
  open_value:=open_value-dep-writeoff;elapsed:=elapsed+period_life;
 end loop;
 if open_value>0 then raise exception 'Schedule did not fully allocate the book value; review useful life and method';end if;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details) values(p_workspace_id,'fixed_asset',asset_id_value,'asset_saved',auth.uid(),jsonb_build_object('before',previous,'input',p_data));
 return asset_id_value;
end $$;

create or replace function public.post_austrian_afa(p_asset_id uuid,p_year integer,p_revision integer) returns uuid
language plpgsql security definer set search_path=public as $$
declare asset_row public.fixed_assets%rowtype;schedule_row public.fixed_asset_depreciation_schedule%rowtype;transaction_value uuid;year_id uuid;line_no_value integer:=0;private_writeoff numeric;business_writeoff numeric;
begin
 select * into asset_row from public.fixed_assets where id=p_asset_id for update;
 if not found or not coalesce(public.can_write(asset_row.workspace_id),false) or not exists(select 1 from public.workspaces where id=asset_row.workspace_id and country='AT') then raise exception 'Not authorized';end if;
 select * into schedule_row from public.fixed_asset_depreciation_schedule where asset_id=p_asset_id and fiscal_year=p_year for update;
 if not found then raise exception 'No depreciation schedule for this year';end if;
 if schedule_row.status='posted' then return schedule_row.transaction_id;end if;
 if asset_row.asset_revision is distinct from p_revision or schedule_row.schedule_revision<>asset_row.asset_revision then raise exception 'Asset changed; reopen before posting';end if;
 if p_year>extract(year from current_date) then raise exception 'Future-year AfA cannot be posted yet';end if;
 if not asset_row.register_confirmed or schedule_row.status<>'planned' then raise exception 'Confirmed planned asset required';end if;
 if exists(select 1 from public.fixed_asset_depreciation_schedule where asset_id=p_asset_id and fiscal_year<p_year and status='planned') then raise exception 'Post the earlier AfA years first';end if;
 select id into year_id from public.tax_years where workspace_id=asset_row.workspace_id and start_date=make_date(p_year,1,1) and end_date=make_date(p_year,12,31) and status='open';
 if year_id is null then raise exception 'An open calendar tax year is required';end if;
 if exists(select 1 from public.accounting_periods where workspace_id=asset_row.workspace_id and make_date(p_year,12,31) between period_start and period_end and status='locked') then raise exception 'Accounting period is locked';end if;
 if exists(select 1 from public.accounts where id in(asset_row.account_id,asset_row.expense_account_id,asset_row.private_account_id,asset_row.disposal_account_id) and (workspace_id<>asset_row.workspace_id or not is_active)) then raise exception 'An asset account is inactive or belongs to another company';end if;
 if coalesce((select sum(tl.amount) from public.transaction_lines tl join public.transactions tr on tr.id=tl.transaction_id and tr.workspace_id=tl.workspace_id where tl.workspace_id=asset_row.workspace_id and tl.account_id=asset_row.account_id and tr.status='posted' and tr.txn_date<=make_date(p_year,12,31)),0)<schedule_row.depreciation_amount+schedule_row.disposal_book_value then raise exception 'Asset-account book value is too low. Record or reconcile the acquisition/opening balances first';end if;
 insert into public.transactions(workspace_id,txn_date,txn_type,description,currency,status,tax_year_id,source)
 values(asset_row.workspace_id,make_date(p_year,12,31),'journal','AfA '||p_year||' · '||asset_row.description,'EUR','draft',year_id,'austrian_afa') returning id into transaction_value;
 private_writeoff:=round(schedule_row.disposal_book_value*asset_row.private_percent/100,2);business_writeoff:=schedule_row.disposal_book_value-private_writeoff;
 if schedule_row.deductible_amount>0 then line_no_value:=line_no_value+1;insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,memo) values(asset_row.workspace_id,transaction_value,line_no_value,asset_row.expense_account_id,schedule_row.deductible_amount,schedule_row.deductible_amount,0,'AfA '||schedule_row.applied_method);end if;
 if business_writeoff>0 then line_no_value:=line_no_value+1;insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,memo) values(asset_row.workspace_id,transaction_value,line_no_value,asset_row.disposal_account_id,business_writeoff,business_writeoff,0,'Restbuchwert Abgang');end if;
 if schedule_row.private_amount+private_writeoff>0 then line_no_value:=line_no_value+1;insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,memo) values(asset_row.workspace_id,transaction_value,line_no_value,asset_row.private_account_id,schedule_row.private_amount+private_writeoff,schedule_row.private_amount+private_writeoff,0,'Privatanteil AfA/Abgang');end if;
 line_no_value:=line_no_value+1;insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,memo) values(asset_row.workspace_id,transaction_value,line_no_value,asset_row.account_id,-schedule_row.depreciation_amount-schedule_row.disposal_book_value,-schedule_row.depreciation_amount-schedule_row.disposal_book_value,0,'Anlage AfA/Abgang');
 perform public.post_transaction(transaction_value,auth.uid());
 if not exists(select 1 from public.transactions where id=transaction_value and status='posted') then raise exception 'Posting did not complete; no AfA was saved';end if;
 update public.fixed_asset_depreciation_schedule set status='posted',transaction_id=transaction_value where id=schedule_row.id;
 update public.fixed_assets set book_value=schedule_row.closing_book_value,status=case when schedule_row.disposal_book_value>0 then 'disposed' when schedule_row.closing_book_value=0 then 'fully_depreciated' else 'active' end where id=p_asset_id;
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)values(asset_row.workspace_id,'fixed_asset',p_asset_id,'afa_posted',auth.uid(),jsonb_build_object('year',p_year,'transaction_id',transaction_value));
 return transaction_value;
end $$;
create or replace function public.reverse_austrian_afa(p_asset_id uuid,p_year integer,p_revision integer,p_reason text) returns uuid
language plpgsql security definer set search_path=public as $$
declare fa public.fixed_assets%rowtype;ds public.fixed_asset_depreciation_schedule%rowtype;original public.transactions%rowtype;reversal uuid;
begin
 select * into fa from public.fixed_assets where id=p_asset_id for update;
 if not found or not coalesce(public.can_write(fa.workspace_id),false) then raise exception 'Not authorized';end if;
 if fa.asset_revision is distinct from p_revision or nullif(trim(p_reason),'') is null then raise exception 'Reopen the asset and enter a correction reason';end if;
 select * into ds from public.fixed_asset_depreciation_schedule where asset_id=p_asset_id and fiscal_year=p_year for update;
 if not found or ds.status<>'posted' or ds.transaction_id is null then raise exception 'Posted AfA required for reversal';end if;
 if exists(select 1 from public.fixed_asset_depreciation_schedule where asset_id=p_asset_id and fiscal_year>p_year and status='posted') then raise exception 'Reverse later AfA years first';end if;
 select * into original from public.transactions where id=ds.transaction_id and workspace_id=fa.workspace_id and status='posted';
 if not found or not exists(select 1 from public.tax_years where id=original.tax_year_id and workspace_id=fa.workspace_id and status='open') then raise exception 'An open tax year is required for correction';end if;
 if exists(select 1 from public.accounting_periods where workspace_id=fa.workspace_id and original.txn_date between period_start and period_end and status='locked') then raise exception 'Accounting period is locked';end if;
 insert into public.transactions(workspace_id,txn_date,txn_type,description,currency,status,tax_year_id,source)
 values(fa.workspace_id,original.txn_date,'journal','Storno AfA '||p_year||' · '||p_reason,'EUR','draft',original.tax_year_id,'austrian_afa_reversal')returning id into reversal;
 insert into public.transaction_lines(workspace_id,transaction_id,line_no,account_id,amount,net_amount,vat_amount,memo)
 select workspace_id,reversal,line_no,account_id,-amount,-coalesce(net_amount,0),-coalesce(vat_amount,0),'Storno · '||coalesce(memo,'') from public.transaction_lines where transaction_id=original.id and workspace_id=fa.workspace_id;
 perform public.post_transaction(reversal,auth.uid());
 if not exists(select 1 from public.transactions where id=reversal and status='posted') then raise exception 'Reversal did not post';end if;
 update public.fixed_asset_depreciation_schedule set status='planned',transaction_id=null where id=ds.id;
 update public.fixed_assets set book_value=ds.opening_book_value,status='active',asset_revision=asset_revision+1 where id=p_asset_id;
 update public.fixed_asset_depreciation_schedule set schedule_revision=fa.asset_revision+1 where asset_id=p_asset_id and status='planned';
 insert into public.audit_events(workspace_id,entity_type,entity_id,action,created_by,details)values(fa.workspace_id,'fixed_asset',p_asset_id,'afa_reversed',auth.uid(),jsonb_build_object('reason',p_reason,'original',original.id,'reversal',reversal,'schedule_before',to_jsonb(ds),'asset_before',to_jsonb(fa)));
 return reversal;
end $$;
revoke all on function public.reverse_austrian_afa(uuid,integer,integer,text) from public,anon;
grant execute on function public.reverse_austrian_afa(uuid,integer,integer,text) to authenticated;

create or replace function public.import_austrian_assets(p_workspace_id uuid,p_rows jsonb) returns integer
language plpgsql security definer set search_path=public as $$
declare item jsonb;count_value integer:=0;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Import 1 to 500 assets at a time';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  if nullif(trim(item->>'source_asset_number'),'') is null then raise exception 'Every imported asset requires its original asset number';end if;
  perform public.save_austrian_asset(p_workspace_id,item||jsonb_build_object('source_system','manual_import'));
  count_value:=count_value+1;
 end loop;
 return count_value;
end $$;
revoke all on function public.import_austrian_assets(uuid,jsonb) from public,anon;
grant execute on function public.import_austrian_assets(uuid,jsonb) to authenticated;

-- Retire the permissive legacy creation entry point; all new assets use the validated workflow.
revoke execute on function public.create_austrian_asset(uuid,uuid,text,text,date,date,numeric,boolean,text,numeric,numeric,boolean) from authenticated,anon,public;
revoke all on function public.save_austrian_asset(uuid,jsonb,uuid,integer),public.post_austrian_afa(uuid,integer,integer) from public,anon;
grant execute on function public.save_austrian_asset(uuid,jsonb,uuid,integer),public.post_austrian_afa(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
