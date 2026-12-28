import {ReceiptOriginalPreview} from '../features/receipts/ReceiptOriginalPreview';
import {SupplierDialog} from '../features/suppliers/SupplierDialog';
import {applySupplierDefaults,hasSupplierDefaults} from '../features/suppliers/defaults';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../lib/supabase';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';
import { Account, Counterparty, VatCode } from '../lib/types';
import { requiresNonCashReview, bookingForPosting, isUnusedRestaurantLine, inheritAllocationPurpose, Booking, Receipt, bookingFor, emptyLine, receiptAllocationAmounts, splitMatchesTotal, moneyCents } from '../features/receipts/model';

import {ReceiptPrivateShare} from '../features/receipts/ReceiptPrivateShare';
import {ReceiptSplitEditor,type ReceiptSplitEditorHandle} from '../features/receipts/ReceiptSplitEditor';
import {inboxMonths,monthLabel,monthBounds,statusMatches,type InboxTab,type InboxMonthCount} from '../features/receipts/inbox';
import {receiptRequirements} from '../features/receipts/review';

export function ReceiptInbox() {
 const {workspaces,workspaceId}=useApp();
 const [rows,setRows]=useState<Receipt[]>([]),[selected,setSelected]=useState<Receipt|null>(null);
 const [booking,setBooking]=useState<Booking|null>(null),[accounts,setAccounts]=useState<Account[]>([]),[codes,setCodes]=useState<VatCode[]>([]),[suppliers,setSuppliers]=useState<Counterparty[]>([]);
 const [progress,setProgress]=useState('');
 const actionFeedback=useRef<HTMLDivElement>(null);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[reason,setReason]=useState('Reviewed receipt');
 const [editDocument,setEditDocument]=useState(false),[notesEnabled,setNotesEnabled]=useState(false);
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({});
 const [filter,setFilter]=useState('active'),[page,setPage]=useState(0),[tab,setTab]=useState<InboxTab>(()=>workspaces.find(item=>item.id===workspaceId)?.country==='AE'?'fzco':'eu'),[month,setMonth]=useState('auto');
 const [monthCounts,setMonthCounts]=useState<InboxMonthCount[]>([]),[countsLoaded,setCountsLoaded]=useState(false),[editingBooked,setEditingBooked]=useState(false);
 const [previewPopup,setPreviewPopup]=useState(false);
 const [supplierDialogFor,setSupplierDialogFor]=useState<string|null>(null);
 const [sourceLink,setSourceLink]=useState<{url:string;label:string}|null>(null);
 const months=inboxMonths(monthCounts,tab,filter);
 const activeMonth=month==='auto'?(months[0]?.key||'all'):month;
 const totalCount=months.filter(item=>activeMonth==='all'||item.key===activeMonth).reduce((sum,item)=>sum+item.count,0);
 const [trips,setTrips]=useState<{id:string;name:string;status:string}[]>([]);
 const [prefillNotice,setPrefillNotice]=useState('');
 const [batchIds,setBatchIds]=useState<string[]>([]),[batchCompany,setBatchCompany]=useState('');
 const [dedications,setDedications]=useState<string[]>([]);
 const [accountingOpen,setAccountingOpen]=useState(true);
 const [delivery,setDelivery]=useState<any[]>([]);
 const [lastEmail,setLastEmail]=useState<string|null>(null);
 const loadDelivery=async()=>{const {data}=await supabase.from('receipt_mailboxes').select('id,mailbox,provider,last_success,last_error').eq('provider','microsoft_graph');setDelivery(data||[]);if(data?.length){const recent=await supabase.from('receipt_emails').select('received_at').in('mailbox_id',data.map(row=>row.id)).order('received_at',{ascending:false}).limit(1).maybeSingle();setLastEmail(recent.data?.received_at||null);}};
 useEffect(()=>{void loadDelivery();},[]);
 const [sourceInfo,setSourceInfo]=useState<{subject:string;sender:string}|null>(null);
 const loadVersion=useRef(0),countVersion=useRef(0);
 const bookingVersion=useRef(0);
 const splitEditor=useRef<ReceiptSplitEditorHandle>(null);
 const writeBooking=(value:Booking)=>{bookingVersion.current++;setBooking(value);};
 const selection=useRef<string|null>(null),prefillKey=useRef('');
 useEffect(()=>{if(selected&&(selected.status!=='booked'||editingBooked))setBooking(current=>current?inheritAllocationPurpose(current,selected.description||''):current);},[selected?.id,selected?.description,selected?.status,editingBooked,booking?.lines]);
 const queryFor=(status=filter)=>{
  let q=supabase.from('receipt_inbox_items').select('*').eq('inbox_tab',tab).order('inbox_date',{ascending:false,nullsFirst:false}).order('id');
  if(status==='active')q=q.not('status','in','(duplicate,ignored)');else if(status==='review')q=q.in('status',['needs_review','received','extracting','failed']);else if(status!=='all')q=q.eq('status',status);
  if(activeMonth==='undated')q=q.is('inbox_date',null);else if(activeMonth!=='all'){const bounds=monthBounds(activeMonth);q=q.gte('inbox_date',bounds.from).lt('inbox_date',bounds.to);}
  return q;
 };
 const countQueue=async()=>{
  const request=++countVersion.current;const {data,error}=await supabase.rpc('receipt_inbox_months');if(request!==countVersion.current)return;
  if(error){setError(error.message);return;}setMonthCounts((data||[])as InboxMonthCount[]);setCountsLoaded(true);
 };
 const load=async()=>{
  setError('');const request=++loadVersion.current;const {data,error}=await queryFor().range(page*50,page*50+49);
  if(request!==loadVersion.current)return;if(error){setError(error.message);return;}setRows(data||[]);setBatchIds([]);
  const target=new URLSearchParams(window.location.search).get('receipt');if(target){const {data:receipt,error:targetError}=await supabase.from('receipt_inbox_items').select('*').eq('id',target).single();if(request!==loadVersion.current)return;if(targetError)setError('Could not open the receipt.');else{setTab(receipt.inbox_tab as InboxTab);setMonth(receipt.inbox_date?receipt.inbox_date.slice(0,7):'undated');setFilter(receipt.status==='booked'?'booked':'active');setPage(0);open(receipt);window.history.replaceState({},'',window.location.pathname);}}
 };
 useEffect(()=>{void countQueue();},[]);
 useEffect(()=>{if(countsLoaded)void load();},[filter,page,tab,activeMonth,countsLoaded]);
 useEffect(()=>{const last=Math.max(0,Math.ceil(totalCount/50)-1);if(countsLoaded&&page>last)setPage(last);},[totalCount,countsLoaded,page]);
 const changeScope=(nextTab:InboxTab,nextMonth='auto')=>{setTab(nextTab);setMonth(nextMonth);setFilter('active');setPage(0);selection.current=null;setSelected(null);setSourceLink(null);};
 useEffect(()=>{let active=true;setAccounts([]);setCodes([]);setSuppliers([]);if(selected?.workspace_id)void Promise.all([supabase.from('accounts').select('*').eq('workspace_id',selected.workspace_id).order('code'),supabase.from('vat_codes').select('*').eq('workspace_id',selected.workspace_id),supabase.from('counterparties').select('*').eq('workspace_id',selected.workspace_id).or('kind.eq.vendor,kind.eq.both').order('company_name',{ascending:true,nullsFirst:false})]).then(([a,v,s])=>{if(!active)return;if(a.error)setError(a.error.message);else setAccounts(a.data||[]);if(v.error)setError(v.error.message);else setCodes(v.data||[]);if(s.error)setError(s.error.message);else setSuppliers((s.data||[])as Counterparty[]);});return()=>{active=false};},[selected?.workspace_id]);
 useEffect(()=>{if(!codes.length)return;setBooking(current=>{if(!current)return current;let changed=false;const lines=current.lines.map(line=>{const code=codes.find(item=>item.id===line.vat_code_id);if(!code||line.tax_rate===code.vat_rate*100)return line;changed=true;return {...line,tax_rate:code.vat_rate*100};});return changed?{...current,lines}:current;});},[codes]);
 useEffect(()=>{
  let active=true;setSourceInfo(null);setTrips([]);
  if(selected?.email_id)void supabase.from('receipt_emails').select('subject,sender').eq('id',selected.email_id).maybeSingle().then(({data})=>{if(active)setSourceInfo(data);});
  if(selected?.workspace_id)void supabase.from('trips').select('id,name,status').eq('workspace_id',selected.workspace_id).order('start_date',{ascending:false}).then(({data,error})=>{if(!active)return;if(error)setError(error.message);else {setTrips(data||[]);if(selected.status==='booked'&&(data||[]).some(t=>t.id===selected.trip_id&&t.status==='draft'))setReason(current=>current||'Receipt edited while trip is open');}});
  return()=>{active=false;};
 },[selected?.id,selected?.workspace_id]);
 useEffect(()=>{
  if(!selected||requiresNonCashReview(selected)||!booking||selected.status==='booked'||!selected.workspace_id||!selected.vendor||!selected.description.trim()||!selected.currency||!selected.gross_amount)return;
  const key=JSON.stringify([selected.id,selected.workspace_id,selected.vendor,selected.currency,selected.gross_amount,selected.description]);
  if(prefillKey.current===key)return;
  if(prefillNotice){setPrefillNotice('');setBooking({...bookingFor(selected),counter_account_id:'',vat_account_id:'',private_account_id:'',nondeductible_account_id:'',fx_rate:0,lines:[{...emptyLine(),gross:Number(selected.gross_amount)}]});return;}
  // Saved or manually selected accounting choices take priority over a template.
  if(booking.counter_account_id||(selected.revision>0&&selected.booking.lines?.some(line=>line.account_id)))return;
  let active=true;
  const version=bookingVersion.current;
  const timer=window.setTimeout(()=>{prefillKey.current=key;void supabase.rpc('receipt_prefill',{p_workspace_id:selected.workspace_id,p_vendor:selected.vendor,p_currency:selected.currency,p_amount:selected.gross_amount,p_description:selected.description}).then(({data,error})=>{
   if(!active||bookingVersion.current!==version||selection.current!==selected.id)return;
   if(error){setError(`Recurring-receipt prefill unavailable: ${error.message}`);return;}
   if(data?.booking&&!requiresNonCashReview(selected)){setBooking(current=>current&&!current.counter_account_id?{...current,...data.booking,...((selected.extraction?.vat_lines as unknown[]|undefined)?.length?{lines:current.lines.map(line=>{const hint=(data.booking.lines as Booking['lines']).find(item=>Math.abs(item.tax_rate-line.tax_rate)<.001);return {...line,account_id:line.account_id||hint?.account_id||'',vat_code_id:line.vat_code_id||hint?.vat_code_id||''};})}:{}),fx_rate:current.fx_rate,duplicate_override_reason:current.duplicate_override_reason}:current);setAccountingOpen(false);setPrefillNotice('Filled from a booked receipt with the same company, supplier, currency, amount and dedication. Check the VAT and business purpose, then book. Date, invoice number and exchange rate stay specific to this receipt.');}
  });},300);
  return()=>{active=false;window.clearTimeout(timer);};
 },[selected?.id,selected?.workspace_id,selected?.vendor,selected?.currency,selected?.gross_amount,selected?.description,booking?.counter_account_id]);
 useEffect(()=>{
  if(!selected?.workspace_id||!selected.currency||!selected.document_date||!booking||booking.fx_rate>0||selected.status==='booked')return;
  let active=true;
  void supabase.rpc('receipt_dated_fx',{p_workspace_id:selected.workspace_id,p_currency:selected.currency,p_date:selected.document_date}).then(({data,error})=>{if(active&&!error&&Number(data)>0)setBooking(current=>current&&current.fx_rate===0?{...current,fx_rate:Number(data)}:current);});
  return()=>{active=false;};
 },[selected?.id,selected?.workspace_id,selected?.currency,selected?.document_date,booking?.fx_rate]);
 useEffect(()=>{
  let active=true;setDedications([]);
  if(selected?.workspace_id&&selected.vendor&&selected.currency&&selected.gross_amount&&selected.status!=='booked')void supabase.rpc('receipt_dedication_choices',{p_workspace_id:selected.workspace_id,p_vendor:selected.vendor,p_currency:selected.currency,p_amount:selected.gross_amount}).then(({data})=>{if(active)setDedications((data||[]).map((item:{description:string})=>item.description));});
  return()=>{active=false;};
 },[selected?.id,selected?.workspace_id,selected?.vendor,selected?.currency,selected?.gross_amount]);
 const nextReceipt=async(currentId:string)=>{
  const mode=filter==='booked'?'booked':'review',index=rows.findIndex(row=>row.id===currentId);
  const next=rows.slice(index+1).find(row=>statusMatches(row.status,mode));if(next){open(next);return;}
  const {data,error}=await queryFor(mode).neq('id',currentId).limit(1);if(error)throw error;
  if(data?.[0])open(data[0]);else {selection.current=null;setSelected(null);setNotice('You have reached the end of this month’s review queue.');}
 };
 const invokeError=async(data:any,error:any)=>{if(data?.error)return String(data.error);try{const body=await error?.context?.json();if(body?.error)return String(body.error);}catch{}return error?.message||'Request could not be completed.';};
 const openSource=async(action:'original'|'email')=>{
  if(!selected)return;const id=selected.id;setSourceLink(null);
  const {data,error}=await supabase.functions.invoke('receipt-source',{body:{id,action}});if(error)throw new Error(await invokeError(data,error));if(!data?.url)throw new Error('No source link returned');
  if(selection.current!==id)return;
  setSourceLink({url:data.url,label:action==='email'?'Open source email now':'Download original now'});setNotice('Your source is ready. Use the link below.');
 };
 const removeReceipt=async()=>{
  if(!selected||!window.confirm('Permanently delete this unbooked receipt and its stored files from Samly? This cannot be undone. The original Outlook email stays untouched.'))return;
  await run(async()=>{const {data,error}=await supabase.functions.invoke('delete-receipt',{body:{id:selected.id,revision:selected.revision}});if(error)throw new Error(await invokeError(data,error));setSelected(null);selection.current=null;setSourceLink(null);setNotice(data.cleanup_pending?'Receipt removed. Stored-file cleanup is pending and will retry automatically.':'Receipt and stored files permanently deleted.');await countQueue();});
 };
 const fieldsForError=(message:string):Record<string,string>=>{
  if(/Document tax treatment and business purpose/i.test(message))return {tax_reason:'Explain the business purpose, tax treatment and any participants.'};
  if(/Select payment, payable or clearing account/i.test(message))return {counter_account_id:'Select the account used to pay, owe or clear this receipt.'};
  if(/Select input VAT account/i.test(message))return {vat_account_id:'Select the input VAT account for the recoverable VAT.'};
  if(/Select private \/ shareholder clearing account/i.test(message))return {private_account_id:'Select the account for the private share.'};
  if(/Select non-deductible business expense account/i.test(message))return {nondeductible_account_id:'Select the account for the non-deductible share.'};
  if(/Invalid booking account/i.test(message))return {allocation_account:'Choose a valid booking account in this company.'};
  if(/Invalid amounts or allocation percentages/i.test(message))return {allocation_values:'Check the highlighted allocation values.'};
  if(/Enter a verified exchange rate/i.test(message))return {fx_rate:'Enter the verified conversion rate from the receipt currency to the company currency.'};
  return {};
 };
 const errorMessage=(e:unknown)=>{
  if(e instanceof Error)return e.message;
  if(e&&typeof e==='object'){
   const value=e as {message?:unknown;details?:unknown;hint?:unknown};
   const parts=[value.message,value.details,value.hint].filter((part):part is string=>typeof part==='string'&&part.trim().length>0);
   if(parts.length)return parts.join(' ');
  }
  return 'The receipt could not be saved. Check the highlighted fields and try again.';
 };
 const allocationErrors=()=>{const errors:Record<string,string>={};for(const line of (booking?.lines||[]).filter(line=>!isUnusedRestaurantLine(line))){if(!Number.isFinite(line.gross)||line.gross<=0||Math.abs(line.gross*100-moneyCents(line.gross))>1e-8)errors.allocation_gross='Enter the positive invoice total. A 0% VAT rate is valid.';if(!Number.isFinite(line.tax)||line.tax<0||line.tax>line.gross||Math.abs(line.tax*100-moneyCents(line.tax))>1e-8)errors.allocation_tax='VAT must be between 0 and the invoice total.';if([line.private_percent,line.deductible_percent,line.vat_recovery_percent].some(value=>!Number.isFinite(value)||value<0||value>100))errors.allocation_percentages='Percentages must be between 0 and 100.';}return errors;};
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await fn();setFieldErrors({});await countQueue();await load();}catch(e){const message=errorMessage(e);setError(message);window.setTimeout(()=>{actionFeedback.current?.scrollIntoView({block:'nearest',behavior:'smooth'});actionFeedback.current?.focus();},0);if(/vendor|date|currency|positive total/i.test(message))setEditDocument(true);setAccountingOpen(true);setFieldErrors({...fieldsForError(message),...(/Invalid amounts or allocation percentages/i.test(message)?allocationErrors():{})});}finally{setBusy(false);setProgress('')}};
 const open=(r:Receipt)=>{setPreviewPopup(false);setEditingBooked(false);setSourceLink(null);bookingVersion.current++;selection.current=r.id;prefillKey.current='';setPrefillNotice('');setAccountingOpen(true);setEditDocument(!r.workspace_id||!r.vendor||!r.document_date||!r.currency||!r.gross_amount);setNotesEnabled(false);setSelected(r);const next=bookingFor(r);if(r.revision===0&&r.confidence?.learned_booking>0&&!(r.extraction?.vat_lines as unknown[]|undefined)?.length){const account=next.lines[0]?.account_id||'';Object.assign(next,bookingFor({...r,booking:{lines:[{...emptyLine(),account_id:account,gross:Number(r.gross_amount||0)}]}}));}const entity=workspaces.find(w=>w.id===r.workspace_id);if(r.revision===0&&entity?.base_currency!==r.currency)next.fx_rate=0;setBooking(next);setReason(r.status==='booked'?'':'Reviewed receipt');setError('');setNotice('');setFieldErrors({});};
 const save=async(book:boolean,andNext=false)=>{if(!selected||!booking)return;if((book||selected.status==='booked')&&!splitEditor.current?.validate())throw new Error('Complete the highlighted subamount.');const posting=(book||selected.status==='booked')?bookingForPosting(booking):booking;const company=workspaces.find(w=>w.id===selected.workspace_id);const payload={...selected,booking:{...posting,fx_rate:company?.base_currency===selected.currency?1:booking.fx_rate}};
 if(selected.status==='booked'){setProgress('Saving receipt correction…');const {error:e}=await supabase.rpc('correct_receipt',{p_id:selected.id,p_revision:selected.revision,p_data:payload,p_reason:reason.trim()||(editingOpenTrip?'Receipt edited while trip is open':'')});if(e)throw e;setNotice(editingOpenTrip?'Receipt changes saved. Previous versions retained.':'Booking corrected. Original and reversal retained.');}
 else{setProgress('Saving receipt details…');const {data:revision,error:e}=await supabase.rpc('save_receipt',{p_id:selected.id,p_revision:selected.revision,p_data:payload,p_reason:reason});if(e)throw e;setSelected({...selected,booking,revision});if(book){setProgress('Posting the accounting entry…');const{error:b}=await supabase.rpc('book_receipt',{p_id:selected.id,p_revision:revision,p_reason:reason});if(b)throw b;}setNotice(book?'Receipt booked. Matching recurring receipts will fill automatically for your review.':'Changes saved.');}if(andNext)await nextReceipt(selected.id);else {selection.current=null;setSelected(null);}void countQueue();};
 const action=async(value:string)=>{if(!selected)return;const {error:e}=await supabase.rpc('receipt_action',{p_id:selected.id,p_revision:selected.revision,p_action:value,p_reason:reason});if(e)throw e;selection.current=null;setSelected(null);void countQueue();};
 const selectSupplier=(supplier:Counterparty|null)=>{
  if(!selected||!booking)return;
  if(supplier&&supplier.workspace_id!==selected.workspace_id)return;
  setSelected({...selected,supplier_id:supplier?.id||null,vendor:supplier?.company_name||supplier?.name||selected.vendor});
  if(supplier&&hasSupplierDefaults(supplier)){
   setPrefillNotice('');
   const defaults=applySupplierDefaults(booking,supplier,selected.workspace_id!,accounts,codes,workspaces.find(item=>item.id===selected.workspace_id)?.country);if(requiresNonCashReview(selected))defaults.counter_account_id=booking.counter_account_id;if((selected.extraction?.vat_lines as unknown[]|undefined)?.length)defaults.lines=defaults.lines.map((line,index)=>({...line,gross:booking.lines[index].gross,tax:booking.lines[index].tax,tax_rate:booking.lines[index].tax_rate,vat_code_id:booking.lines[index].vat_code_id||((line.tax_rate===booking.lines[index].tax_rate)?line.vat_code_id:'')}));writeBooking(defaults);
   setNotice('Supplier defaults filled. All values remain editable; existing split classifications are preserved.');
  }
 };
 const accountSelect=(label:string,key:'counter_account_id'|'vat_account_id'|'private_account_id'|'nondeductible_account_id')=>{const allowed=key==='vat_account_id'?['asset']:key==='nondeductible_account_id'?['expense']:key==='private_account_id'?['asset','liability','equity']:['asset','liability','equity'];return booking&&<Select label={label} error={fieldErrors[key]} value={booking[key]} onChange={e=>{setFieldErrors({});writeBooking({...booking,[key]:e.target.value});}}><option value="">Choose account</option>{accounts.filter(a=>a.workspace_id===selected?.workspace_id&&a.is_active&&allowed.includes(a.type)).map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select>;};
 const linkedTrip=trips.find(trip=>trip.id===selected?.trip_id);
 const tripLocked=!!selected?.trip_id&&(!linkedTrip||linkedTrip.status!=='draft');
 const editingOpenTrip=!!selected?.trip_id&&linkedTrip?.status==='draft';
 const company=workspaces.find(w=>w.id===selected?.workspace_id);
 const needs=booking?receiptRequirements(booking,selected?.currency||null,company?.base_currency):null;
 const missing:string[]=[];
 if(selected&&booking&&(selected.status!=='booked'||editingBooked)){
  if(!company)missing.push('company');if(!selected.vendor)missing.push('supplier');if(!selected.document_date)missing.push('receipt date');if(!selected.currency)missing.push('currency');if(!selected.gross_amount||selected.gross_amount<=0)missing.push('positive total');
  if(!booking.counter_account_id)missing.push('payment account');if(booking.lines.some(line=>!isUnusedRestaurantLine(line)&&!line.account_id))missing.push('expense account');
  if(needs?.exchangeRate&&!(booking.fx_rate>0))missing.push('verified exchange rate');
  if(needs?.inputVat&&!booking.vat_account_id)missing.push('input VAT account');if(needs?.privateUse&&!booking.private_account_id)missing.push('private-share account');if(needs?.nonDeductible&&!booking.nondeductible_account_id)missing.push('non-deductible account');
  if(needs?.explanation&&!booking.tax_reason.trim())missing.push('business purpose and tax treatment');
  if(!splitMatchesTotal(booking.lines,Number(selected.gross_amount)))missing.push('subamounts must equal the receipt total exactly');
  if(booking.lines.length>1&&booking.lines.some(line=>!isUnusedRestaurantLine(line)&&(!line.description.trim()||!line.vat_code_id)))missing.push('description and VAT code for every subamount');
  try{receiptAllocationAmounts(booking);}catch{missing.push('valid Privatanteil and allocation amounts');}
  if(Object.keys(allocationErrors()).length)missing.push('valid allocation amounts');
  if(selected.duplicate_status==='confirmed_duplicate')missing.push('duplicate resolution');
  if(selected.duplicate_status==='possible_duplicate'&&!booking.duplicate_override_reason.trim())missing.push('duplicate explanation');
 }
 const approve=(andNext=false)=>void run(async()=>{
  if(missing.length){splitEditor.current?.validate();throw new Error(`Before booking, complete: ${missing.join('; ')}.`);}
  await save(true,andNext);
 });
 const supplier=suppliers.find(item=>item.id===selected?.supplier_id);
 const qrEvidence=company?.country==='AE'&&selected?.extraction&&typeof selected.extraction.qr_evidence==='object'&&selected.extraction.qr_evidence!==null?selected.extraction.qr_evidence as {uae_vat?:{seller_name?:string;tax_registration_number?:string;invoice_total?:string;vat_total?:string}|null}:null;
 return <div className="w-full space-y-5"><div><h1 className="text-3xl font-bold">Receipt inbox</h1><p className="text-gray-600">Review, book and correct receipts. Original documents and booking history are retained.</p></div>
 <div role="tablist" aria-label="Receipt company" className="flex gap-2 overflow-x-auto border-b pb-3">{([['eu','EU'],['fzco','FZCO'],['lost','LOST AND FOUND']]as const).map(([key,label])=><button key={key} role="tab" aria-selected={tab===key} disabled={busy} onClick={()=>changeScope(key)} className={`shrink-0 whitespace-nowrap min-h-11 rounded-lg px-4 py-2 font-semibold ${tab===key?'bg-blue-600 text-white':'bg-white border text-gray-700'}`}>{label} <span className="text-xs">({countsLoaded?monthCounts.filter(item=>item.inbox_tab===key&&statusMatches(item.status,'active')).reduce((sum,item)=>sum+Number(item.item_count),0):'…'})</span></button>)}</div>
 {delivery.length>0&&<div className="rounded-lg border bg-white p-3 flex flex-wrap items-center justify-between gap-3 text-sm"><div><p>Letzter Abruf / Last sync: {delivery.map(box=>box.last_success?new Date(box.last_success).toLocaleString():'noch nie / never').join(' · ')}</p><p>Letzte eingegangene E-Mail / Latest received email: {lastEmail?new Date(lastEmail).toLocaleString():'—'}</p>{delivery.some(box=>box.last_error||!box.last_success||Date.now()-new Date(box.last_success).getTime()>15*60*1000)&&<p className="text-amber-900">Abruf nicht aktuell / Mail sync needs attention. Automatic sync requires the receipt-sync SQL setup.</p>}</div><Button variant="secondary" disabled={busy} onClick={()=>void run(async()=>{for(const box of delivery){const {data,error}=await supabase.functions.invoke('ingest-receipts',{body:{mailbox_id:box.id}});if(error||data?.error)throw new Error(await invokeError(data,error));}await loadDelivery();setNotice('Postfach geprüft / Mailbox checked. New receipts appear after email reaches the receiving mailbox.');})}>Jetzt abrufen / Check now</Button></div>}

 <div role="tablist" aria-label="Receipt month" className="flex gap-2 overflow-x-auto pb-2"><button role="tab" aria-selected={activeMonth==='all'} disabled={busy} onClick={()=>{setMonth('all');setPage(0);selection.current=null;setSelected(null);}} className={`shrink-0 min-h-11 rounded-lg px-3 text-sm ${activeMonth==='all'?'bg-gray-900 text-white':'bg-white border'}`}>All months</button>{months.map(item=><button key={item.key} role="tab" aria-selected={activeMonth===item.key} disabled={busy} onClick={()=>{setMonth(item.key);setPage(0);selection.current=null;setSelected(null);setSourceLink(null);}} className={`shrink-0 min-h-11 rounded-lg px-3 text-sm ${activeMonth===item.key?'bg-gray-900 text-white':'bg-white border'}`}>{monthLabel(item.key)} <span className="text-xs">({item.count})</span></button>)}</div>
 <div className="flex flex-wrap gap-3 items-end"><a className="rounded-lg bg-blue-600 text-white px-4 py-3" href="/receipt-scanner">Scan receipt</a><Select disabled={busy} label="Show" value={filter} onChange={e=>{setFilter(e.target.value);setMonth('auto');setPage(0);selection.current=null;setSelected(null);}}>{[['active','All receipts'],['review','To review'],['booked','Booked'],['duplicate','Duplicates'],['ignored','Ignored'],['all','Include archived']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select><Button disabled={busy} onClick={()=>void run(async()=>{await countQueue();await load();})}>Refresh</Button></div>
 <p className="text-xs text-gray-600">Months use the receipt date or a clearly identified original email date. Arrival in Samly is never used. Missing or ambiguous dates stay under Undated.</p>
 {tab==='lost'&&<p className="rounded-lg bg-amber-50 p-4 text-amber-950">Unassigned receipts and unsupported or failed items stay here until you resolve them. Assign the company, correct the details, or permanently delete an item that does not belong in your accounts.</p>}
 {error&&<p role="alert" className="bg-red-50 text-red-800 p-3 rounded">{error}</p>}{notice&&<p role="status" className="bg-green-50 text-green-800 p-3">{notice}</p>}
 {!selected?<>
 {rows.some(row=>!row.workspace_id&&['needs_review','failed'].includes(row.status))&&<div className="rounded-lg border p-4 flex flex-wrap gap-3 items-end"><label className="flex gap-2 min-h-11 items-center"><input type="checkbox" checked={batchIds.length>0&&rows.filter(row=>!row.workspace_id&&['needs_review','failed'].includes(row.status)).every(row=>batchIds.includes(row.id))} onChange={e=>setBatchIds(e.target.checked?rows.filter(row=>!row.workspace_id&&['needs_review','failed'].includes(row.status)).map(row=>row.id):[])}/>Select unassigned receipts on this page</label><Select label="Assign selected receipts to" value={batchCompany} onChange={e=>setBatchCompany(e.target.value)}><option value="">Choose company</option>{workspaces.map(w=><option key={w.id} value={w.id}>{w.legal_name}</option>)}</Select><Button disabled={busy||!batchCompany||!batchIds.length} onClick={()=>void run(async()=>{const {data,error}=await supabase.rpc('assign_receipt_company',{p_ids:batchIds,p_workspace_id:batchCompany});if(error)throw error;setNotice(`${data} receipt(s) assigned. Each still needs review before booking.`);void countQueue();})}>Assign company ({batchIds.length})</Button></div>}
 <div className="bg-white border rounded-xl divide-y">{rows.length===0?<p className="p-6">{error?'Could not load receipts.':'No receipts in this view.'}</p>:rows.map(r=><div key={r.id} className="flex items-start">{!r.workspace_id&&['needs_review','failed'].includes(r.status)&&<input aria-label={`Select ${r.vendor||r.filename||'receipt'} for company assignment`} className="m-4 h-5 w-5 shrink-0" type="checkbox" checked={batchIds.includes(r.id)} onChange={e=>setBatchIds(e.target.checked?[...batchIds,r.id]:batchIds.filter(id=>id!==r.id))}/>}<button disabled={busy} onClick={()=>open(r)} className="w-full text-left p-4 hover:bg-gray-50"><div className="flex justify-between gap-4"><strong>{r.vendor||r.filename||'Unidentified receipt'}</strong><span>{r.currency} {r.gross_amount??'—'}</span></div><p className="text-sm text-gray-600">{workspaces.find(w=>w.id===r.workspace_id)?.legal_name||'Company needs review'} · {r.inbox_date?`${r.document_date?'Receipt':'Email'} date: ${r.inbox_date}`:'Undated'} · {r.status==='booked'?'Booked':r.status}</p>{r.status==='booked'?<p className={`text-sm ${r.booking_posted===false?'text-amber-800':'text-green-700'}`}>{r.booking_posted===false?'Accounting entry needs attention.':'Booked — no action needed.'}</p>:<p className="text-sm text-amber-800">{r.failure_reason||r.review_reasons.join(' · ')}</p>}</button></div>)}</div><div className="flex gap-2"><Button disabled={page===0} onClick={()=>setPage(page-1)}>Previous</Button><span className="p-2">Page {page+1} · {totalCount} receipt(s)</span><Button disabled={(page+1)*50>=totalCount} onClick={()=>setPage(page+1)}>Next</Button></div></>:booking&&<div className="overflow-x-auto"><div className="grid min-w-[1100px] grid-cols-[minmax(560px,1fr)_minmax(480px,0.9fr)] gap-5"><div className="bg-white border rounded-xl p-5 space-y-5">
 <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">{selected.status==='booked'&&!editingBooked?'Booked receipt':tripLocked?'Trip receipt':'Edit receipt'}</h2><div className="flex gap-2"><Button disabled={busy} variant="secondary" onClick={()=>void run(()=>nextReceipt(selected.id))}>Next receipt</Button><Button disabled={busy} variant="secondary" onClick={()=>{selection.current=null;setSelected(null);}}>Close</Button></div></div>
 {prefillNotice&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-950">{prefillNotice}</p>}
 <div className="rounded-lg border p-3 space-y-2"><div className="flex flex-wrap gap-2">{(selected.file_path||selected.email_id)&&<Button variant="secondary" onClick={()=>setPreviewPopup(true)}>Original ansehen / Preview original</Button>}{(selected.file_path||selected.email_id)&&<Button variant="secondary" disabled={busy} onClick={()=>void run(()=>openSource('original'))}>Download original</Button>}{selected.email_id&&<Button variant="secondary" disabled={busy} onClick={()=>void run(()=>openSource('email'))}>Open source email</Button>}</div>{sourceInfo&&<p className="text-sm text-gray-600">{sourceInfo.sender} · {sourceInfo.subject}</p>}{selected.status!=='booked'&&selected.failure_reason&&<p className="text-sm text-amber-900">{selected.failure_reason} You can enter the details manually below.</p>}</div>
 {tripLocked&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-950">{linkedTrip?"This trip is closed or submitted. Its receipts and expense summary are locked.":"Loading the trip’s editing status…"}</p>}
 {sourceLink&&<a href={sourceLink.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-blue-600 px-4 py-2 text-white">{sourceLink.label}</a>}
 {selected.status!=='booked'&&!selected.transaction_id&&<Button variant="danger" disabled={busy} onClick={()=>void removeReceipt()}>Delete permanently</Button>}
 {selected.status==='booked'&&!editingBooked?<div className="space-y-4 rounded-lg border p-4"><p className={selected.booking_posted===false?'text-amber-900':'text-green-700'}>{selected.booking_posted===false?'The accounting entry needs attention. This is a booking issue, not an extraction warning.':'Booked and posted. No further routine review is needed.'}</p><dl className="grid sm:grid-cols-2 gap-3 text-sm"><div><dt className="text-gray-500">Company</dt><dd>{company?.legal_name}</dd></div><div><dt className="text-gray-500">Tax jurisdiction</dt><dd>{company?.country==='AT'?'Austria · EUR · Austrian VAT / Vorsteuer':company?.country==='AE'?'UAE · AED':'Company not available'}</dd></div><div><dt className="text-gray-500">Supplier</dt><dd>{selected.vendor}</dd></div><div><dt className="text-gray-500">Receipt date</dt><dd>{selected.document_date}</dd></div><div><dt className="text-gray-500">Total</dt><dd>{selected.gross_amount} {selected.currency}</dd></div><div><dt className="text-gray-500">Dedication</dt><dd>{selected.description}</dd></div></dl><p className="text-sm">Expense account: {booking.lines.map(line=>accounts.find(a=>a.id===line.account_id)?.name||'Saved expense account').join(' / ')}</p>{booking.lines.length>1&&<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">Subamount</th><th className="p-2 text-right">Gross</th><th className="p-2 text-left">VAT classification</th></tr></thead><tbody>{booking.lines.map((line,index)=><tr key={index} className="border-t"><td className="p-2">{line.description||selected.description}</td><td className="p-2 text-right">{Number(line.gross).toFixed(2)} {selected.currency}</td><td className="p-2">{codes.find(code=>code.id===line.vat_code_id)?.name||'Saved classification'}</td></tr>)}</tbody></table></div>}{company?.country==='AT'&&booking.receipt_private_percent!=null&&<p className="text-sm">Receipt-wide Privatanteil: {booking.receipt_private_percent}%</p>}{!tripLocked&&<Button variant="secondary" disabled={busy} onClick={()=>{setEditingBooked(true);setAccountingOpen(true);}}>{editingOpenTrip?'Edit receipt':'Correct booking'}</Button>}</div>:<>
 <fieldset disabled={tripLocked||busy} className="space-y-5">
 <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950"><strong>How to book this receipt</strong><p className="mt-1">1. Check the receipt details. 2. Choose the expense and payment accounts. 3. Confirm VAT and any private or non-deductible share, then book.</p><p className="mt-1">Extra fields appear only when needed. Saving keeps it for later; booking adds it to your accounts.</p></div>
 <details open={editDocument} onToggle={e=>setEditDocument(e.currentTarget.open)} className="border rounded-xl p-4">
 <summary className="cursor-pointer font-semibold min-h-11">1. Receipt details <span className="font-normal text-gray-600">· {selected.vendor||'Supplier missing'} · {selected.document_date||'Date missing'} · {selected.gross_amount??'Total missing'} {selected.currency}</span></summary>
 <div className="space-y-4 pt-3">
 <p className="text-sm text-gray-500">These are the facts printed on the receipt. If they are already correct, continue to accounting below.</p>

 <div className="grid sm:grid-cols-2 gap-4"><Select label="Company" value={selected.workspace_id||''} onChange={e=>{setFieldErrors({});setPrefillNotice('');setSelected({...selected,workspace_id:e.target.value||null,supplier_id:null,trip_id:null});writeBooking({...booking,counter_account_id:'',vat_account_id:'',private_account_id:'',nondeductible_account_id:'',fx_rate:0,receipt_private_percent:null,lines:booking.lines.map(l=>({...l,account_id:'',vat_code_id:'',vat_recovery_percent:0}))});}}><option value="">Choose company</option>{workspaces.map(w=><option key={w.id} value={w.id}>{w.legal_name}</option>)}</Select>
 <Input label="Supplier / merchant" value={selected.vendor||''} onChange={e=>setSelected({...selected,vendor:e.target.value})}/><Input label="Invoice / receipt number (if shown)" value={selected.invoice_number||''} onChange={e=>setSelected({...selected,invoice_number:e.target.value})}/><Input type="date" label="Receipt date" value={selected.document_date||''} onChange={e=>{setSelected({...selected,document_date:e.target.value});writeBooking({...booking,fx_rate:0});}}/><Input label="Currency" value={selected.currency||''} maxLength={3} onChange={e=>{setSelected({...selected,currency:e.target.value.toUpperCase()});writeBooking({...booking,fx_rate:0});}}/><Input label="Receipt total including VAT" type="number" step=".01" value={selected.gross_amount??''} onChange={e=>{const gross=e.target.value===''?null:Number(e.target.value);setFieldErrors({});setSelected({...selected,gross_amount:gross});if(booking.lines.length===1)writeBooking({...booking,lines:[{...booking.lines[0],gross:gross??0}]});}}/></div>
 <details open={!!selected.due_date}><summary className="cursor-pointer text-sm text-blue-700 py-3">Supplier link and due date (optional)</summary><div className="grid sm:grid-cols-2 gap-4"><Select label="Existing supplier" value={selected.supplier_id||''} onChange={e=>selectSupplier(suppliers.find(item=>item.id===e.target.value)||null)}><option value="">No linked supplier</option>{suppliers.map(item=><option key={item.id} value={item.id}>{item.company_name||item.name}</option>)}</Select><Button type="button" variant="secondary" disabled={!selected.workspace_id} onClick={()=>setSupplierDialogFor(selected.id)}>New supplier</Button><Input type="date" label="Due date" value={selected.due_date||''} onChange={e=>setSelected({...selected,due_date:e.target.value})}/></div></details>
 {supplier&&<p className="text-sm text-gray-600">Linked supplier: {supplier.company_name||supplier.name}{supplier.vat_trn?` · Tax number: ${supplier.vat_trn}`:''} · <a className="text-blue-700 underline" href={`/customers/${supplier.id}?return=suppliers`}>Open supplier</a></p>}
 {typeof selected.extraction?.tax_number==='string'&&selected.extraction.tax_number&&<p className="text-sm text-gray-600">Supplier tax number: {selected.extraction.tax_number}</p>}
 {qrEvidence&&<p className="text-sm text-gray-600">QR evidence detected. Compare the extracted values with the saved receipt.</p>}
 </div></details>
 <details open={accountingOpen} onToggle={e=>setAccountingOpen(e.currentTarget.open)} className="space-y-4 border rounded-xl p-4"><summary className="cursor-pointer font-semibold text-lg min-h-11">2. Accounting · {company?.country==='AT'?'Austria · EUR':company?.country==='AE'?'UAE · AED':company?.legal_name||'Choose a company'}</summary>
 <p className="text-sm text-gray-600">The expense account says what you bought. The payment account says where the money came from, or where the amount is still owed.</p>
 {dedications.length>0&&<Select label="Use a previous dedication for this supplier and amount" value="" onChange={e=>{if(e.target.value)setSelected({...selected,description:e.target.value});}}><option value="">Choose a previous dedication</option>{dedications.map(value=><option key={value} value={value}>{value}</option>)}</Select>}
 <Input label="Dedication / what was purchased?" value={selected.description} onChange={e=>setSelected({...selected,description:e.target.value})}/>
 <Select label="Business trip (optional — entirely allocated to this company)" value={selected.trip_id||''} onChange={e=>setSelected({...selected,trip_id:e.target.value||null})}><option value="">Not part of a business trip</option>{trips.filter(t=>t.status==='draft'||t.id===selected.trip_id).map(t=><option key={t.id} value={t.id}>{t.name}{t.status!=='draft'?' (locked)':''}</option>)}</Select>
 {selected.trip_id&&<Select label="Trip expense category" value={selected.trip_expense_category||'other'} onChange={e=>setSelected({...selected,trip_expense_category:e.target.value})}><option value="other">Other business costs</option><option value="accommodation">Hotel / accommodation</option><option value="meals">Meals</option><option value="incidentals">Incidentals</option></Select>}
 {company?.country==='AT'&&<ReceiptPrivateShare booking={booking} onChange={writeBooking}/>}
 <ReceiptSplitEditor key={`${selected.id}-${selected.workspace_id}`} ref={splitEditor} booking={booking} purpose={selected.description} total={Number(selected.gross_amount)} currency={selected.currency} country={company?.country} accounts={accounts.filter(a=>a.workspace_id===selected.workspace_id&&a.is_active)} codes={codes.filter(v=>v.workspace_id===selected.workspace_id)} errors={fieldErrors} onChange={value=>{setFieldErrors({});writeBooking(value);}}/>
 {accountSelect('Paid from / still owed to','counter_account_id')}
 {(needs?.exchangeRate||fieldErrors.fx_rate)&&<div className="rounded-lg border p-3 space-y-2"><Input label={`Exchange rate: 1 ${selected.currency||'receipt currency'} = how many ${company?.base_currency||'company currency'}?`} error={fieldErrors.fx_rate} type="number" min=".000001" step=".000001" value={booking.fx_rate||''} onChange={e=>{setFieldErrors({});writeBooking({...booking,fx_rate:Number(e.target.value)});}}/><p className="text-sm text-gray-500">A stored date-based exchange rate is filled when available; edit it if the actual conversion differs. The receipt stays in {selected.currency}; the accounting amounts are converted to {company?.base_currency}.</p></div>}

 {(needs?.inputVat||needs?.privateUse||needs?.nonDeductible||fieldErrors.vat_account_id||fieldErrors.private_account_id||fieldErrors.nondeductible_account_id)&&<div className="rounded-xl border p-4 space-y-3"><h3 className="font-semibold">Accounts needed for your choices</h3><p className="text-sm text-gray-500">Only the accounts used by this receipt are shown.</p><div className="grid sm:grid-cols-2 gap-3">{(needs?.inputVat||fieldErrors.vat_account_id)&&accountSelect(company?.country==='AT'?'Input VAT account (Vorsteuer)':'Input VAT account','vat_account_id')}{(needs?.privateUse||fieldErrors.private_account_id)&&accountSelect('Account for the private share','private_account_id')}{(needs?.nonDeductible||fieldErrors.nondeductible_account_id)&&accountSelect('Account for the non-deductible business expense','nondeductible_account_id')}</div></div>}
 {(needs?.explanation||booking.tax_reason||notesEnabled||fieldErrors.tax_reason)?<div className="space-y-2"><Input label="Business purpose and tax treatment" error={fieldErrors.tax_reason} value={booking.tax_reason} placeholder="What was it for? Explain any private share or tax restriction." onChange={e=>{setFieldErrors({});writeBooking({...booking,tax_reason:e.target.value});}}/><p className="text-sm text-gray-500">Explain the business reason and your VAT/deductibility choices. For hospitality, include the occasion and participants.</p></div>:<button className="min-h-11 text-sm text-blue-700" onClick={()=>setNotesEnabled(true)}>Add a business-purpose note (optional)</button>}
 </details>
 <div className="border-t pt-4 space-y-4"><h3 className="font-semibold text-lg">3. Review and book</h3>
 <div className="rounded-lg bg-gray-50 p-4 text-sm space-y-2"><p><strong>{company?.legal_name||'Company missing'}</strong> · {selected.vendor||'Supplier missing'} · {selected.document_date||'Date missing'} · {selected.gross_amount??'Amount missing'} {selected.currency}</p><p>{selected.description||'Dedication missing'}</p>{booking.tax_reason&&<p>Business purpose / tax treatment: {booking.tax_reason}</p>}<p>{booking.lines.map(line=>accounts.find(a=>a.id===line.account_id)?.name||'Choose expense account').join(' / ')} · Paid from: {accounts.find(a=>a.id===booking.counter_account_id)?.name||'Choose payment account'}</p><p>{(()=>{try{const amounts=receiptAllocationAmounts(booking);return `VAT to reclaim: ${amounts.reduce((sum,a)=>sum+a.recoverableVat,0).toFixed(2)} · Tax-deductible expense: ${amounts.reduce((sum,a)=>sum+a.deductible,0).toFixed(2)} · Private: ${amounts.reduce((sum,a)=>sum+a.privateAmount,0).toFixed(2)} ${selected.currency||''}`;}catch{return 'Check amounts and allocations';}})()}</p>{selected.trip_id&&<p>Trip: {trips.find(t=>t.id===selected.trip_id)?.name||'Loading…'}</p>}</div>
 <p className="text-sm text-gray-600">Check the breakdown above. VAT recovery starts at the saved value; it is never assumed from the receipt alone.</p>
 {requiresNonCashReview(selected)&&<div className="space-y-2 rounded-xl border border-amber-400 bg-amber-50 p-4"><h3 className="font-semibold">Paid with miles / points</h3><p className="text-sm">Select the appropriate payment, credit or clearing account below. This flag is informational and does not prevent booking.</p><p className="text-sm">{String((selected.extraction?.payment as {evidence?:string})?.evidence||'Non-cash settlement detected.')}</p></div>}
 {selected.duplicate_status==='possible_duplicate'&&<Input label="Why this possible duplicate is a separate expense" value={booking.duplicate_override_reason} onChange={e=>writeBooking({...booking,duplicate_override_reason:e.target.value})}/>}
 {selected.status==='booked'?(editingOpenTrip?<details><summary className="cursor-pointer text-sm text-blue-700 py-3">Change note (optional)</summary><Input label="Change note" value={reason} onChange={e=>setReason(e.target.value)}/></details>:<Input label="Reason for correcting this booking" value={reason} onChange={e=>setReason(e.target.value)}/>):<details><summary className="cursor-pointer text-sm text-blue-700 py-3">Change note and other actions</summary><div className="space-y-3"><Input label="Change note" value={reason} onChange={e=>setReason(e.target.value)}/><div className="flex flex-wrap gap-3"><Button disabled={busy} variant="secondary" onClick={()=>void run(()=>action('duplicate'))}>Mark duplicate</Button><Button disabled={busy} variant="secondary" onClick={()=>void run(()=>action('ignored'))}>Ignore</Button>{selected.extraction?.source!=='mobile_scanner'&&<Button disabled={busy} variant="secondary" onClick={()=>void run(()=>action('retry'))}>Retry extraction</Button>}</div></div></details>}
 <div ref={actionFeedback} tabIndex={-1} className="outline-none space-y-2">{error&&<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}{busy&&<p role="status" aria-live="polite" className="rounded-lg bg-blue-50 p-3 text-blue-900">{progress||'Working…'}</p>}</div>
 {missing.length>0&&<p role="status" className="text-sm text-amber-900">Still needed: {missing.join(', ')}.</p>}
 <div className="flex flex-wrap gap-3">{selected.status!=='booked'&&<Button disabled={busy} variant="secondary" onClick={()=>void run(()=>save(false))}>Save for later</Button>}<Button type="button" disabled={busy} onClick={()=>approve()}>{busy?(progress||'Working…'):selected.status==='booked'?(editingOpenTrip?'Save receipt changes':'Correct booking (reverse and replace)'):'Approve and book'}</Button>{selected.status!=='booked'&&<Button type="button" disabled={busy} onClick={()=>approve(true)}>Book and next</Button>}</div>
 </div>
 </fieldset></>
 }
 </div><ReceiptOriginalPreview key={selected.id} receipt={selected} expanded={previewPopup} onClose={()=>setPreviewPopup(false)}/></div></div>}
 {selected?.workspace_id&&supplierDialogFor===selected.id&&<SupplierDialog workspaceId={selected.workspace_id||undefined} accounts={accounts.filter(item=>item.workspace_id===selected.workspace_id)} codes={codes.filter(item=>item.workspace_id===selected.workspace_id)} name={selected.vendor||''} onClose={()=>setSupplierDialogFor(null)} onSaved={supplier=>{if(selection.current!==selected.id||supplier.workspace_id!==selected.workspace_id)return;setSuppliers(current=>[...current.filter(item=>item.id!==supplier.id),supplier]);selectSupplier(supplier);setSupplierDialogFor(null);}}/>}
 </div>;
}
