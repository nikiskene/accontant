import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {useApp} from '../contexts/AppContext';
import {supabase} from '../lib/supabase';
import {Button} from '../components/Button';
import {Input} from '../components/Input';
import {Select} from '../components/Select';
import {Modal} from '../components/Modal';
import {ReceiptAllocation} from '../features/receipts/ReceiptAllocation';
import {ReceiptPrivateShare} from '../features/receipts/ReceiptPrivateShare';
import {inheritAllocationPurpose,emptyLine,moneyCents,receiptAllocationAmounts,splitMatchesTotal,type Booking} from '../features/receipts/model';
import {receiptRequirements} from '../features/receipts/review';
import type {Counterparty} from '../lib/types';
const CURRENCIES=['EUR','AED','USD','GBP','CHF','HKD','CNY'];
const today=()=>{const date=new Date();return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;};
const norm=(value:string)=>value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
const vendorName=(vendor:Counterparty)=>vendor.company_name||vendor.name;
export function NewExpense(){
 const {workspaceId,workspaces,accounts,vatCodes,costCenters,counterparties,workspaceSettings,refetchReferenceData}=useApp();
 const company=workspaces.find(item=>item.id===workspaceId);
 const scopedAccounts=accounts.filter(item=>item.workspace_id===workspaceId&&item.is_active);
 const scopedCodes=vatCodes.filter(item=>item.workspace_id===workspaceId&&item.applies_to!=='sales');
 const settings=workspaceSettings?.workspace_id===workspaceId?workspaceSettings:null;
 const defaultBooking=(gross=0):Booking=>{
  const code=scopedCodes.find(item=>item.id===settings?.default_vat_code_id);
  return {lines:[{...emptyLine(),gross,account_id:scopedAccounts.find(item=>item.id===settings?.default_expense_account_id)?.id||'',vat_code_id:code?.id||'',tax_rate:(code?.vat_rate||0)*100}],counter_account_id:scopedAccounts.find(item=>item.id===settings?.default_bank_account_id)?.id||'',vat_account_id:scopedAccounts.find(item=>item.code===(company?.country==='AT'?'2500':company?.country==='AE'?'2210':'')&&item.type==='asset')?.id||'',private_account_id:company?.country==='AT'?scopedAccounts.find(item=>item.code==='9600')?.id||'':'',nondeductible_account_id:'',fx_rate:0,tax_reason:'',duplicate_override_reason:''};
 };
 const [form,setForm]=useState({date:today(),currency:company?.base_currency||'',description:'',gross:'',invoice:'',costCentre:'',trip:'',category:'other'});
 const [booking,setBooking]=useState<Booking>(()=>defaultBooking());
 useEffect(()=>{setBooking(current=>inheritAllocationPurpose(current,form.description));},[form.description,booking.lines]);
 const [vendorQuery,setVendorQuery]=useState(''),[supplier,setSupplier]=useState(''),[showSuggestions,setShowSuggestions]=useState(false);
 const [showNewVendor,setShowNewVendor]=useState(false),[newVendorName,setNewVendorName]=useState('');
 const [trips,setTrips]=useState<{id:string;name:string}[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(''),[prefill,setPrefill]=useState('');
 const editingVersion=useRef(0),lastPrefill=useRef(''),currentWorkspace=useRef(workspaceId);currentWorkspace.current=workspaceId;
 const writeBooking=(value:Booking)=>{editingVersion.current++;setBooking(value);};
 const vendors=useMemo(()=>counterparties.filter(item=>item.workspace_id===workspaceId&&['vendor','both'].includes(item.kind||'')).sort((a,b)=>vendorName(a).localeCompare(vendorName(b))),[counterparties,workspaceId]);
 const suggestions=norm(vendorQuery).length<3?[]:vendors.filter(item=>norm(vendorName(item)).includes(norm(vendorQuery))).slice(0,12);
 const reset=()=>{setForm({date:today(),currency:company?.base_currency||'',description:'',gross:'',invoice:'',costCentre:'',trip:'',category:'other'});setBooking(defaultBooking());setVendorQuery('');setSupplier('');setPrefill('');setShowSuggestions(false);editingVersion.current=0;lastPrefill.current='';};
 useEffect(()=>{reset();setError('');setSuccess('');setTrips([]);},[workspaceId]);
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
  const timer=window.setTimeout(()=>{lastPrefill.current=key;void supabase.rpc('receipt_prefill',{p_workspace_id:workspaceId,p_vendor:vendorQuery,p_currency:form.currency,p_amount:Number(form.gross),p_description:form.description}).then(({data})=>{if(active&&editingVersion.current===version&&data?.booking){setBooking(current=>({...current,...data.booking,fx_rate:current.fx_rate,duplicate_override_reason:''}));setPrefill('Accounting choices filled from a matching booked expense. Review the current receipt before posting.');}});},300);
  return()=>{active=false;window.clearTimeout(timer);};
 },[workspaceId,vendorQuery,form.description,form.gross,form.currency]);
 const updateFacts=(patch:Partial<typeof form>)=>{
  const identityChange=(patch.gross!==undefined&&patch.gross!==form.gross)||(patch.currency!==undefined&&patch.currency!==form.currency)||(patch.description!==undefined&&patch.description!==form.description);
  if(prefill&&identityChange){setPrefill('');editingVersion.current=0;lastPrefill.current='';setBooking(current=>({...defaultBooking(Number(patch.gross??form.gross)||0),fx_rate:current.fx_rate}));}
  setForm(current=>({...current,...patch}));
  if(patch.gross!==undefined)setBooking(current=>current.lines.length===1?{...current,lines:[{...current.lines[0],gross:Number(patch.gross)||0,tax:Math.round(((Number(patch.gross)||0)*current.lines[0].tax_rate/(100+current.lines[0].tax_rate))*100)/100}]}:current);
 };
 const pick=(vendor:Counterparty)=>{if(prefill){setBooking(current=>({...defaultBooking(Number(form.gross)||0),fx_rate:current.fx_rate}));setPrefill('');editingVersion.current=0;}setSupplier(vendor.id);setVendorQuery(vendorName(vendor));setShowSuggestions(false);};
 const createVendor=async()=>{
  if(!workspaceId||!newVendorName.trim())return;
  try{const existing=vendors.find(item=>norm(vendorName(item))===norm(newVendorName));if(existing){pick(existing);setShowNewVendor(false);return;}
   const {data,error}=await supabase.from('counterparties').insert({workspace_id:workspaceId,name:newVendorName.trim(),kind:'vendor'}).select('*').single();if(error)throw error;await refetchReferenceData();pick(data as Counterparty);setShowNewVendor(false);setNewVendorName('');
  }catch(error){setError(error instanceof Error?error.message:'Could not create supplier.');}
 };
 let amounts:ReturnType<typeof receiptAllocationAmounts>=[];let amountError='';
 try{amounts=receiptAllocationAmounts(booking);}catch(error){amountError=error instanceof Error?error.message:'Check the private share and amounts.';}
 const needs=receiptRequirements(booking,form.currency,company?.base_currency);
 const matched=splitMatchesTotal(booking.lines,Number(form.gross));
 const errors:Record<string,string>={};
 if(!matched)errors.allocation_gross='Subamounts must equal the receipt total exactly.';
 const accountSelect=(label:string,key:'counter_account_id'|'vat_account_id'|'private_account_id'|'nondeductible_account_id',types:string[])=><Select required label={label} value={booking[key]} onChange={event=>writeBooking({...booking,[key]:event.target.value})}><option value="">Choose account</option>{scopedAccounts.filter(a=>types.includes(a.type)).map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select>;
 const submit=async(event:FormEvent)=>{
  event.preventDefault();setError('');setSuccess('');const submittedWorkspace=workspaceId;
  try{
   if(!workspaceId||!company)throw new Error('Choose a company.');
   if(!Number.isFinite(Number(form.gross))||Number(form.gross)<=0||!matched)throw new Error('The subamounts must match the positive receipt total exactly.');
   if(amountError)throw new Error(amountError);
   if(booking.lines.some(line=>line.gross<=0||!line.account_id||!line.vat_code_id||(booking.lines.length>1&&!line.description.trim())))throw new Error('Every subamount needs a positive amount, description, expense account and VAT code.');
   if(needs.exchangeRate&&!(booking.fx_rate>0))throw new Error('Enter a verified exchange rate.');
   setLoading(true);
   const {error}=await supabase.rpc('create_manual_expense',{p_workspace_id:workspaceId,p_data:{vendor:vendorQuery.trim(),supplier_id:supplier||null,document_date:form.date,currency:form.currency,description:form.description,gross_amount:Number(form.gross),invoice_number:form.invoice||null,cost_center_id:form.costCentre||null,trip_id:form.trip||null,trip_expense_category:form.category,booking:{...booking,tax_reason:booking.tax_reason.trim()||form.description.trim(),fx_rate:form.currency===company.base_currency?1:booking.fx_rate}}});
   if(error)throw error;if(currentWorkspace.current!==submittedWorkspace)return;reset();setSuccess('Expense booked and posted. It is also available under Booked in the receipt inbox.');
  }catch(error){const message=error instanceof Error?error.message:(error as {message?:string})?.message;setError(message||'Expense could not be posted.');}finally{setLoading(false);}
 };
 return <div className="w-full max-w-6xl space-y-5"><div><h1 className="text-3xl font-bold">New Expense</h1><p className="mt-1 text-gray-600">{company?.legal_name} · {company?.country==='AT'?'Austria · EUR · Austrian VAT / Vorsteuer':company?.country==='AE'?'UAE · AED':company?.base_currency}</p></div>
 <form onSubmit={submit} className="rounded-xl border bg-white p-4 sm:p-6 space-y-5"><fieldset disabled={loading} className="space-y-5">
 <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4"><Input required type="date" label="Receipt date" value={form.date} onChange={e=>updateFacts({date:e.target.value})}/><Select required label="Receipt currency" value={form.currency} onChange={e=>updateFacts({currency:e.target.value})}><option value="">Choose currency</option>{CURRENCIES.map(value=><option key={value}>{value}</option>)}</Select><Input label="Invoice / receipt number (if shown)" value={form.invoice} onChange={e=>updateFacts({invoice:e.target.value})}/></div>
 <div className="relative"><div className="flex gap-2 items-end"><div className="flex-1"><Input required label="Supplier / merchant" value={vendorQuery} placeholder="Type a name; existing suppliers appear after 3 letters" onChange={e=>{if(prefill){setBooking(current=>({...defaultBooking(Number(form.gross)||0),fx_rate:current.fx_rate}));setPrefill('');editingVersion.current=0;}setVendorQuery(e.target.value);setSupplier('');setShowSuggestions(true);}} onFocus={()=>setShowSuggestions(true)} onBlur={()=>window.setTimeout(()=>setShowSuggestions(false),150)}/></div><Button type="button" variant="secondary" onClick={()=>setShowNewVendor(true)}>New supplier</Button></div>{showSuggestions&&suggestions.length>0&&<div className="absolute z-20 w-full rounded-lg border bg-white shadow-lg max-h-64 overflow-auto">{suggestions.map(vendor=><button type="button" key={vendor.id} className="block w-full text-left px-4 py-3 hover:bg-gray-50" onMouseDown={e=>e.preventDefault()} onClick={()=>pick(vendor)}>{vendorName(vendor)}</button>)}</div>}</div>
 <div className="grid sm:grid-cols-2 gap-4"><Input required label="Dedication / business purpose" value={form.description} onChange={e=>updateFacts({description:e.target.value})}/><Input required type="number" min=".01" step=".01" label="Receipt total including VAT" value={form.gross} onChange={e=>updateFacts({gross:e.target.value})}/></div>
 {prefill&&<p className="rounded-lg bg-green-50 p-3 text-sm text-green-900">{prefill}</p>}
 {company?.country==='AT'&&<ReceiptPrivateShare booking={booking} onChange={writeBooking}/>}
 <div className="space-y-4">{booking.lines.map((line,index)=><ReceiptAllocation key={index} value={company?.country==='AT'&&booking.receipt_private_percent!=null?{...line,private_percent:booking.receipt_private_percent}:line} index={index} multiple={booking.lines.length>1} requireVatCode country={company?.country} currency={form.currency} accounts={scopedAccounts.filter(account=>['expense','cogs'].includes(account.type))} codes={scopedCodes} errors={errors} receiptPrivatePercent={company?.country==='AT'?booking.receipt_private_percent:null} calculatedAmounts={amounts[index]} remainingGross={(moneyCents(Number(form.gross))-booking.lines.reduce((sum,item,i)=>sum+(i===index?0:moneyCents(item.gross)),0))/100} onChange={value=>writeBooking({...booking,lines:booking.lines.map((item,i)=>i===index?value:item)})} onRemove={()=>writeBooking({...booking,lines:booking.lines.filter((_,i)=>i!==index)})}/>)}</div>
 <Button type="button" variant="secondary" onClick={()=>writeBooking({...booking,lines:[...booking.lines,{...emptyLine(),private_percent:booking.receipt_private_percent??0,gross:Math.max(0,(moneyCents(Number(form.gross))-booking.lines.reduce((sum,line)=>sum+moneyCents(line.gross),0))/100)}]})}>Add subamount / VAT rate</Button>
 <p className={`rounded-lg p-3 text-sm ${matched?'bg-green-50 text-green-900':'bg-amber-50 text-amber-900'}`}>Subamount total {(booking.lines.reduce((sum,line)=>sum+moneyCents(line.gross),0)/100).toFixed(2)} / {Number(form.gross||0).toFixed(2)} {form.currency} · {matched?'Matches exactly':'Must match before booking'}</p>
 <div className="grid sm:grid-cols-2 gap-4">{accountSelect('Paid from / still owed to','counter_account_id',['asset','liability','equity'])}{needs.inputVat&&accountSelect(company?.country==='AT'?'Vorsteuer account':'Input VAT account','vat_account_id',['asset'])}{needs.privateUse&&accountSelect(company?.country==='AT'?'Account for Privatanteil':'Private-share clearing account','private_account_id',['asset','liability','equity'])}{needs.nonDeductible&&accountSelect('Non-deductible business expense account','nondeductible_account_id',['expense'])}
 {needs.exchangeRate&&<Input required type="number" min=".000001" step=".000001" label={`Exchange rate: 1 ${form.currency} = ${company?.base_currency}`} value={booking.fx_rate||''} onChange={e=>writeBooking({...booking,fx_rate:Number(e.target.value)})}/>}</div>
 {(needs.privateUse||needs.nonDeductible||booking.tax_reason)&&<Input label="Additional tax-treatment note (optional)" value={booking.tax_reason} placeholder="Explain the private share, VAT recovery or restricted business deduction" onChange={e=>writeBooking({...booking,tax_reason:e.target.value})}/>}
 <details><summary className="cursor-pointer py-3 text-sm text-blue-700">Cost centre and business trip (optional)</summary><div className="grid sm:grid-cols-2 gap-4"><Select label="Cost centre" value={form.costCentre} onChange={e=>updateFacts({costCentre:e.target.value})}><option value="">None</option>{costCenters.filter(item=>item.workspace_id===workspaceId&&item.is_active).map(item=><option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}</Select><Select label="Business trip" value={form.trip} onChange={e=>updateFacts({trip:e.target.value})}><option value="">Not part of a trip</option>{trips.map(trip=><option key={trip.id} value={trip.id}>{trip.name}</option>)}</Select>{form.trip&&<Select label="Trip expense category" value={form.category} onChange={e=>updateFacts({category:e.target.value})}><option value="other">Other business costs</option><option value="accommodation">Hotel / accommodation</option><option value="meals">Meals</option><option value="incidentals">Incidentals</option></Select>}</div></details>
 {amounts.length>0&&<p className="rounded-lg bg-gray-50 p-3 text-sm">Private {amounts.reduce((sum,item)=>sum+item.privateAmount,0).toFixed(2)} · VAT to reclaim {amounts.reduce((sum,item)=>sum+item.recoverableVat,0).toFixed(2)} · Tax-deductible expense {amounts.reduce((sum,item)=>sum+item.deductible,0).toFixed(2)} · Non-deductible business expense {amounts.reduce((sum,item)=>sum+item.nonDeductible,0).toFixed(2)} {form.currency}</p>}
 {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}{amountError&&<p className="text-red-700">{amountError}</p>}{success&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-900">{success}</p>}
 <div className="flex flex-wrap gap-3"><Button type="submit" disabled={loading||!matched||!!amountError}>{loading?'Posting…':'Create expense'}</Button><Button type="button" variant="secondary" onClick={()=>{reset();setError('');setSuccess('');}}>Clear</Button></div>
 </fieldset></form>
 <Modal isOpen={showNewVendor} onClose={()=>setShowNewVendor(false)} title="New supplier"><div className="space-y-4"><Input label="Supplier name" value={newVendorName} onChange={e=>setNewVendorName(e.target.value)}/><div className="flex gap-3"><Button onClick={()=>void createVendor()}>Create</Button><Button variant="secondary" onClick={()=>setShowNewVendor(false)}>Cancel</Button></div></div></Modal>
 </div>;
}
