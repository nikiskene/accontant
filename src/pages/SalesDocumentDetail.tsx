import {creditReasons,record} from '../features/einvoicing/details';
import {InvoiceReadiness} from '../features/einvoicing/InvoiceReadiness';
import { useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../lib/supabase';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Select } from '../components/Select';
import { Modal } from '../components/Modal';
import { loadDocumentLogo } from '../utils/documentLogo';
import { createSalesDocumentPdf, pdfBase64, type SalesPdfTemplate } from '../utils/salesDocumentPdf';

type Doc={id:string;workspace_id:string;template_id:string|null;document_type:string;document_number:string|null;issue_date:string;due_date:string|null;service_date:string|null;status:string;currency:string;subtotal:number;tax_total:number;total:number;amount_paid:number;header_text:string|null;terms_text:string|null;correction_pending_resend:boolean;revision_number:number;issuer_snapshot:any;customer_snapshot:any;customer:any;einvoice_data_required?:boolean;einvoice_data_snapshot?:any;einvoice_metadata?:any;bank_snapshot?:any};
type Line={id:string;description:string;quantity:number;unit:string;unit_price:number;net_amount:number;vat_amount:number;gross_amount:number};

export function SalesDocumentDetail({id}:{id:string}) {
  const {workspace}=useApp();
  const [doc,setDoc]=useState<Doc|null>(null);
  const [lines,setLines]=useState<Line[]>([]);
  const [addressCorrection,setAddressCorrection]=useState<'address'|'name'|null>(null);
  const [sameEntity,setSameEntity]=useState(false);
  const [pdfOnly,setPdfOnly]=useState(false);
  const [addressBusy,setAddressBusy]=useState(false);
  const [msg,setMsg]=useState('');
  const [fraction,setFraction]=useState('50');
  const [sending,setSending]=useState(false);
  const [fullCreditOpen,setFullCreditOpen]=useState(new URLSearchParams(window.location.search).get('credit')==='1');
  const [creditBusy,setCreditBusy]=useState(false);
  const [createdCreditId,setCreatedCreditId]=useState<string|null>(null);
  const [settlement,setSettlement]=useState<{credited_amount:number;amount_due:number;settlement_status:string}|null>(null);
  const [issuing,setIssuing]=useState(false);
  const [creditCode,setCreditCode]=useState('');
  const [creditReason,setCreditReason]=useState('');
  const [composeOpen,setComposeOpen]=useState(false);
  const [email,setEmail]=useState({to:'',cc:'',bcc:'',subject:'',body:''});
  const [template,setTemplate]=useState<(SalesPdfTemplate&{logo_path?:string|null})>({});
  const load=async()=>{const{data,error}=await supabase.from('sales_documents').select('*,customer:counterparties(*)').eq('id',id).single();if(error)return setMsg(error.message);if(workspace?.country==='AE' && data.status==='draft' && data.document_type!=='quote'){const preview=await supabase.rpc('einvoice_preparation_context',{p_document_id:id});if(!preview.error&&preview.data){data.einvoice_metadata=preview.data.metadata;data.issuer_snapshot={legal_name:workspace.legal_name,profile:preview.data.profile,einvoice_settings:preview.data.settings};data.customer_snapshot=preview.data.customer;const bank=await supabase.from('company_bank_accounts').select('*').eq('workspace_id',data.workspace_id).eq('is_active',true).order('is_default',{ascending:false}).order('created_at').limit(1).maybeSingle();data.bank_snapshot=bank.data;}}setDoc(data as Doc);if(data.document_type==='invoice'){const balance=await supabase.from('v_invoice_balances').select('credited_amount,amount_due,settlement_status').eq('invoice_id',id).maybeSingle();setSettlement(balance.data);}else setSettlement(null);const templateQuery=data.template_id?supabase.from('document_templates').select('*').eq('id',data.template_id).maybeSingle():supabase.from('document_templates').select('*').eq('workspace_id',data.workspace_id).eq('document_type',data.document_type).eq('is_default',true).limit(1).maybeSingle();const [lineResult,templateResult]=await Promise.all([supabase.from('sales_document_lines').select('*').eq('document_id',id).order('line_no'),templateQuery]);if(lineResult.error)setMsg(lineResult.error.message);else setLines((lineResult.data||[])as Line[]);if(templateResult.data)setTemplate(templateResult.data as SalesPdfTemplate&{logo_path?:string|null})};
  useEffect(()=>{setCreatedCreditId(null);void load()},[id]);
  const rpc=async(name:string,args:any)=>{const{error}=await supabase.rpc(name,args);if(error)setMsg(error.message);else{setMsg('Saved.');void load()}};
  const refreshAddress=async(includeName=false,confirmed=false)=>{
    if(!doc||addressBusy)return;
    setAddressBusy(true);setMsg('');
    try {
      const refreshed=await supabase.rpc('refresh_invoice_customer_address',{p_document_id:id,p_include_name:includeName,p_confirm_same_entity:confirmed,p_confirm_pdf_only:confirmed});
      if(refreshed.error)throw refreshed.error;
      setAddressCorrection(null);await load();
      setMsg(refreshed.data?.changed?includeName?'Customer name and address updated. No email was sent.':'Customer address updated from the customer record. No email was sent.':'The invoice already has the current customer address.');
    }catch(error){setMsg((error as Error).message||'Could not update the customer address.');}
    finally{setAddressBusy(false);}
  };
  const convert=()=>rpc('convert_quote_to_invoice',{p_quote_id:id,p_fraction:Number(fraction)/100,p_issue_date:new Date().toISOString().slice(0,10),p_due_date:null});
  const createCredit=async()=>{const input=prompt('Percentage of the original invoice to credit (1–100)', '100');if(input===null)return;const percentage=Number(input);if(!Number.isFinite(percentage)||percentage<=0||percentage>100){setMsg('Enter a percentage greater than 0 and no more than 100.');return;}const{data,error}=await supabase.rpc('create_credit_note',{p_invoice_id:id,p_fraction:percentage/100,p_issue_date:new Date().toISOString().slice(0,10)});if(error){setMsg(error.message);return;}window.history.pushState({},'',`/sales-documents/${data}`);window.dispatchEvent(new PopStateEvent('popstate'));};
  useEffect(() => {
    const metadata=record(doc?.einvoice_metadata);
    setCreditCode(String(record(metadata.details).credit_reason_code || ''));
    setCreditReason(String(metadata.credit_reason || ''));
  }, [doc?.id]);
  const issueCredit = async () => {
    if (!doc || issuing) return;
    setIssuing(true);
    setMsg('');
    try {
      if (doc.einvoice_data_required) {
        const prepared=await supabase.rpc('prepare_linked_credit_note',{
          p_document_id:id,p_reason_code:creditCode,p_reason:creditReason.trim(),
        });
        if (prepared.error) throw prepared.error;
      }
      const issued=await supabase.rpc('issue_sales_document',{p_document_id:id});
      if (issued.error) throw issued.error;
      await load();
      setMsg('Credit note issued. No email was sent. Use Compose email whenever you want to send it.');
    } catch (error) {
      setMsg((error as {message?:string})?.message || 'Could not issue the credit note.');
      await load();
    } finally {
      setIssuing(false);
    }
  };
  const creditInFull = async () => {
    if (!doc || creditBusy) return;
    setCreditBusy(true);
    setMsg('Issuing credit note…');
    try {
      const result=await supabase.rpc('credit_invoice_in_full',{
        p_invoice_id:id,p_reason_code:creditCode,p_reason:creditReason.trim(),
        p_issue_date:new Date().toLocaleDateString('en-CA'),
      });
      if (result.error) throw result.error;
      setCreatedCreditId(result.data);
      setMsg('Invoice fully credited. No email was sent. Open the credit note to download it or send it manually.');
      setFullCreditOpen(false);
      await load();
    } catch (error) {
      setMsg((error as {message?:string})?.message || 'Could not credit the invoice.');
    } finally { setCreditBusy(false); }
  };
  const replacementDraft = async () => {
    setMsg('');
    const result=await supabase.rpc('duplicate_invoice_as_draft',{p_invoice_id:id});
    if (result.error) return setMsg(result.error.message);
    window.history.pushState({},'',`/new-quote?type=invoice&draft=${result.data}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const makePdf=async()=>{
    if(!doc)return null;
    try {
      const logo_data_url=await loadDocumentLogo(template.logo_path);
      return createSalesDocumentPdf(doc,lines,workspace?.legal_name||'Company',{...template,logo_data_url});
    } catch (error) {
      setMsg(error instanceof Error ? error.message : 'The PDF could not be generated.');
      return null;
    }
  };
  const download=async()=>{const pdf=await makePdf();pdf?.save(`${doc?.document_number||'draft'}.pdf`)};
  const openComposer=()=>{if(!doc)return;const customer=doc.customer||doc.customer_snapshot||{};const kind=doc.document_type==='quote'?'Cost estimate':doc.document_type==='credit_note'?'Credit note':'Invoice';const corrected=doc.document_type==='invoice'&&doc.correction_pending_resend;const name=customer.company_name||customer.alias||'Customer';setEmail({to:customer.email||'',cc:'',bcc:doc.document_type==='invoice'?'ns@iacy.com':'',subject:`${corrected?'Corrected ':''}${kind} ${doc.document_number||''}`,body:`Dear ${name},\n\nPlease find ${corrected?'the corrected ':''}${kind.toLowerCase()} ${doc.document_number||''} attached.\n\nTotal: ${doc.currency} ${Number(doc.total).toFixed(2)}\n\nKind regards,\nIACy`});setComposeOpen(true)};
  useEffect(()=>{if(!doc||new URLSearchParams(window.location.search).get('compose')!=='1')return;window.history.replaceState({},'',window.location.pathname);openComposer()},[doc?.id]);
  const send=async()=>{const pdf=await makePdf();if(!pdf||!doc)return;setSending(true);setMsg('Sending…');const{data,error}=await supabase.functions.invoke('send-sales-document',{body:{document_id:id,pdf_base64:pdfBase64(pdf),file_name:`${doc.document_number||'document'}.pdf`,to_address:email.to,cc_addresses:email.cc,bcc_addresses:email.bcc,custom_subject:email.subject,body_text:email.body}});setSending(false);if(error||data?.error)setMsg(data?.error||error?.message||'Could not send email');else{setComposeOpen(false);setMsg(`Sent to ${data.recipient}.`)}};
  const remove=async()=>{if(!doc||doc.status!=='draft'||!confirm(`Delete this draft ${doc.document_type.replace('_',' ')}?`))return;const{error}=await supabase.from('sales_documents').delete().eq('id',id).eq('status','draft');if(error)return setMsg(error.message);window.history.pushState({},'','/sales-documents');window.dispatchEvent(new PopStateEvent('popstate'))};

  if(!doc)return <p>{msg||'Loading…'}</p>;
  const nonVatPdf=doc.issuer_snapshot?.einvoice_settings?.vat_status==='not_registered'&&Number(doc.tax_total)===0;
  const addressLocked=doc.status!=='draft'&&(workspace?.country==='AE'||!!doc.einvoice_data_snapshot)&&!nonVatPdf;
  const startAddressCorrection=(includeName:boolean)=>{
    if(doc.status==='draft'){void refreshAddress(includeName);return;}
    if(nonVatPdf){setSameEntity(false);setPdfOnly(false);setAddressCorrection(includeName?'name':'address');return;}
    void refreshAddress(false);
  };
  const customer=doc.customer_snapshot||doc.customer||{};
  return <div className="max-w-5xl">
    <button className="text-sm text-blue-600 mb-4" onClick={()=>history.back()}>← Back</button>
    <div className="bg-white border rounded-2xl p-4 sm:p-7">
      {doc.correction_pending_resend&&<div className="mb-5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><strong>Corrected version not yet resent.</strong> Use Compose email to deliver the corrected PDF to the customer.</div>}
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between"><div><p className="text-sm uppercase text-gray-500">{doc.document_type.replace('_',' ')}</p><h1 className="text-3xl font-bold">{doc.document_number||'Draft'}</h1>{workspace?.country==='AE'&&doc.document_type!=='quote'&&<a className="inline-block text-blue-700 underline py-2" href={`/e-invoicing?document=${doc.id}`}>Prepare electronic invoice / Docflow check · Powered by DocFlow</a>}<div className="mt-2 text-sm text-gray-600"><p className="font-medium text-gray-800">{customer.company_name||customer.alias}</p>{customer.street_address&&<p>{customer.street_address}</p>}{(customer.zip||customer.city)&&<p>{[customer.zip,customer.city].filter(Boolean).join(' ')}</p>}{customer.country&&<p>{customer.country}</p>}{customer.vat_trn&&<p>UID / VAT ID: {customer.vat_trn}</p>}</div></div><div className="sm:text-right"><span className="capitalize bg-gray-100 px-3 py-1 rounded">{settlement?.settlement_status || (doc.document_type==='credit_note'&&doc.status==='sent'?'Issued':doc.status.replace('_',' '))}</span><p className="text-2xl font-bold mt-3">{doc.currency} {Number(doc.total).toFixed(2)}</p>{doc.document_type==='invoice'&&(Number(doc.amount_paid)>0||Number(settlement?.credited_amount)>0)&&<p className="text-sm text-gray-600">Paid {doc.currency} {Number(doc.amount_paid).toFixed(2)} · Open {doc.currency} {Number(settlement?.amount_due ?? Math.max(0,Number(doc.total)-Number(doc.amount_paid))).toFixed(2)}</p>}</div></div>
      {doc.document_type==='invoice'&&doc.status!=='void'&&<div className="mt-4 space-y-2"><Button variant="secondary" disabled={addressBusy||addressLocked} onClick={()=>startAddressCorrection(false)}>{addressBusy?'Updating address…':'Update customer address in invoice'}</Button>{(doc.status==='draft'||nonVatPdf)&&<Button className="ml-2" variant="secondary" disabled={addressBusy} onClick={()=>startAddressCorrection(true)}>Update customer name and address</Button>}<p className="text-xs text-gray-500">{addressLocked?'This issued invoice is locked. Use the credit-note correction workflow.':'Copies only street, city, region, postal code and country from the customer record. Customer name, tax ID, items, amounts and dates stay as they are.'}</p></div>}
      {workspace?.country==='AE'&&doc.status==='draft'&&doc.document_type==='invoice'&&<InvoiceReadiness documentId={doc.id}/>}
      {doc.document_type==='credit_note'&&doc.status==='draft'&&doc.einvoice_data_required&&
        <div className="mt-5 space-y-3 rounded-lg border p-4">
          <p className="text-sm">The credit note reuses details from the original invoice. Choose a reason to continue.</p>
          <Select label="Credit note reason" value={creditCode} onChange={e=>{
            const code=e.target.value;
            setCreditCode(code);
            setCreditReason(creditReasons[code as keyof typeof creditReasons] || '');
          }}>
            <option value="">Choose a reason</option>
            {Object.entries(creditReasons).map(([code,label])=><option key={code} value={code}>{label}</option>)}
          </Select>
          <Input label="Reason explanation" value={creditReason} onChange={e=>setCreditReason(e.target.value)}/>
        </div>}
      {doc.document_type==='invoice'&&doc.status!=='void'&&doc.einvoice_data_snapshot&&
        <p className="mt-4 text-sm text-gray-600">To change the service date on this issued invoice, issue a linked credit note and create a replacement draft.</p>}
      {doc.header_text&&<div className="mt-6 rounded-lg bg-gray-50 p-3 text-sm font-medium whitespace-pre-line">{doc.header_text}</div>}
      {doc.service_date&&<p className="mt-4 text-sm"><span className="font-semibold">Service date:</span> {doc.service_date}</p>}
      <div className="overflow-x-auto"><table className="w-full min-w-[620px] mt-8"><thead className="text-left text-xs uppercase text-gray-500"><tr><th className="py-3">Description</th><th>Qty</th><th>Unit price</th><th>Tax</th><th className="text-right">Total</th></tr></thead><tbody>{lines.map(line=><tr key={line.id} className="border-t"><td className="py-3">{line.description}</td><td>{line.quantity} {line.unit}</td><td>{Number(line.unit_price).toFixed(2)}</td><td>{Number(line.vat_amount).toFixed(2)}</td><td className="text-right">{Number(line.gross_amount).toFixed(2)}</td></tr>)}</tbody></table></div>
      {doc.terms_text&&<div className="mt-6 text-sm"><p className="font-semibold">Payment terms</p><p className="mt-1 whitespace-pre-line text-gray-600">{doc.terms_text}</p></div>}
      <div className="flex flex-wrap justify-end gap-2 mt-7"><Button variant="secondary" onClick={download}>Download PDF</Button>{workspace?.country==='AE'&&['invoice','credit_note'].includes(doc.document_type)&&<Button variant="secondary" onClick={()=>{window.history.pushState({},'',`/e-invoicing?document=${id}`);window.dispatchEvent(new PopStateEvent('popstate'))}}>Check e-invoicing readiness</Button>}{doc.document_type==='invoice'&&!doc.einvoice_data_snapshot&&!['draft','void'].includes(doc.status)&&<Button variant="secondary" onClick={()=>{window.history.pushState({},'',`/correct-invoice?id=${id}`);window.dispatchEvent(new PopStateEvent('popstate'))}}>Correct invoice</Button>}{doc.status!=='draft'&&doc.status!=='void'&&<Button onClick={openComposer}>Compose email</Button>}{doc.document_type==='invoice'&&!['draft','void'].includes(doc.status)&&<><Button variant="secondary" disabled={creditBusy} onClick={()=>setFullCreditOpen(true)}>Credit in full</Button><Button variant="secondary" onClick={createCredit}>Partial credit / draft</Button></>}{doc.document_type==='invoice'&&doc.status!=='void'&&doc.einvoice_data_snapshot&&<Button variant="secondary" onClick={replacementDraft}>Create replacement draft</Button>}{doc.status==='draft'&&<><Button variant="danger" onClick={remove}>Delete draft</Button>{doc.document_type==='credit_note'?<Button disabled={issuing||Boolean(doc.einvoice_data_required&&(!creditCode||!creditReason.trim()))} onClick={issueCredit}>Issue credit note</Button>:<Button onClick={()=>{window.history.pushState({},'',`/new-quote?type=${doc.document_type}&draft=${id}`);window.dispatchEvent(new PopStateEvent('popstate'))}}>Review layout &amp; issue</Button>}</>}{doc.document_type==='quote'&&doc.status==='sent'&&<Button onClick={()=>rpc('accept_quote',{p_quote_id:id})}>Accept quote</Button>}{doc.document_type==='quote'&&['accepted','partially_invoiced'].includes(doc.status)&&<div className="flex gap-2"><Input className="w-24" type="number" min="1" max="100" value={fraction} onChange={event=>setFraction(event.target.value)}/><Button onClick={convert}>Invoice %</Button></div>}</div>
      {msg&&<p className="text-sm text-amber-700 mt-4">{msg}</p>}
      {createdCreditId&&<Button className="mt-3" variant="secondary" onClick={()=>{window.history.pushState({},'',`/sales-documents/${createdCreditId}`);window.dispatchEvent(new PopStateEvent('popstate'));}}>Open credit note</Button>}
    </div><Modal isOpen={addressCorrection!==null} onClose={()=>!addressBusy&&setAddressCorrection(null)} title={addressCorrection==='name'?'Update customer name and address':'Update customer address in invoice'} size="lg"><div className="space-y-4"><p>Copy the updated {addressCorrection==='name'?'legal name and postal address':'postal address'} from this customer’s record. The original invoice version stays in the revision history. Items, totals, dates, tax IDs and payment details stay as they are.</p><label className="flex gap-3 items-center min-h-11"><input type="checkbox" checked={sameEntity} onChange={e=>setSameEntity(e.target.checked)}/>This is the same legal entity, with updated details.</label><label className="flex gap-3 items-center min-h-11"><input type="checkbox" checked={pdfOnly} onChange={e=>setPdfOnly(e.target.checked)}/>This is a non-VAT commercial PDF invoice, outside an active e-invoicing obligation and not exchanged or reported through a provider.</label><p className="text-sm text-gray-600">The corrected PDF is marked for resending. No email is sent automatically.</p>{msg&&<p role="status">{msg}</p>}<div className="flex justify-end gap-2"><Button variant="secondary" disabled={addressBusy} onClick={()=>setAddressCorrection(null)}>Cancel</Button><Button disabled={addressBusy||!sameEntity||!pdfOnly} onClick={()=>void refreshAddress(addressCorrection==='name',true)}>{addressBusy?'Updating…':'Save recorded correction'}</Button></div></div></Modal><Modal isOpen={fullCreditOpen} onClose={()=>!creditBusy&&setFullCreditOpen(false)} title="Credit invoice in full" size="lg"><div className="space-y-4">
      <p>Issue a full credit note for {doc.currency} {Number(doc.total).toFixed(2)}. The invoice will show as fully credited and leave unpaid invoices.</p>
      <p className="text-sm text-gray-600">The invoice and credit note stay in the audit trail and offset in reporting. No payment is recorded. No email will be sent; you can send the credit note manually afterward.</p>
      {Number(doc.amount_paid)>0&&<p className="text-sm text-amber-700">This invoice has payments. Crediting it creates a customer credit; any refund must be recorded separately.</p>}
      <Select label="Credit reason" value={creditCode} onChange={e=>{setCreditCode(e.target.value);setCreditReason(creditReasons[e.target.value as keyof typeof creditReasons] || '');}}><option value="">Choose a reason</option>{Object.entries(creditReasons).map(([code,label])=><option key={code} value={code}>{label}</option>)}</Select>
      <Input label="Reason explanation" value={creditReason} onChange={e=>setCreditReason(e.target.value)}/>
      {msg&&<p className="text-sm text-amber-700">{msg}</p>}
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={creditBusy} onClick={()=>setFullCreditOpen(false)}>Cancel</Button><Button disabled={creditBusy||!creditCode||!creditReason.trim()} onClick={creditInFull}>{creditBusy?'Crediting…':'Credit in full'}</Button></div>
    </div></Modal><Modal isOpen={composeOpen}onClose={()=>!sending&&setComposeOpen(false)}title={`Email ${doc.document_type.replace('_',' ')}`}size="lg"><div className="space-y-4"><Input type="email"required label="To"value={email.to}onChange={e=>setEmail({...email,to:e.target.value})}/><div className="grid gap-3 sm:grid-cols-2"><Input label="CC"placeholder="one@example.com, two@example.com"value={email.cc}onChange={e=>setEmail({...email,cc:e.target.value})}/><Input label="BCC"placeholder="one@example.com, two@example.com"value={email.bcc}onChange={e=>setEmail({...email,bcc:e.target.value})}/></div>{doc.document_type==='invoice'&&<p className="-mt-2 text-xs text-gray-500">Every invoice is automatically BCC’d to ns@iacy.com.</p>}<Input required label="Subject"value={email.subject}onChange={e=>setEmail({...email,subject:e.target.value})}/><div><label className="mb-1 block text-sm font-medium text-gray-700">Message</label><textarea required rows={10}value={email.body}onChange={e=>setEmail({...email,body:e.target.value})}className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"/></div><p className="text-xs text-gray-500">Separate multiple recipients with commas. The PDF is attached automatically and the email is recorded in the audit trail.</p><div className="flex flex-wrap justify-end gap-2"><Button variant="secondary"onClick={()=>setComposeOpen(false)}disabled={sending}>Cancel</Button><Button onClick={send}disabled={sending}>{sending?'Sending…':'Send email with PDF'}</Button></div></div></Modal>
  </div>;
}
