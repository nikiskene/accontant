import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {useApp} from '../contexts/AppContext';
import {supabase} from '../lib/supabase';
import {Button} from '../components/Button';
import {Input} from '../components/Input';
import {Select} from '../components/Select';
import {SupplierDialog} from '../features/suppliers/SupplierDialog';
import {applySupplierDefaults,hasSupplierDefaults} from '../features/suppliers/defaults';
import {ReceiptSplitEditor,type ReceiptSplitEditorHandle} from '../features/receipts/ReceiptSplitEditor';
import {ReceiptPrivateShare} from '../features/receipts/ReceiptPrivateShare';
import {bookingForPosting,freshVatReview,invoiceVatFromGross,inheritAllocationPurpose,emptyLine,receiptAllocationAmounts,splitMatchesTotal,type Booking} from '../features/receipts/model';
import {receiptRequirements} from '../features/receipts/review';
import type {Counterparty} from '../lib/types';
const CURRENCIES=['EUR','AED','USD','GBP','CHF','HKD','CNY'];
const today=()=>{const date=new Date();return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;};
const norm=(value:string)=>value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
const vendorName=(vendor:Counterparty)=>vendor.company_name||vendor.name;
export function NewExpense(){
 const {workspaceId,workspaces,accounts,vatCodes,costCenters,counterparties,workspaceSettings}=useApp();
 const company=workspaces.find(item=>item.id===workspaceId);
 const scopedAccounts=accounts.filter(item=>item.workspace_id===workspaceId&&item.is_active);
 const scopedCodes=vatCodes.filter(item=>item.workspace_id===workspaceId&&item.applies_to!=='sales');
 const settings=workspaceSettings?.workspace_id===workspaceId?workspaceSettings:null;
 const defaultBooking=(gross=0):Booking=>{
  const code=scopedCodes.find(item=>item.id===settings?.default_vat_code_id);
  return {lines:[{...emptyLine(),gross,account_id:scopedAccounts.find(item=>item.id===settings?.default_expense_account_id)?.id||'',vat_code_id:code?.id||'',tax_rate:(code?.vat_rate||0)*100,tax:invoiceVatFromGross(gross,(code?.vat_rate||0)*100,code?.code)}],counter_account_id:scopedAccounts.find(item=>item.id===settings?.default_bank_account_id)?.id||'',vat_account_id:scopedAccounts.find(item=>item.code===(company?.country==='AT'?'2500':company?.country==='AE'?'2210':'')&&item.type==='asset')?.id||'',private_account_id:company?.country==='AT'?scopedAccounts.find(item=>item.code==='9600')?.id||'':'',nondeductible_account_id:'',fx_rate:0,tax_reason:'',duplicate_override_reason:''};
 };
 const [form,setForm]=useState({date:today(),currency:company?.base_currency||'',description:'',gross:'',invoice:'',costCentre:'',trip:'',category:'other'});
 const [booking,setBooking]=useState<Booking>(()=>defaultBooking());
 const bankId=new URLSearchParams(window.location.search).get('bank');
 const [bankSource,setBankSource]=useState<{id:string;booked_date:string;amount:number;currency:string}|null>(null);
 const [entryVersion,setEntryVersion]=useState(0);
 const [assetTransaction,setAssetTransaction]=useState('');
 const splitEditor=useRef<ReceiptSplitEditorHandle>(null);
 useEffect(()=>{setBooking(current=>inheritAllocationPurpose(current,form.description));},[form.description,booking.lines]);
 const [vendorQuery,setVendorQuery]=useState(''),[supplier,setSupplier]=useState(''),[showSuggestions,setShowSuggestions]=useState(false);
 const [showNewVendor,setShowNewVendor]=useState(false),[localVendors,setLocalVendors]=useState<Counterparty[]|null>(null),[supplierNotice,setSupplierNotice]=useState('');
 const [trips,setTrips]=useState<{id:string;name:string}[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(''),[prefill,setPrefill]=useState('');
 const editingVersion=useRef(0),lastPrefill=useRef(''),currentWorkspace=useRef(workspaceId);currentWorkspace.current=workspaceId;
 const writeBooking=(value:Booking)=>{editingVersion.current++;setBooking(value);};
 const vendors=useMemo(()=>(localVendors??counterparties).filter(item=>item.workspace_id===workspaceId&&['vendor','both'].includes(item.kind||'')).sort((a,b)=>vendorName(a).localeCompare(vendorName(b))),[counterparties,localVendors,workspaceId]);
 useEffect(()=>{let active=true;setLocalVendors(null);setShowNewVendor(false);setSupplierNotice('');if(workspaceId)void supabase.from('counterparties').select('*').eq('workspace_id',workspaceId).or('kind.eq.vendor,kind.eq.both').order('company_name').then(({data,error})=>{if(active&&!error)setLocalVendors((data||[])as Counterparty[]);});return()=>{active=false;};},[workspaceId]);
 const suggestions=norm(vendorQuery).length<3?[]:vendors.filter(item=>norm(vendorName(item)).includes(norm(vendorQuery))).slice(0,12);
 const reset=()=>{setEntryVersion(value=>value+1);setForm({date:today(),currency:company?.base_currency||'',description:'',gross:'',invoice:'',costCentre:'',trip:'',category:'other'});setBooking(defaultBooking());setVendorQuery('');setSupplier('');setSupplierNotice('');setPrefill('');setShowSuggestions(false);editingVersion.current=0;lastPrefill.current='';};
 useEffect(()=>{reset();setError('');setSuccess('');setTrips([]);},[workspaceId]);
 useEffect(()=>{let active=true;setBankSource(null);if(!bankId||!workspaceId)return;void supabase.from('bank_transactions').select('*').eq('id',bankId).eq('workspace_id',workspaceId).single().then(({data,error})=>{if(!active)return;if(error||!data||data.status!=='unreconciled'||Number(data.amount)>=0){setError('Choose an unreconciled debit in this company.');return;}setBankSource(data);setForm(current=>({...current,date:data.booked_date,currency:data.currency,gross:String(Math.abs(Number(data.amount))),description:data.description||''}));setVendorQuery(data.counterparty||'');const requestedLedger=new URLSearchParams(window.location.search).get('ledger');const bankBooking=defaultBooking(Math.abs(Number(data.amount)));if(requestedLedger&&scopedAccounts.some(account=>account.id===requestedLedger&&['asset','liability'].includes(account.type)))bankBooking.counter_account_id=requestedLedger;setBooking(bankBooking);});return()=>{active=false;};},[bankId,workspaceId]);
 useEffect(()=>{if(!settings)return;setBooking(current=>({...current,counter_account_id:current.counter_account_id||scopedAccounts.find(a=>a.id===settings.default_bank_account_id)?.id||'',vat_account_id:current.vat_account_id||scopedAccounts.find(a=>a.code===(company?.country==='AT'?'2500':company?.country==='AE'?'2210':'')&&a.type==='asset')?.id||'',private_account_id:current.private_account_id||(company?.country==='AT'?scopedAccounts.find(a=>a.code==='9600')?.id||'':''),lines:current.lines.map(line=>({...line,account_id:line.account_id||scopedAccounts.find(a=>a.id===settings.default_expense_account_id)?.id||''}))}));},[settings?.workspace_id,settings?.default_bank_account_id,settings?.default_expense_account_id,accounts]);
 useEffect(()=>{let active=true;if(workspaceId)void supabase.from('trips').select('id,name').eq('workspace_id',workspaceId).eq('status','draft').order('start_date',{ascending:false}).then(({data})=>{if(active)setTrips(data||[]);});return()=>{active=false;};},[workspaceId]);
 useEffect(()=>{
  let active=true;
  if(!workspaceId||!form.currency||!form.date)return;
  if(form.currency===company?.base_currency){setBooking(current=>({...current,fx_rate:1}));return;}
  setBooking(current=>({...current,fx_rate:0}));
  void supabase.rpc('receipt_dated_fx',{p_workspace_id:workspaceId,p_currency:form.currency,p_date:form.date}).then(({data})=>{if(active&&Number(data)>0)setBooking(current=>current.fx_rate===0?{...current,fx_rate:Number(data)}:current);});
  return()=>{active=false;};
 },[workspaceId,form.currency,form.date,company?.base_currency]);
 useEffect(()=>{
  if(!workspaceId||!vendorQuery.trim()||!form.description.trim()||!(Number(form.gross)>0))return;
  const key=JSON.stringify([workspaceId,vendorQuery,form.description,form.gross,form.currency]);
  if(key===lastPrefill.current||editingVersion.current>0)return;
  let active=true;const version=editingVersion.current;
  const timer=window.setTimeout(()=>{lastPrefill.current=key;void supabase.rpc('receipt_prefill',{p_workspace_id:workspaceId,p_vendor:vendorQuery,p_currency:form.currency,p_amount:Number(form.gross),p_description:form.description}).then(({data})=>{if(active&&editingVersion.current===version&&data?.booking){setBooking(current=>freshVatReview({...current,...data.booking,fx_rate:current.fx_rate,duplicate_override_reason:''}));setPrefill('Accounting choices filled from a matching booked expense. Review the current receipt before posting.');}});},300);
  return()=>{active=false;window.clearTimeout(timer);};
 },[workspaceId,vendorQuery,form.description,form.gross,form.currency]);
 const updateFacts=(patch:Partial<typeof form>)=>{
  const identityChange=(patch.gross!==undefined&&patch.gross!==form.gross)||(patch.currency!==undefined&&patch.currency!==form.currency)||(patch.description!==undefined&&patch.description!==form.description);
  if(prefill&&identityChange){setPrefill('');editingVersion.current=0;lastPrefill.current='';setBooking(current=>({...defaultBooking(Number(patch.gross??form.gross)||0),fx_rate:current.fx_rate}));}
  setForm(current=>({...current,...patch}));
  if(patch.gross!==undefined)setBooking(current=>current.lines.length===1?{...current,lines:[{...current.lines[0],gross:Number(patch.gross)||0,tax:invoiceVatFromGross(Number(patch.gross)||0,current.lines[0].tax_rate,scopedCodes.find(c=>c.id===current.lines[0].vat_code_id)?.code),vat_recovery_confirmed:false,reverse_charge_confirmed:false}]}:current);
 };
 const pick=(vendor:Counterparty)=>{
  if(vendor.workspace_id!==workspaceId)return;
  setPrefill('');setSupplier(vendor.id);setVendorQuery(vendorName(vendor));setShowSuggestions(false);
  if(hasSupplierDefaults(vendor)){
   editingVersion.current++;
   setBooking(current=>applySupplierDefaults(current,vendor,workspaceId,scopedAccounts,scopedCodes,company?.country));
   setSupplierNotice('Supplier defaults filled. You can change every value for this receipt; existing split classifications are preserved.');
  }else setSupplierNotice('');
 };
 const supplierSaved=(vendor:Counterparty)=>{
  if(vendor.workspace_id!==currentWorkspace.current)return;
  setLocalVendors(current=>[...(current??vendors).filter(item=>item.id!==vendor.id),vendor]);
  pick(vendor);setShowNewVendor(false);
 };
 let amounts:ReturnType<typeof receiptAllocationAmounts>=[];let amountError='';
 try{amounts=receiptAllocationAmounts(booking);}catch(error){amountError=error instanceof Error?error.message:'Check the private share and amounts.';}
 const needs=receiptRequirements(booking,form.currency,company?.base_currency);
 const matched=splitMatchesTotal(booking.lines,Number(form.gross));
 const errors:Record<string,string>={};
 const accountSelect=(label:string,key:'counter_account_id'|'vat_account_id'|'private_account_id'|'nondeductible_account_id',types:string[])=><Select required label={label} value={booking[key]} onChange={event=>writeBooking({...booking,[key]:event.target.value})}><option value="">Choose account</option>{scopedAccounts.filter(a=>types.includes(a.type)&&(key!=='vat_account_id'||!['AT','AE'].includes(company?.country||'')||a.code===(company?.country==='AT'?'2500':'2210'))).map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select>;
 const submit=async(event:FormEvent)=>{
  event.preventDefault();setError('');setSuccess('');const submittedWorkspace=workspaceId;
  try{
   if(!workspaceId||!company)throw new Error('Choose a company.');
   if(!splitEditor.current?.validate())throw new Error('Complete the highlighted subamount.');
   if(bankId&&!bankSource)throw new Error('The bank line is not available in this company.');
   const posting=bookingForPosting(booking);
   if(!Number.isFinite(Number(form.gross))||Number(form.gross)<=0||!matched)throw new Error('The subamounts must match the positive receipt total exactly.');
   if(amountError)throw new Error(amountError);
   if(posting.lines.some(line=>line.gross<=0||!line.account_id||!line.vat_code_id||(posting.lines.length>1&&!line.description.trim())))throw new Error('Every subamount needs a positive amount, description, expense account and VAT code.');
   if(needs.exchangeRate&&!(booking.fx_rate>0))throw new Error('Enter a verified exchange rate.');
   setLoading(true);
   const {data:transaction,error}=await supabase.rpc(bankSource?'create_bank_expense':'create_manual_expense',{p_workspace_id:workspaceId,...(bankSource?{p_bank_id:bankSource.id}:{}),p_data:{vendor:vendorQuery.trim(),supplier_id:supplier||null,document_date:form.date,currency:form.currency,description:form.description,gross_amount:Number(form.gross),invoice_number:form.invoice||null,cost_center_id:form.costCentre||null,trip_id:form.trip||null,trip_expense_category:form.category,booking:{...posting,tax_reason:booking.tax_reason.trim()||form.description.trim(),fx_rate:form.currency===company.base_currency?1:booking.fx_rate}}});
   if(error)throw error;if(currentWorkspace.current!==submittedWorkspace)return;if(bankSource){const returnStatement=new URLSearchParams(window.location.search).get('statement');window.history.pushState({},'',returnStatement?`/statement-imports?statement=${encodeURIComponent(returnStatement)}`:'/bank-inbox');window.dispatchEvent(new PopStateEvent('popstate'));return;}reset();setAssetTransaction(posting.lines.some(line=>scopedAccounts.some(account=>account.id===line.account_id&&account.type==='asset'&&account.code.startsWith('0')))?String(transaction):'');setSuccess('Expense booked and posted. It is also available under Booked in the receipt inbox.');
  }catch(error){const message=error instanceof Error?error.message:(error as {message?:string})?.message;setError(message||'Expense could not be posted.');}finally{setLoading(false);}
 };
 return <div className="w-full max-w-6xl space-y-5"><div><h1 className="text-3xl font-bold">New Expense</h1><p className="mt-1 text-gray-600">{company?.legal_name} · {company?.country==='AT'?'Austria · EUR · Austrian VAT / Vorsteuer':company?.country==='AE'?'UAE · AED':company?.base_currency}</p></div>
 {bankId&&<p className="rounded-lg bg-blue-50 p-3 text-sm">Creating an expense from a bank statement. Keep the payment date, currency and total equal to the selected debit. Review VAT using the original receipt; the bank statement alone does not establish a right to input VAT.</p>}
 <form onSubmit={submit} className="rounded-xl border bg-white p-4 sm:p-6 space-y-5"><fieldset disabled={loading} className="space-y-5">
 <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4"><Input required type="date" label="Receipt date" value={form.date} onChange={e=>updateFacts({date:e.target.value})}/><Select required label="Receipt currency" value={form.currency} onChange={e=>updateFacts({currency:e.target.value})}><option value="">Choose currency</option>{CURRENCIES.map(value=><option key={value}>{value}</option>)}</Select><Input label="Invoice / receipt number (if shown)" value={form.invoice} onChange={e=>updateFacts({invoice:e.target.value})}/></div>
 <div className="relative"><div className="flex gap-2 items-end"><div className="flex-1"><Input required label="Supplier / merchant" value={vendorQuery} placeholder="Type a name; existing suppliers appear after 3 letters" onChange={e=>{if(prefill){setBooking(current=>({...defaultBooking(Number(form.gross)||0),fx_rate:current.fx_rate}));setPrefill('');editingVersion.current=0;}setVendorQuery(e.target.value);setSupplier('');setSupplierNotice('');setShowSuggestions(true);}} onFocus={()=>setShowSuggestions(true)} onBlur={()=>window.setTimeout(()=>setShowSuggestions(false),150)}/></div><Button type="button" variant="secondary" onClick={()=>setShowNewVendor(true)}>New supplier</Button></div>{showSuggestions&&suggestions.length>0&&<div className="absolute z-20 w-full rounded-lg border bg-white shadow-lg max-h-64 overflow-auto">{suggestions.map(vendor=><button type="button" key={vendor.id} className="block w-full text-left px-4 py-3 hover:bg-gray-50" onMouseDown={e=>e.preventDefault()} onClick={()=>pick(vendor)}>{vendorName(vendor)}</button>)}</div>}</div>
 <div className="grid sm:grid-cols-2 gap-4"><Input required label="Dedication / business purpose" value={form.description} onChange={e=>updateFacts({description:e.target.value})}/><Input required type="number" min=".01" step=".01" label="Receipt total including VAT" value={form.gross} onChange={e=>updateFacts({gross:e.target.value})}/></div>
 {supplierNotice&&<p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{supplierNotice}</p>}
 {prefill&&<p className="rounded-lg bg-green-50 p-3 text-sm text-green-900">{prefill}</p>}
 {company?.country==='AT'&&<ReceiptPrivateShare booking={booking} onChange={writeBooking}/>}
 <ReceiptSplitEditor key={`${workspaceId}-${entryVersion}`} ref={splitEditor} booking={booking} purpose={form.description} total={Number(form.gross)} currency={form.currency} country={company?.country} accounts={scopedAccounts.filter(account=>['expense','cogs','asset'].includes(account.type))} codes={scopedCodes} errors={errors} requireVatCode onChange={writeBooking}/>
 <div className="grid sm:grid-cols-2 gap-4">{accountSelect('Paid from / still owed to','counter_account_id',['asset','liability','equity'])}{needs.inputVat&&accountSelect(company?.country==='AT'?'Vorsteuer account':'Input VAT account','vat_account_id',['asset'])}{needs.privateUse&&accountSelect(company?.country==='AT'?'Account for Privatanteil':'Private-share clearing account','private_account_id',['asset','liability','equity'])}{needs.nonDeductible&&accountSelect('Non-deductible business expense account','nondeductible_account_id',['expense'])}
 {needs.exchangeRate&&<Input required type="number" min=".000001" step=".000001" label={`Exchange rate: 1 ${form.currency} = ${company?.base_currency}`} value={booking.fx_rate||''} onChange={e=>writeBooking({...booking,fx_rate:Number(e.target.value)})}/>}</div>
 {(needs.explanation||booking.tax_reason)&&<Input label="Additional tax-treatment note (optional)" value={booking.tax_reason} placeholder="Explain the private share, VAT recovery or restricted business deduction" onChange={e=>writeBooking({...booking,tax_reason:e.target.value})}/>}
 <details><summary className="cursor-pointer py-3 text-sm text-blue-700">Cost centre and business trip (optional)</summary><div className="grid sm:grid-cols-2 gap-4"><Select label="Cost centre" value={form.costCentre} onChange={e=>updateFacts({costCentre:e.target.value})}><option value="">None</option>{costCenters.filter(item=>item.workspace_id===workspaceId&&item.is_active).map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</Select><Select label="Business trip" value={form.trip} onChange={e=>updateFacts({trip:e.target.value})}><option value="">Not part of a trip</option>{trips.map(trip=><option key={trip.id} value={trip.id}>{trip.name}</option>)}</Select>{form.trip&&<Select label="Trip expense category" value={form.category} onChange={e=>updateFacts({category:e.target.value})}><option value="other">Other business costs</option><option value="accommodation">Hotel / accommodation</option><option value="meals">Meals</option><option value="incidentals">Incidentals</option></Select>}</div></details>
 {amounts.length>0&&<p className="rounded-lg bg-gray-50 p-3 text-sm">Private {amounts.reduce((sum,item)=>sum+item.privateAmount,0).toFixed(2)} · VAT to reclaim {amounts.reduce((sum,item)=>sum+item.recoverableVat,0).toFixed(2)} · Tax-deductible expense {amounts.reduce((sum,item)=>sum+item.deductible,0).toFixed(2)} · Non-deductible business expense {amounts.reduce((sum,item)=>sum+item.nonDeductible,0).toFixed(2)} {form.currency}</p>}
 {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}{amountError&&<p className="text-red-700">{amountError}</p>}{success&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-900">{success}</p>}
 {assetTransaction&&<Button type="button" variant="secondary" onClick={()=>{window.history.pushState({},'',`/fixed-assets?transaction=${encodeURIComponent(assetTransaction)}`);window.dispatchEvent(new PopStateEvent('popstate'));}}>Anlagevermögen / AfA · Create asset from this purchase</Button>}
 <div className="flex flex-wrap gap-3"><Button type="submit" disabled={loading||!matched||!!amountError}>{loading?'Posting…':'Create expense'}</Button><Button type="button" variant="secondary" onClick={()=>{reset();setError('');setSuccess('');}}>Clear</Button></div>
 </fieldset></form>
 {showNewVendor&&<SupplierDialog workspaceId={workspaceId||undefined} accounts={scopedAccounts} codes={scopedCodes} name={vendorQuery} onSaved={supplierSaved} onClose={()=>setShowNewVendor(false)}/>}

 </div>;
}

