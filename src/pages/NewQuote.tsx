import {RememberBuyer} from '../features/einvoicing/RememberBuyer';
import {BuyerFields} from '../features/einvoicing/BuyerFields';
import {invoiceDefaults} from '../features/einvoicing/defaults';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../lib/supabase';
import { ProductService } from '../lib/types';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';
import {hasInvoiceLineValue,invoiceLineAmounts} from '../features/einvoicing/invoiceMath';
import type {Row} from '../features/einvoicing/core';
import {InvoiceDetailsFields} from '../features/einvoicing/InvoiceDetailsFields';
import {record,remapLineMetadata} from '../features/einvoicing/details';
import { PriorInvoicePicker, issuedInvoiceStatuses, type PriorInvoice } from '../components/PriorInvoicePicker';
import { CustomerPicker } from '../components/CustomerPicker';

type Line={product_service_id:string;description:string;quantity:number;unit:string;unit_price:number;vat_code_id:string;vat_rate:number;revenue_account_id:string;tax_reason?:string;tax_reason_code?:string;metadata?:Row;discount_percent?:number;deductionInvoiceId?:string};
type Template={id:string;name:string;language_code:string;is_default:boolean};

export function NewQuote(){
  const{workspaceId,workspace,vatCodes,refetchReferenceData}=useApp();const params=new URLSearchParams(window.location.search);const documentType=params.get('type')==='invoice'?'invoice':'quote';const draftId=params.get('draft');const noun=documentType==='invoice'?'invoice':'quote';
  const creditDraft = params.get('type') === 'credit_note';
  useEffect(() => {
    if (!creditDraft) return;
    window.history.replaceState({},'',draftId ? `/sales-documents/${draftId}` : '/sales-documents');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, [creditDraft,draftId]);
  const saveInFlight=useRef(false);
  const [saving,setSaving]=useState(false);
  const [showPriorInvoices,setShowPriorInvoices]=useState(false);
  const [draftLoaded,setDraftLoaded]=useState(!draftId);
  const [readinessFindings,setReadinessFindings]=useState<Array<{field:string;message:string}>>([]);
  const [workingDraftId,setWorkingDraftId]=useState<string|null>(draftId);
  const [invoiceMeta,setInvoiceMeta]=useState<Row>({buyer_reference:'',purchase_order:'',supply_date:'',payment_means:'',transaction_type:'',exchange_rate:'',lines:{}});
  const [customerAddress,setCustomerAddress]=useState<Row>({});
  const [defaultsLoading,setDefaultsLoading]=useState(false);
  const [eiSettings,setEiSettings]=useState<Row|null>(null);
  const aeInvoice=documentType==='invoice'&&workspace?.country==='AE';
  const nonVat=workspace?.country==='AE'&&eiSettings?.vat_status==='not_registered';
  const[issueDate,setIssueDate]=useState(new Date().toISOString().slice(0,10));
  const[items,setItems]=useState<ProductService[]>([]);const[templates,setTemplates]=useState<Template[]>([]);const[templateId,setTemplateId]=useState('');const[customer,setCustomer]=useState('');const[valid,setValid]=useState('');const[currency,setCurrency]=useState('');const[headerText,setHeaderText]=useState('');const[serviceDate,setServiceDate]=useState('');const[paymentTerms,setPaymentTerms]=useState('');const[lines,setLines]=useState<Line[]>([]);const[msg,setMsg]=useState('');
  useEffect(()=>{setShowPriorInvoices(false);setWorkingDraftId(draftId);setDraftLoaded(!draftId);setIssueDate(new Date().toISOString().slice(0,10));setInvoiceMeta({buyer_reference:'',purchase_order:'',supply_date:'',payment_means:'',transaction_type:'',exchange_rate:'',lines:{}});setLines([]);setCustomer('');setReadinessFindings([]);setMsg('');},[workspaceId,documentType,draftId]);
  useEffect(()=>{let active=true;setEiSettings(null);if(workspaceId&&workspace?.country==='AE')void supabase.from('einvoice_settings').select('*').eq('workspace_id',workspaceId).maybeSingle().then(({data})=>{if(active)setEiSettings(data);});return()=>{active=false;};},[workspaceId,workspace?.country]);
  useEffect(()=>{setValid(new Date(Date.now()+14*86400000).toISOString().slice(0,10));setCurrency(workspace?.base_currency||'EUR');const newCustomer=sessionStorage.getItem('sales-new-customer-id');if(newCustomer){sessionStorage.removeItem('sales-new-customer-id');setCustomer(newCustomer);void refetchReferenceData()}if(!workspaceId)return;void supabase.from('products_services').select('*').eq('workspace_id',workspaceId).eq('is_active',true).then(({data})=>setItems((data||[])as ProductService[]));void supabase.from('document_templates').select('id,name,language_code,is_default').eq('workspace_id',workspaceId).eq('document_type',documentType).order('name').then(({data})=>{const rows=(data||[])as Template[];setTemplates(rows);setTemplateId(rows.find(x=>x.is_default)?.id||rows[0]?.id||'')})},[workspaceId,documentType]);
  useEffect(()=>{if(!workspaceId||!draftId||creditDraft)return;void(async()=>{setMsg('Loading draft…');const{data,error}=await supabase.from('sales_documents').select('*').eq('id',draftId).eq('workspace_id',workspaceId).eq('status','draft').eq('document_type',documentType).maybeSingle();if(error||!data)return setMsg(error?.message||'Draft not found');const result=await supabase.from('sales_document_lines').select('*').eq('document_id',draftId).order('line_no');if(result.error)return setMsg(result.error.message);setCustomer(data.customer_id);setIssueDate(data.issue_date);setValid((documentType==='quote'?data.valid_until:data.due_date)||'');setCurrency(data.currency);setHeaderText(data.header_text||'');setServiceDate(data.service_date||'');setTemplateId(data.template_id||'');setPaymentTerms(data.terms_text||'');setLines((result.data||[]).map((l:any)=>({product_service_id:l.product_service_id||'',description:l.description,deductionInvoiceId:l.deduction_invoice_id||undefined,discount_percent:Number(l.discount_percent||0),quantity:Number(l.quantity),unit:l.unit,unit_price:Number(l.unit_price),vat_code_id:l.vat_code_id||'',vat_rate:Number(l.vat_rate),revenue_account_id:l.revenue_account_id||''})));if(workspace?.country==='AE'){const {data:meta,error:metaError}=await supabase.from('einvoice_document_metadata').select('*').eq('document_id',draftId).maybeSingle();if(metaError){setMsg('Could not load electronic invoice details. Reload before saving this draft.');return;}setInvoiceMeta(meta||{buyer_reference:'',purchase_order:'',supply_date:'',payment_means:'',transaction_type:'',exchange_rate:'',lines:{}});setLines(current=>current.map((line,i)=>({...line,metadata:record(meta?.lines?.[result.data?.[i]?.id]),tax_reason:meta?.lines?.[result.data?.[i]?.id]?.tax_reason||'',tax_reason_code:meta?.lines?.[result.data?.[i]?.id]?.tax_reason_code||''})));}setDraftLoaded(true);setMsg('Draft loaded.')})()},[workspaceId,draftId]);
  useEffect(() => {
    if (!customer || !workspaceId || (draftId&&!draftLoaded)) return;
    let active=true;setDefaultsLoading(true);
    void (async()=>{
      const c=await supabase.from('counterparties').select('*').eq('id',customer).eq('workspace_id',workspaceId).maybeSingle();
      if(!active)return;
      if(c.error||!c.data){setDefaultsLoading(false);setMsg('Could not load customer defaults. Please reload before issuing.');return;}
      setCustomerAddress(c.data);if(!draftId)setPaymentTerms(c.data.default_payment_terms||'');
      if(!aeInvoice){setDefaultsLoading(false);return;}
      const last=await supabase.from('sales_documents').select('einvoice_data_snapshot').eq('workspace_id',workspaceId).eq('customer_id',customer).eq('document_type','invoice').not('einvoice_data_snapshot','is',null).not('status','in','(draft,void)').order('issue_date',{ascending:false}).order('issued_at',{ascending:false}).limit(1).maybeSingle();
      if(!active)return;
      setInvoiceMeta(current=>invoiceDefaults(c.data,current,record(last.data?.einvoice_data_snapshot?.metadata)));setDefaultsLoading(false);
    })();
    return()=>{active=false;};
  },[aeInvoice,customer,draftId,draftLoaded,workspaceId]);
  const changeCustomer=(value:string)=>{if(value!==customer){setCustomerAddress({});setDefaultsLoading(!!value);setInvoiceMeta(current=>({...current,buyer:{},payment_means:'',buyer_reference:'',purchase_order:'',details:{}}));}setCustomer(value);};
  const add=()=>setLines([...lines,{product_service_id:'',description:'',quantity:1,unit:'each',unit_price:0,vat_code_id:'',vat_rate:0,revenue_account_id:''}]);
  const addDeduction = () => setLines(current => [...current, {
    product_service_id: '',
    description: 'Less: previously invoiced',
    quantity: -1,
    unit: 'each',
    unit_price: 0,
    vat_code_id: '',
    vat_rate: 0,
    revenue_account_id: '',
  }]);
  const addPriorInvoice = async (invoice: PriorInvoice) => {
    const source = await supabase.from('sales_documents')
      .select('document_number,issue_date,subtotal,tax_total,total,einvoice_data_snapshot')
      .eq('id',invoice.id).eq('workspace_id',workspaceId!).eq('customer_id',customer)
      .eq('currency',currency).eq('document_type','invoice').lte('issue_date',issueDate)
      .in('status',issuedInvoiceStatuses).gt('total',0).maybeSingle();
    if (source.error || !source.data?.document_number) throw new Error('This invoice is no longer available for deduction.');
    const original = source.data;
    const [originalLines, fallbackMetadata] = await Promise.all([
      supabase.from('sales_document_lines')
        .select('id,description,quantity,unit,unit_price,discount_percent,vat_code_id,vat_rate,net_amount,vat_amount,gross_amount,revenue_account_id')
        .eq('document_id',invoice.id).eq('workspace_id',workspaceId!).order('line_no'),
      aeInvoice && !original.einvoice_data_snapshot?.metadata
        ? supabase.from('einvoice_document_metadata').select('lines').eq('document_id',invoice.id).maybeSingle()
        : Promise.resolve({data:null,error:null}),
    ]);
    if (originalLines.error || fallbackMetadata.error || !originalLines.data?.length) throw new Error('Could not load the original invoice lines.');
    const metadata = record(original.einvoice_data_snapshot?.metadata?.lines ?? fallbackMetadata.data?.lines);
    const cents = (amount: unknown) => Math.round(Number(amount)*100);
    const totals = {net:0,tax:0,gross:0};
    const deductionLines: Line[] = originalLines.data.filter(hasInvoiceLineValue).map(line => {
      const quantity = -Number(line.quantity);
      const unitPrice = Number(line.unit_price);
      const vatRate = Number(line.vat_rate);
      if (nonVat && vatRate !== 0) throw new Error('This invoice charged VAT. Review its tax treatment before deducting it.');
      const discount = Number(line.discount_percent || 0);
      const amounts = invoiceLineAmounts(quantity,unitPrice,vatRate,discount);
      if (cents(amounts.net)!==-cents(line.net_amount) || cents(amounts.tax)!==-cents(line.vat_amount) || cents(amounts.gross)!==-cents(line.gross_amount)) {
        throw new Error('The original amounts cannot be reproduced exactly. Review the invoice before entering a manual deduction.');
      }
      totals.net += cents(amounts.net);
      totals.tax += cents(amounts.tax);
      totals.gross += cents(amounts.gross);
      const lineMetadata = record(metadata[line.id]);
      return {
        deductionInvoiceId:invoice.id, product_service_id:'',
        description:`Less: invoice ${original.document_number} (${original.issue_date}) — ${line.description}`,
        quantity, unit:line.unit, unit_price:unitPrice, discount_percent:discount,
        vat_code_id:line.vat_code_id||'', vat_rate:vatRate, revenue_account_id:line.revenue_account_id||'',
        metadata:lineMetadata, tax_reason:String(lineMetadata.tax_reason||''), tax_reason_code:String(lineMetadata.tax_reason_code||''),
      };
    });
    if (totals.net!==-cents(original.subtotal) || totals.tax!==-cents(original.tax_total) || totals.gross!==-cents(original.total)) {
      throw new Error('The original lines do not match the invoice total. Review the invoice before entering a manual deduction.');
    }
    setLines(current => current.some(line=>line.deductionInvoiceId===invoice.id) ? current : [...current,...deductionLines]);
    setShowPriorInvoices(false);
  };
  const hasLinkedDeductions = lines.some(line => line.deductionInvoiceId);
  const choose=(i:number,id:string)=>{const item=items.find(x=>x.id===id);if(!item)return;const vat=vatCodes.find(x=>x.id===item.vat_code_id);const copy=[...lines];copy[i]={product_service_id:id,description:item.description||item.name,quantity:copy[i].quantity<0?-1:1,unit:item.unit,unit_price:Number(item.unit_price),vat_code_id:nonVat?'':item.vat_code_id||'',vat_rate:nonVat?0:Number(vat?.vat_rate||0),revenue_account_id:item.revenue_account_id||''};setLines(copy)};
  useEffect(()=>{if(nonVat)setLines(current=>current.map(line=>line.deductionInvoiceId ? line : {...line,vat_code_id:'',vat_rate:0}));},[nonVat,lines.length]);
  const totals=useMemo(()=>{try{return lines.reduce((a,l)=>{const amounts=invoiceLineAmounts(l.quantity,l.unit_price,l.vat_rate,l.discount_percent||0);return {net:Math.round((a.net+amounts.net)*100)/100,tax:Math.round((a.tax+amounts.tax)*100)/100,error:''};},{net:0,tax:0,error:''});}catch(error){return {net:0,tax:0,error:(error as Error).message};}},[lines]);const go=(path:string)=>{window.history.pushState({},'',path);window.dispatchEvent(new PopStateEvent('popstate'))};
  const save=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    if(creditDraft||saveInFlight.current||!draftLoaded)return;
    const shouldIssue=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null)?.value==='issue';
    setReadinessFindings([]);
    if(totals.error)return setMsg(totals.error);
    if(shouldIssue && documentType==='invoice' && totals.net+totals.tax<=0)return setMsg('The amount due must be greater than zero to issue an invoice.');
    if(!workspaceId||!workspace||!customer||!lines.length)return setMsg('Choose a customer and add at least one line.');
    saveInFlight.current=true;setSaving(true);
    setMsg(shouldIssue?`Saving and issuing ${noun}…`:'Saving draft…');
    try{
      const values={workspace_id:workspaceId,document_type:documentType,customer_id:customer,template_id:templateId||null,issue_date:issueDate,valid_until:documentType==='quote'?valid:null,due_date:documentType==='invoice'?valid:null,service_date:documentType==='invoice'?serviceDate.trim()||null:null,currency,status:'draft',header_text:headerText.trim()||null,terms_text:paymentTerms.trim()||null,subtotal:totals.net,tax_total:totals.tax,total:Math.round((totals.net+totals.tax)*100)/100};
      let docId=workingDraftId;
      if(docId){
        const updated=await supabase.from('sales_documents').update(values).eq('id',docId).eq('workspace_id',workspaceId).eq('status','draft').select('id').single();
        if(updated.error)throw updated.error;
        const cleared=await supabase.from('sales_document_lines').delete().eq('document_id',docId).eq('workspace_id',workspaceId);if(cleared.error)throw cleared.error;
      }else{
        const created=await supabase.from('sales_documents').insert(values).select('id').single();if(created.error||!created.data)throw created.error||new Error(`Could not save ${noun}`);
        docId=created.data.id;setWorkingDraftId(docId);
      }
      const payload=lines.map((line,i)=>{const amounts=invoiceLineAmounts(line.quantity,line.unit_price,line.vat_rate,line.discount_percent||0);return {workspace_id:workspaceId,document_id:docId,line_no:i+1,product_service_id:line.product_service_id||null,description:line.description,quantity:line.quantity,unit:line.unit,unit_price:line.unit_price,vat_code_id:line.vat_code_id||null,vat_rate:line.vat_rate,revenue_account_id:line.revenue_account_id||null,net_amount:amounts.net,vat_amount:amounts.tax,gross_amount:amounts.gross,discount_percent:line.discount_percent||0,deduction_invoice_id:line.deductionInvoiceId||null};});
      const inserted=await supabase.from('sales_document_lines').insert(payload).select('id,line_no');if(inserted.error)throw inserted.error;
      if(aeInvoice){
        const metadata={...invoiceMeta,lines:remapLineMetadata(lines,inserted.data||[])};
        const saved=await supabase.rpc('save_einvoice_metadata',{p_document_id:docId,p_metadata:metadata});if(saved.error)throw saved.error;
      }
      if(shouldIssue){
        if(aeInvoice){const check=await supabase.rpc('einvoice_issue_readiness',{p_document_id:docId});if(check.error)throw check.error;if(check.data.required&&!check.data.ready){setReadinessFindings(check.data.findings||[]);setMsg('Draft saved. Complete the items below before issuing.');return;}}
        const issued=await supabase.rpc('issue_sales_document',{p_document_id:docId});if(issued.error)throw issued.error;
        go(`/sales-documents/${docId}?compose=1`);
      }else go('/sales-documents');
    }catch(error){setMsg((error as {message?:string})?.message||'Could not save the draft.');}
    finally{saveInFlight.current=false;setSaving(false);}
  };
  if (creditDraft) return null;
  return <div className="max-w-6xl"><button type="button" className="text-sm text-blue-600 mb-4" onClick={()=>go('/sales-documents')}>← Back</button><h1 className="text-3xl font-bold">{draftId?'Edit draft':'New'} {noun}</h1><p className="text-gray-600 mt-1 mb-6">Create a {documentType==='quote'?'cost estimate':'customer invoice'} for {workspace?.legal_name}.</p><form onSubmit={save} className="space-y-5"><div className="bg-white border rounded-xl p-4 sm:p-5 grid md:grid-cols-2 gap-4">{workspaceId&&<CustomerPicker workspaceId={workspaceId} value={customer} onChange={id=>{if(hasLinkedDeductions&&id!==customer){setMsg('Remove the linked deductions before changing the customer.');return;}changeCustomer(id);}}/>}<Input type="date" label="Issue date" value={issueDate} onChange={e=>setIssueDate(e.target.value)}/><Input type="date" label={documentType==='quote'?'Valid until':'Due date'} value={valid} onChange={e=>setValid(e.target.value)}/><Select required disabled={hasLinkedDeductions} label="Currency" value={currency} onChange={e=>setCurrency(e.target.value)}>{['EUR','USD','AED','GBP','CHF'].map(code=><option key={code} value={code}>{code}</option>)}</Select><Select label="Document layout" value={templateId} onChange={e=>setTemplateId(e.target.value)}><option value="">Company default</option>{templates.map(x=><option key={x.id} value={x.id}>{x.name} · {x.language_code.toUpperCase()}{x.is_default?' (default)':''}</option>)}</Select><Input label="Document header / purchase order" value={headerText} onChange={e=>setHeaderText(e.target.value)} placeholder="For example: Purchase Order PO-1234"/>{documentType==='invoice'&&<Input label={aeInvoice?'Service period / description (optional)':'Service date'} value={serviceDate} onChange={e=>setServiceDate(e.target.value)} placeholder="Free text, e.g. August 2026 or 1–15 August 2026"/>}<div><label className="mb-1 block text-sm font-medium text-gray-700">Payment terms</label><textarea rows={3} value={paymentTerms} onChange={e=>setPaymentTerms(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Customer-specific payment terms"/></div></div>
  {aeInvoice&&<section className="bg-white border rounded-xl p-4 sm:p-5 space-y-4"><h2 className="font-semibold">UAE invoice details</h2><p className="text-sm text-gray-600">New invoices must have complete e-invoicing data before they can be issued. Company and customer details are reused; drafts can remain incomplete. This is a data check, not confirmation of Docflow delivery.</p><p className="text-sm"><a className="text-blue-700 underline" href="/company-profile">Company credentials</a> · {customer&&<a className="text-blue-700 underline" href={`/customers/${customer}`}>Customer electronic-invoice details</a>} · <a className="text-blue-700 underline" href="/company-banks">Company bank details</a></p>{nonVat&&<p className="rounded-lg bg-blue-50 p-3 text-sm">Not VAT registered — use commercial invoices without charging VAT.</p>}<div className="grid sm:grid-cols-2 gap-4"><Input type="date" label="Exact supply date" aria-label="Exact supply date" value={String(invoiceMeta.supply_date||'')} onChange={e=>setInvoiceMeta({...invoiceMeta,supply_date:e.target.value})}/><Select label="Payment method" aria-label="Payment method" value={String(invoiceMeta.payment_means||'')} onChange={e=>setInvoiceMeta({...invoiceMeta,payment_means:e.target.value})}><option value="">Choose payment method</option><option value="30">Bank transfer — company default account</option><option value="10">Cash</option><option value="54">Credit card</option><option value="55">Debit card</option><option value="49">Direct debit</option><option value="68">Online payment service</option></Select><Input label="Buyer routing reference" value={String(invoiceMeta.buyer_reference||'')} onChange={e=>setInvoiceMeta({...invoiceMeta,buyer_reference:e.target.value})}/><Input label="Customer PO number (if supplied)" value={String(invoiceMeta.purchase_order||'')} onChange={e=>setInvoiceMeta({...invoiceMeta,purchase_order:e.target.value})}/><Select label="Transaction scenario" aria-label="Transaction scenario" value={String(invoiceMeta.transaction_type||'')} onChange={e=>setInvoiceMeta({...invoiceMeta,transaction_type:e.target.value})}><option value="">Confirm scenario</option><option value="00000000">Ordinary UAE supply</option><option value="00000001">Export</option><option value="10000000">Free-zone supply</option><option value="10000001">Free-zone supply and export</option><option value="00001000">Continuous supply</option><option value="00000010">E-commerce supply</option></Select>{currency!=='AED'&&<Input type="number" min="0.000001" step="0.000001" label={`Exchange rate: 1 ${currency} in AED`} value={String(invoiceMeta.exchange_rate||'')} onChange={e=>setInvoiceMeta({...invoiceMeta,exchange_rate:e.target.value})}/>}</div><fieldset disabled={defaultsLoading} className="border rounded-lg p-4 space-y-3"><legend>Customer electronic invoice details</legend><p className="text-sm text-gray-600">Filled from this customer’s saved profile and previous issued invoice. Changes here apply to this invoice.</p><BuyerFields vatNumber={customerAddress.vat_trn} buyer={record(invoiceMeta.buyer)} onChange={buyer=>setInvoiceMeta({...invoiceMeta,buyer})}/>{defaultsLoading?<p>Loading customer defaults…</p>:workspaceId&&customer&&<RememberBuyer key={customer} customerId={customer} workspaceId={workspaceId} buyer={record(invoiceMeta.buyer)}/>}</fieldset><InvoiceDetailsFields metadata={invoiceMeta} onChange={setInvoiceMeta} customerAddress={customerAddress}/><p className="text-xs text-gray-500">Use the buyer’s routing reference or PO number; a purchase-order system is not needed. Choose the scenario that actually applies rather than assuming it from the company’s location.</p></section>}
  <div className="bg-white border rounded-xl overflow-hidden"><div className="p-4 flex justify-between"><h2 className="font-semibold">Line items</h2><div className="flex flex-wrap justify-end gap-2">
    {documentType==='invoice'&&<Button type="button" size="sm" variant="secondary" disabled={saving||!draftLoaded||defaultsLoading} onClick={()=>{if(!customer){setMsg('Select a customer before looking up an earlier invoice.');return;}setMsg('');setShowPriorInvoices(true);}}>Deduct previous invoice</Button>}
    <Button type="button" size="sm" onClick={add}><Plus className="w-4 h-4 mr-1"/>Add line</Button>
  </div></div>{lines.map((l,i)=><fieldset key={i} className="min-w-0 border-t p-4 grid md:grid-cols-12 gap-3 items-end"><div className={aeInvoice?'md:col-span-2':'md:col-span-3'}><Select disabled={!!l.deductionInvoiceId} label="Item" value={l.product_service_id} onChange={e=>choose(i,e.target.value)}><option value="">Choose item</option>{items.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</Select></div><div className={aeInvoice?'md:col-span-3':'md:col-span-4'}><Input readOnly={!!l.deductionInvoiceId} label="Description" value={l.description} onChange={e=>{const c=[...lines];c[i].description=e.target.value;setLines(c)}}/></div>{aeInvoice&&<div className="md:col-span-2"><Select disabled={!!l.deductionInvoiceId} label="Unit" value={l.unit} onChange={e=>{const c=[...lines];c[i].unit=e.target.value;setLines(c);}}><option value="each">Each</option><option value="hour">Hours</option><option value="day">Days</option><option value="kg">Kilograms</option>{!['each','hour','day','kg'].includes(l.unit)&&<option value={l.unit}>{l.unit}</option>}</Select></div>}<div className="md:col-span-2"><Input type="number" step="0.0001" readOnly={!!l.deductionInvoiceId} label="Quantity" value={l.quantity} onChange={e=>{const c=[...lines];c[i].quantity=Number(e.target.value);setLines(c)}}/></div><div className="md:col-span-2"><Input type="number" step="0.01" readOnly={!!l.deductionInvoiceId} label="Unit price" value={l.unit_price} onChange={e=>{const c=[...lines];c[i].unit_price=Number(e.target.value);setLines(c)}}/></div><div className="md:col-span-2"><Input type="number" min="0" max="100" step="0.0001" readOnly={!!l.deductionInvoiceId} label="Discount %" value={l.discount_percent||0} onChange={e=>{const c=[...lines];c[i]={...l,discount_percent:Number(e.target.value)};setLines(c);}}/></div>{aeInvoice&&!nonVat&&<div className="md:col-span-6"><Select disabled={!!l.deductionInvoiceId} label="VAT treatment" value={l.vat_code_id} onChange={e=>{const code=vatCodes.find(v=>v.id===e.target.value);const c=[...lines];c[i]={...l,vat_code_id:e.target.value,vat_rate:Number(code?.vat_rate||0)};setLines(c);}}><option value="">Choose VAT code</option>{vatCodes.filter(v=>v.applies_to!=='purchases').map(v=><option key={v.id} value={v.id}>{v.code} · {v.name}</option>)}</Select></div>}{aeInvoice&&!nonVat&&vatCodes.find(v=>v.id===l.vat_code_id)?.category!=='standard'&&<><div className="md:col-span-6"><Input label="Tax treatment reason" value={l.tax_reason||''} onChange={e=>{const c=[...lines];c[i]={...l,tax_reason:e.target.value};setLines(c);}}/></div>{vatCodes.find(v=>v.id===l.vat_code_id)?.category==='exempt'&&<div className="md:col-span-6"><Input label="Provider exemption code" value={l.tax_reason_code||''} onChange={e=>{const c=[...lines];c[i]={...l,tax_reason_code:e.target.value};setLines(c);}}/></div>}</>}<button type="button" aria-label={l.deductionInvoiceId?'Remove this invoice deduction':'Remove line'} onClick={()=>setLines(current=>current.filter((line,x)=>l.deductionInvoiceId?line.deductionInvoiceId!==l.deductionInvoiceId:x!==i))} className="p-2 text-red-600"><Trash2 className="w-5 h-5"/></button></fieldset>)}{lines.some(line=>line.quantity<0&&!line.deductionInvoiceId)&&<p className="px-4 py-2 text-sm text-gray-600">Add the earlier invoice number to the deduction description. Enter the amount before tax as a positive unit price and use the original VAT treatment.</p>}{!lines.length&&<p className="p-8 border-t text-center text-gray-500">Add a product or service.</p>}<div className="border-t bg-gray-50 p-4 text-right"><p>Subtotal: {currency} {totals.net.toFixed(2)}</p><p>Tax: {currency} {totals.tax.toFixed(2)}</p><p className="text-lg font-bold mt-1">Total: {currency} {(totals.net+totals.tax).toFixed(2)}</p></div></div>{msg&&<p role="status" className="text-sm text-amber-700">{msg}</p>}{readinessFindings.length>0&&<ul className="rounded-lg bg-amber-50 p-4 pl-8 list-disc text-sm text-amber-950 space-y-2">{readinessFindings.map(f=><li key={f.field}>{f.message}</li>)}</ul>}<div className="flex flex-wrap justify-end gap-2"><Button type="submit" disabled={saving||!draftLoaded||defaultsLoading} variant="secondary" value="draft">{draftId?'Update':'Save'} draft {noun}</Button><Button type="submit" disabled={saving||!draftLoaded||defaultsLoading} value="issue">Save, issue &amp; compose email</Button></div><p className="text-right text-xs text-gray-500">Issuing assigns the official number. The email is not sent until you confirm it in the next window.</p></form>
    {showPriorInvoices&&workspaceId&&customer&&<PriorInvoicePicker
      workspaceId={workspaceId} customerId={customer} currency={currency} issueDate={issueDate}
      excludedIds={lines.flatMap(line=>line.deductionInvoiceId?[line.deductionInvoiceId]:[])}
      onClose={()=>setShowPriorInvoices(false)} onSelect={addPriorInvoice}
      onManual={()=>{addDeduction();setShowPriorInvoices(false);}}/>}
  </div>;
}
