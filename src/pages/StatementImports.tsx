import {useLanguage} from '../features/austria/language';
import {useEffect,useRef,useState} from 'react';
import {useApp} from '../contexts/AppContext';
import {supabase} from '../lib/supabase';
import type {BankTransaction} from '../lib/types';
import {Button} from '../components/Button';
import {Input} from '../components/Input';
import {Select} from '../components/Select';
import {CardPaymentCorrection} from './BankInbox/CardPaymentCorrection';
import {ReconcileModal} from './BankInbox/ReconcileModal';
import {matchExplanation,matchActionLabel,statementWorkbench,type MatchCandidate,type StatementWorkRow} from './BankInbox/bankInboxApi';

type Statement={id:string;bank_account_id:string;institution_name:string;statement_from:string|null;statement_to:string|null;opening_balance:number|null;closing_balance:number|null;currency:string;file_name:string;file_path:string;status:string;extraction_method:string;extraction_error:string|null};
type Row={id:string;row_order:number;booked_date:string|null;value_date:string|null;description:string|null;counterparty:string|null;reference:string|null;amount:number|null;currency:string|null;confidence:number|null;review_status:string;classification:string;review_note:string|null;bank_transaction_id:string|null};
type BookingProgress={statement_id:string;row_count:number;pending_row_ids:string[]};
type Bank={id:string;name:string;ledger_account_id:string|null;currency:string};
const money=(value:number|null)=>value==null?'—':Number(value).toFixed(2);
const errorText=(error:unknown)=>(error as {message?:string})?.message||'The operation could not be completed.';
async function fileHash(file:File){const value=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return Array.from(new Uint8Array(value)).map(x=>x.toString(16).padStart(2,'0')).join('');}

export function StatementImports(){
 const {t}=useLanguage();
 const {workspaceId,workspace,workspaceSettings,accounts}=useApp();
 const [progress,setProgress]=useState<BookingProgress[]>([]);
 const [statements,setStatements]=useState<Statement[]>([]),[banks,setBanks]=useState<Bank[]>([]),[selected,setSelected]=useState<Statement|null>(null),[rows,setRows]=useState<Row[]>([]);
 const [workRows,setWorkRows]=useState<StatementWorkRow[]>([]),[ledgerId,setLedgerId]=useState(''),[loadingMatches,setLoadingMatches]=useState(false);
 const [msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[saving,setSaving]=useState(0),[file,setFile]=useState<File|null>(null);
 const [form,setForm]=useState({bank_account_id:'',institution_name:'Bank Austria',account_role:'bank',summary_from:'1',summary_to:''});
 const [cardCorrection,setCardCorrection]=useState<{bank:BankTransaction;candidate:MatchCandidate}|null>(null);
 const [action,setAction]=useState<{bank:BankTransaction;mode:'matching'|'booking'|'private'}|null>(null);
 const activeWorkspace=useRef(workspaceId),activeStatement=useRef<string|null>(null),pendingSave=useRef<Promise<void>>(Promise.resolve()),workVersion=useRef(0),progressVersion=useRef(0),failedRows=useRef(new Set<string>());
 activeWorkspace.current=workspaceId;
 const ledgerAccounts=accounts.filter(a=>a.workspace_id===workspaceId&&a.is_active&&['asset','liability'].includes(a.type));
 const defaultLedger=workspaceSettings?.workspace_id===workspaceId?workspaceSettings.default_bank_account_id||'':'';
 const loadProgress=async(company:string)=>{
  const version=++progressVersion.current;
  const {data,error}=await supabase.rpc('statement_booking_progress',{p_workspace_id:company});
  if(activeWorkspace.current!==company||version!==progressVersion.current)return;
  if(error){setProgress([]);throw error;}
  setProgress((data||[]) as BookingProgress[]);
 };
 const load=async()=>{
  if(!workspaceId)return;const company=workspaceId;
  const [{data:s,error},{data:b,error:bankError}]=await Promise.all([
   supabase.from('bank_statement_imports').select('*').eq('workspace_id',company).order('created_at',{ascending:false}),
   supabase.from('bank_accounts').select('id,name,ledger_account_id,currency').eq('workspace_id',company).eq('is_active',true),
  ]);
  if(activeWorkspace.current!==company)return;
  if(error||bankError)throw error||bankError;
  setStatements((s||[]) as Statement[]);setBanks((b||[]) as Bank[]);
  setForm(current=>({...current,bank_account_id:(b||[]).some(bank=>bank.id===current.bank_account_id)?current.bank_account_id:b?.[0]?.id||''}));
  await loadProgress(company).catch(error=>{if(activeWorkspace.current===company)setMsg(errorText(error));});
  return {statements:(s||[]) as Statement[],banks:(b||[]) as Bank[]};
 };
 const open=async(statement:Statement,bankList=banks)=>{
  if(!workspaceId||activeWorkspace.current!==workspaceId)return;
  activeStatement.current=statement.id;setSelected(statement);setRows([]);setWorkRows([]);setAction(null);setCardCorrection(null);setMsg('');failedRows.current.clear();
  setLedgerId(bankList.find(b=>b.id===statement.bank_account_id)?.ledger_account_id||defaultLedger);
  window.history.replaceState({},'',`/statement-imports?statement=${encodeURIComponent(statement.id)}`);
  const {data,error}=await supabase.from('bank_statement_rows').select('*').eq('statement_import_id',statement.id).eq('workspace_id',workspaceId!).order('row_order');
  if(activeStatement.current!==statement.id)return;
  if(error)setMsg(error.message);else setRows((data||[]) as Row[]);
 };
 useEffect(()=>{
  activeStatement.current=null;workVersion.current++;progressVersion.current++;setSelected(null);setRows([]);setWorkRows([]);setAction(null);setStatements([]);setBanks([]);setProgress([]);setMsg('');
  const company=workspaceId;
  void load().then(result=>{if(result&&activeWorkspace.current===company){const id=new URLSearchParams(window.location.search).get('statement');const found=result.statements.find(s=>s.id===id);if(found)void open(found,result.banks);}}).catch(error=>{if(activeWorkspace.current===company)setMsg(errorText(error));});
 },[workspaceId]);
 useEffect(()=>{
  if(!selected||ledgerId)return;
  const preferred=banks.find(bank=>bank.id===selected.bank_account_id)?.ledger_account_id||defaultLedger;
  if(preferred&&ledgerAccounts.some(account=>account.id===preferred))setLedgerId(preferred);
 },[selected?.id,ledgerId,banks,defaultLedger,accounts]);
 const refreshWorkbench=async(statementId=selected?.id,accountId=ledgerId)=>{
  if(!statementId)return;const version=++workVersion.current;setLoadingMatches(true);
  try{const [data]=await Promise.all([statementWorkbench(statementId,accountId||null),workspaceId?loadProgress(workspaceId).catch(error=>{if(version===workVersion.current)setMsg(errorText(error));}):Promise.resolve()]);if(version===workVersion.current&&activeStatement.current===statementId){setWorkRows(data.rows);if(data.matchingError)setMsg(t('Bankzeilen geladen; Zuordnungsvorschläge sind derzeit nicht verfügbar: ','Bank rows loaded; matching suggestions are currently unavailable: ')+data.matchingError);}}
  catch(error){if(version===workVersion.current)setMsg(errorText(error));}
  finally{if(version===workVersion.current)setLoadingMatches(false);}
 };
 useEffect(()=>{if(selected?.status==='imported')void refreshWorkbench(selected.id,ledgerId);else {workVersion.current++;setWorkRows([]);setLoadingMatches(false);}},[selected?.id,selected?.status,ledgerId]);
 const persistRow=(row:Row,changes:Partial<Row>)=>{
  if(!selected||selected.status==='imported')return Promise.resolve();
  const statementId=selected.id,company=workspaceId;setRows(current=>current.map(r=>r.id===row.id?{...r,...changes}:r));setSaving(value=>value+1);
  const task=pendingSave.current.then(async()=>{
   const next={...row,...changes};
   const payload={booked_date:next.booked_date,description:next.description,counterparty:next.counterparty,amount:next.amount,currency:next.currency,classification:next.classification,review_status:next.review_status,review_note:next.review_note};
   const {error}=await supabase.from('bank_statement_rows').update(payload).eq('id',row.id).eq('statement_import_id',statementId).eq('workspace_id',company!);
   if(error)throw error;
   failedRows.current.delete(row.id);
   if(activeStatement.current===statementId)setSelected(current=>current?.id===statementId?{...current,status:'needs_review'}:current);
  });
  pendingSave.current=task.catch(error=>{failedRows.current.add(row.id);if(activeStatement.current===statementId)setMsg(errorText(error));}).finally(()=>setSaving(value=>value-1));
  return task;
 };
 const editRow=(row:Row,changes:Partial<Row>)=>setRows(current=>current.map(r=>r.id===row.id?{...r,...changes,review_status:r.review_status==='ignored'?'ignored':'corrected'}:r));
 const saveFacts=(row:Row)=>void persistRow(row,{booked_date:row.booked_date,description:row.description,counterparty:row.counterparty,amount:row.amount,currency:row.currency,review_status:row.review_status,review_note:row.review_note}).catch(()=>{});
 const run=async(operation:()=>Promise<void>)=>{setBusy(true);setMsg('');try{await pendingSave.current;if(failedRows.current.size)throw new Error('Some row changes were not saved. Correct those rows and save them before continuing.');await operation();}catch(error){setMsg(errorText(error));}finally{setBusy(false);}};
 const approveRemaining=()=>run(async()=>{
  if(!selected)return;const {error}=await supabase.from('bank_statement_rows').update({review_status:'approved'}).eq('statement_import_id',selected.id).eq('workspace_id',workspaceId!).eq('review_status','proposed');if(error)throw error;
  setRows(current=>current.map(r=>r.review_status==='proposed'?{...r,review_status:'approved'}:r));setSelected({...selected,status:'needs_review'});setMsg('Remaining rows marked reviewed. Ignored rows still count toward the balance.');
 });
 const finishReview=()=>run(async()=>{
  if(!selected)return;
  const {data:controls,error}=await supabase.rpc('reconcile_bank_statement',{p_import_id:selected.id});if(error)throw error;
  if(!controls.reconciled){setSelected({...selected,status:'needs_review'});setMsg(`Not ready: balance difference ${controls.balance_delta??'unknown'}; ${controls.unreviewed_rows} unreviewed or invalid row(s).`);return;}
  const {data:result,error:importError}=await supabase.rpc('import_reconciled_bank_statement',{p_import_id:selected.id});if(importError)throw importError;
  setSelected({...selected,status:'imported'});setMsg(`Balance checked. ${result.rows_imported} new bank rows prepared. Match or create bookings directly below.`);await load();
 });
 const chooseLedger=(accountId:string)=>run(async()=>{
  if(!selected)return;
  if(!accountId){setLedgerId('');return;}
  const {error}=await supabase.rpc('set_statement_bank_ledger',{p_import_id:selected.id,p_account_id:accountId});if(error)throw error;
  setLedgerId(accountId);setMsg('Bank ledger account saved for this bank. Suggestions use this account.');
 });
 const confirmMatch=(bank:BankTransaction,candidate:MatchCandidate)=>{
  if(candidate.kind==='card_correction'){setCardCorrection({bank,candidate});return;}
  return run(async()=>{
  const {error}=await supabase.rpc('reconcile_bank_line',{p_bank_id:bank.id,p_kind:candidate.kind,p_target_id:candidate.id,p_account_id:ledgerId,p_category:null,p_note:'Confirmed from bank statement'});if(error)throw error;
  await refreshWorkbench();setMsg(candidate.kind==='invoice'?'Invoice payment recorded and linked.':'Existing booking linked. No duplicate expense created.');
  });
 };
 const original=()=>run(async()=>{if(!selected)return;const {data,error}=await supabase.storage.from('finance-documents').createSignedUrl(selected.file_path,120);if(error)throw error;window.open(data.signedUrl,'_blank','noopener,noreferrer');});
 const retry=()=>run(async()=>{if(!selected||selected.status==='imported')return;const {error}=await supabase.functions.invoke('extract-bank-statement',{body:{import_id:selected.id}});if(error)throw error;const {data,error:readError}=await supabase.from('bank_statement_imports').select('*').eq('id',selected.id).eq('workspace_id',workspaceId!).single();if(readError)throw readError;await open(data);await load();setMsg('Extraction completed. Review the rows and check the balance.');});
 const upload=()=>run(async()=>{
  if(!file||!workspaceId||!form.bank_account_id)return;const hash=await fileHash(file),safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_'),path=`${workspaceId}/bank-statements/${Date.now()}-${safe}`;
  const {error:uploadError}=await supabase.storage.from('finance-documents').upload(path,file,{contentType:file.type||'application/pdf',upsert:false});if(uploadError)throw uploadError;
  const {data:user}=await supabase.auth.getUser();const {data:record,error}=await supabase.from('bank_statement_imports').insert({workspace_id:workspaceId,bank_account_id:form.bank_account_id,account_role:form.account_role,institution_name:form.institution_name,currency:banks.find(b=>b.id===form.bank_account_id)?.currency||workspace?.base_currency||'EUR',file_name:file.name,file_path:path,file_sha256:hash,created_by:user.user?.id}).select('*').single();
  if(error){await supabase.storage.from('finance-documents').remove([path]);throw error;}
  const {error:extractionError}=await supabase.functions.invoke('extract-bank-statement',{body:{import_id:record.id,page_from:form.summary_from?Number(form.summary_from):null,page_to:form.summary_to?Number(form.summary_to):null}});
  setFile(null);await load();const {data:fresh}=await supabase.from('bank_statement_imports').select('*').eq('id',record.id).single();await open((fresh||record) as Statement);
  setMsg(extractionError?`Original saved; extraction needs attention: ${extractionError.message}`:'Review the extracted rows below.');
 });
 const movement=rows.reduce((sum,r)=>sum+Math.round(Number(r.amount||0)*100),0)/100;
 const difference=selected?.opening_balance!=null&&selected.closing_balance!=null?Math.round((selected.opening_balance+movement-selected.closing_balance)*100)/100:null;
 const imported=selected?.status==='imported';
 const selectedProgress=progress.find(item=>item.statement_id===selected?.id);
 const pending=selectedProgress?.pending_row_ids.length;
 const completed=(id:string)=>progress.some(item=>item.statement_id===id&&Number(item.row_count)>0&&item.pending_row_ids.length===0);
 const completionLabel=t('Buchung abgeschlossen','Booking completed');
 const close=()=>{activeStatement.current=null;workVersion.current++;progressVersion.current++;setSelected(null);setRows([]);setWorkRows([]);setAction(null);setCardCorrection(null);setMsg('');window.history.replaceState({},'','/statement-imports');void load().catch(error=>setMsg(errorText(error)));};
 if(selected)return <div className="space-y-5">
  <button className="text-blue-700" disabled={busy||saving>0} onClick={close}>← All statements</button>
  <div className="flex flex-wrap justify-between gap-4"><div><h1 className="text-2xl font-bold break-all">{selected.file_name}</h1><p className="text-gray-600">{selected.institution_name} · {selected.statement_from||'Unknown start'} to {selected.statement_to||'unknown end'}</p></div><Button variant="secondary" disabled={busy} onClick={()=>void original()}>View original PDF</Button></div>
  {msg&&<p role="status" className="rounded bg-blue-50 p-3">{msg}</p>}
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Opening balance',money(selected.opening_balance)],['All statement movements',money(movement)],['Closing balance',money(selected.closing_balance)],['Balance difference',money(difference)]].map(([label,value])=><div key={label} className="rounded-lg border bg-white p-3"><p className="text-sm text-gray-500">{label}</p><p className="font-semibold">{value} {selected.currency}</p></div>)}</div>
  {!imported?<div className="rounded-xl border bg-white p-4 space-y-3"><h2 className="font-semibold">1. Review the statement rows</h2><p className="text-sm text-gray-600">Check dates and amounts, then approve each row. “Ignore for booking” retains the amount in the balance check and creates no ledger entry. Once the full statement balances, matching and booking become available on this page.</p><div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={busy||saving>0||!rows.some(r=>r.review_status==='proposed')} onClick={()=>void approveRemaining()}>I reviewed the remaining rows</Button><Button disabled={busy||saving>0||!rows.length} onClick={()=>void finishReview()}>{busy?'Working…':'Check balance & enable bookings'}</Button>{!rows.length&&<Button variant="secondary" disabled={busy} onClick={()=>void retry()}>Retry extraction</Button>}</div></div>:<div className="rounded-xl border bg-white p-4 space-y-3"><h2 className="font-semibold">2. Match existing bookings or create a booking</h2><p className="text-sm text-gray-600">{loadingMatches?t('Zeilen werden geladen…','Loading rows…'):selectedProgress&&Number(selectedProgress.row_count)>0?completed(selected.id)?completionLabel:`${pending} ${t('Zeile(n) sind noch offen.','row(s) still need attention.')}`:t('Buchungsstatus noch nicht verfügbar.','Booking status is not available yet.')} Suggestions compare the selected bank ledger account, company, currency and signed amount, then rank date and reference. Card-account suggestions are labelled separately and require a payment-account correction before matching. Nothing is matched automatically.</p><Select label="Ledger account for this bank" value={ledgerId} disabled={busy} onChange={e=>void chooseLedger(e.target.value)}><option value="">Choose bank / clearing account</option>{ledgerAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select><Button variant="secondary" disabled={busy||loadingMatches} onClick={()=>void refreshWorkbench()}>{t('Buchungsaktionen neu laden','Reload booking actions')}</Button>{loadingMatches&&<p role="status" className="text-sm">Finding suggested matches…</p>}</div>}
  <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full min-w-[1050px] text-sm"><thead className="bg-gray-50 text-left"><tr><th className="p-3">Date</th><th className="p-3">Description / counterparty</th><th className="p-3 text-right">Amount</th><th className="p-3">{imported?'Status':'Review / treatment'}</th><th className="p-3 min-w-80">Suggested matches / actions</th></tr></thead><tbody>{rows.map(row=>{
   const item=workRows.find(w=>w.row_id===row.id),bank=item?.bank_transaction,privatePending=bank?.status==='private'&&!item?.reconciliation?.transaction_id;
   const actionable=bank?.status==='unreconciled'||privatePending;
   const staleBooking=!!bank&&selectedProgress?.pending_row_ids.includes(row.id)&&!actionable;
   const status=staleBooking?'Booking reversed or link needs attention':!bank?(row.review_status==='ignored'?'Ignored for booking':!item?t('Aktionen werden geladen','Loading actions'):'Not linked'):bank.status==='excluded'?'Ignored for booking':bank.status==='private'?(privatePending?'Private · not yet booked':'Private · posted'):bank.status==='matched'?(item?.reconciliation?.target_type==='payment'?'Payment matched':'Booking matched'):'Needs booking / matching';
   return <tr key={row.id} className="border-t align-top"><td className="p-3">{imported?row.booked_date:<input aria-label={`Row ${row.row_order} date`} disabled={busy} type="date" className="rounded border p-1 w-36" value={row.booked_date||''} onChange={e=>editRow(row,{booked_date:e.target.value||null})} onBlur={()=>saveFacts(row)}/>}</td>
    <td className="p-3 max-w-xs">{imported?<><p>{row.description}</p><p className="text-gray-500 mt-1">{row.counterparty}</p></>:<><input aria-label={`Row ${row.row_order} description`} disabled={busy} className="rounded border p-1 w-full" value={row.description||''} onChange={e=>editRow(row,{description:e.target.value})} onBlur={()=>saveFacts(row)}/><input aria-label={`Row ${row.row_order} counterparty`} disabled={busy} className="mt-1 rounded border p-1 w-full" value={row.counterparty||''} onChange={e=>editRow(row,{counterparty:e.target.value})} onBlur={()=>saveFacts(row)}/></>}<p className="text-xs text-gray-500 mt-1 break-all">{row.reference}</p></td>
    <td className="p-3 text-right">{imported?<span className={Number(row.amount)<0?'text-red-700':'text-green-700'}>{money(row.amount)} {row.currency}</span>:<div><input aria-label={`Row ${row.row_order} amount`} disabled={busy} type="number" step="0.01" className="rounded border p-1 w-28 text-right" value={row.amount??''} onChange={e=>editRow(row,{amount:e.target.value===''?null:Number(e.target.value)})} onBlur={()=>saveFacts(row)}/><input aria-label={`Row ${row.row_order} currency`} disabled={busy} maxLength={3} className="mt-1 rounded border p-1 w-20" placeholder={selected.currency} value={row.currency||''} onChange={e=>editRow(row,{currency:e.target.value.toUpperCase()})} onBlur={()=>saveFacts(row)}/></div>}</td>
    <td className="p-3">{imported?<><p className="font-medium">{status}</p>{item?.reconciliation?.note&&<p className="text-xs text-gray-500 mt-1">{item.reconciliation.note}</p>}</>:<div className="space-y-2"><select aria-label={`Row ${row.row_order} review`} className="rounded border p-1 w-full" disabled={busy} value={row.review_status} onChange={e=>void persistRow(row,{review_status:e.target.value}).catch(()=>{})}><option value="proposed">Needs review</option><option value="approved">Approved</option><option value="corrected">Corrected</option><option value="ignored">Ignore for booking</option></select><select aria-label={`Row ${row.row_order} treatment`} className="rounded border p-1 w-full" disabled={busy} value={row.classification||'unknown'} onChange={e=>void persistRow(row,{classification:e.target.value}).catch(()=>{})}><option value="unknown">Choose treatment</option><option value="business">Business</option><option value="private">Private</option><option value="internal_transfer">Internal transfer</option><option value="card_settlement">PayPal / card settlement</option></select>{row.review_status==='ignored'&&<input aria-label={`Row ${row.row_order} ignore note`} placeholder="Ignore reason (optional)" className="rounded border p-1 w-full" disabled={busy} value={row.review_note||''} onChange={e=>editRow(row,{review_note:e.target.value})} onBlur={()=>saveFacts(row)}/>}</div>}</td>
    <td className="p-3 space-y-3">{!imported?<><Button size="sm" disabled>Create booking</Button><p className="text-xs text-gray-500">Available here after review and balance check.</p>{row.review_status==='ignored'&&<p className="text-xs">Retained in the statement total; no booking will be created.</p>}</>:staleBooking?<p className="text-amber-800">Booking link needs correction. Do not create a duplicate.</p>:!bank&&!item?<p className="text-amber-800">{t('Buchungsaktionen oben neu laden. Die Zeile wurde nicht als erledigt markiert.','Reload booking actions above. This row has not been marked complete.')}</p>:!bank&&row.review_status==='ignored'?<p className="text-gray-500">Ignored in an earlier import; its amount remains in the statement balance.</p>:!bank?<p className="text-amber-800">This row has no bank link. Do not create a duplicate; contact support to link the original import.</p>:actionable?<>
     {!privatePending&&(item?.matches||[]).slice(0,2).map(candidate=><div key={`${candidate.kind}:${candidate.id}`} className="rounded border bg-blue-50 p-2"><p className="font-semibold">{candidate.label}</p><p className="text-xs text-gray-600">{candidate.date} · {money(candidate.amount)} {candidate.currency}</p><p className="text-xs text-gray-600">{matchExplanation(candidate,bank)}</p>{candidate.kind==='card_correction'&&<p className="mt-1 text-xs font-medium text-amber-900">Payment account: {candidate.payment_account_name}</p>}<Button size="sm" className="mt-2" disabled={busy||!ledgerId} onClick={()=>void confirmMatch(bank,candidate)}>{matchActionLabel(candidate)}</Button></div>)}
     {!privatePending&&!loadingMatches&&!item?.matches.length&&<p className="text-gray-500">{ledgerId?'No suggested match.':'Choose the bank ledger account above to see matches.'}</p>}
     <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy||!ledgerId} onClick={()=>setAction({bank,mode:privatePending||row.classification==='private'?'private':'booking'})}>{privatePending?'Post private booking':'Create booking'}</Button>{!privatePending&&<Button size="sm" variant="secondary" disabled={busy||!ledgerId} onClick={()=>setAction({bank,mode:'matching'})}>View all matches{item?.matches.length?` (${item.matches.length})`:''}</Button>}</div>
    </>:item?.reconciliation?.transaction_id?<a href="/transactions" className="text-blue-700 underline">View booked transactions</a>:<div><p className="text-gray-500">{bank.status==='excluded'?'Ignored; still included in the balance.':'Already reconciled.'}</p>{bank.status==='excluded'&&<Button size="sm" variant="secondary" className="mt-2" disabled={busy} onClick={()=>void run(async()=>{const {error}=await supabase.rpc('restore_ignored_bank_line',{p_bank_id:bank.id});if(error)throw error;await refreshWorkbench();setMsg('Row restored for matching or booking.');})}>Restore for booking</Button>}</div>}</td>
   </tr>;
  })}</tbody></table></div>
  {cardCorrection&&<CardPaymentCorrection bank={cardCorrection.bank} candidate={cardCorrection.candidate} bankAccountId={ledgerId} onClose={()=>setCardCorrection(null)} onChanged={async()=>{setCardCorrection(null);await refreshWorkbench();setMsg('Payment account corrected and matched. Expense and VAT amounts were preserved.');}}/>}
  <ReconcileModal isOpen={!!action} bankTxn={action?.bank||null} initialAction={action?.mode} ledgerAccountId={ledgerId} statementId={selected.id} workspaceId={workspaceId} onClose={()=>setAction(null)} onChanged={async()=>{setAction(null);await refreshWorkbench();}}/>
 </div>;
 return <div className="space-y-5"><div><h1 className="text-3xl font-bold">Bank statements</h1><p className="mt-1 text-gray-600">Upload a statement, check its balance, then match or create bookings on the opened statement.</p></div>
  {msg&&<p role="status" className="rounded bg-blue-50 p-3">{msg}</p>}
  <div className="rounded-xl border bg-white p-5 grid md:grid-cols-3 gap-4 items-end"><Select label="Bank account" value={form.bank_account_id} onChange={e=>setForm({...form,bank_account_id:e.target.value})}>{banks.map(b=><option key={b.id} value={b.id}>{b.name} · {b.currency}</option>)}</Select><Select label="Statement type" value={form.account_role} onChange={e=>setForm({...form,account_role:e.target.value})}><option value="bank">Bank</option><option value="credit_card">Credit card</option><option value="clearing">PayPal / clearing</option></Select><Input label="Institution" value={form.institution_name} onChange={e=>setForm({...form,institution_name:e.target.value})}/><div><label className="block text-sm font-medium mb-1">PDF statement</label><input type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0]||null)} className="text-sm w-full"/></div><Input type="number" min="1" label="Summary starts on page" value={form.summary_from} onChange={e=>setForm({...form,summary_from:e.target.value})}/><Input type="number" min="1" label="Summary ends on page" value={form.summary_to} onChange={e=>setForm({...form,summary_to:e.target.value})}/><p className="text-xs text-gray-500 md:col-span-2">For Bank Austria, include the TERMINAUSZUG summary pages. Later voucher pages repeat the same transactions.</p><Button disabled={busy||!file||!form.bank_account_id} onClick={()=>void upload()}>{busy?'Working…':'Upload and read statement'}</Button></div>
  <div className="overflow-auto rounded-xl border bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-left"><tr><th className="p-4">Institution / file</th><th>Period</th><th>Status</th><th className="p-3">Actions</th></tr></thead><tbody>{statements.map(statement=><tr key={statement.id} className="border-t"><td className="p-4"><strong>{statement.institution_name}</strong><p className="text-xs text-gray-500">{statement.file_name}</p></td><td>{statement.statement_from||'—'} – {statement.statement_to||'—'}</td><td>{statement.status==='imported'?(completed(statement.id)?<span className="font-medium text-green-700">{completionLabel}</span>:progress.some(item=>item.statement_id===statement.id)?'Ready for matching / booking':'Booking status unavailable'):statement.status}</td><td className="p-3"><Button size="sm" variant="secondary" disabled={busy} onClick={()=>void open(statement)}>Open statement · matches & bookings</Button></td></tr>)}{!statements.length&&<tr><td colSpan={4} className="p-8 text-center text-gray-500">No statements uploaded.</td></tr>}</tbody></table></div>
 </div>;
}

