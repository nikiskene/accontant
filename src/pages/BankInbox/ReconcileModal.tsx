import {useLanguage} from '../../features/austria/language';
import {useEffect,useRef,useState} from 'react';
import {useApp} from '../../contexts/AppContext';
import {supabase} from '../../lib/supabase';
import type {BankTransaction} from '../../lib/types';
import {Button} from '../../components/Button';
import {Modal} from '../../components/Modal';
import {Input} from '../../components/Input';
import {CardPaymentCorrection} from './CardPaymentCorrection';
import {matchExplanation,matchActionLabel,type MatchCandidate} from './bankInboxApi';

type Props={isOpen:boolean;onClose:()=>void;bankTxn:BankTransaction|null;workspaceId:string|null;onChanged:()=>Promise<void>|void;initialAction?:'matching'|'booking'|'private';ledgerAccountId?:string;statementId?:string};
type LearnedDefaults={examples:number;conflicting?:boolean;unavailable_account?:boolean;counter_account_name?:string;booking?:{kind:string;category:string;counter_account_id:string;note:string}};
type Reconciliation={category:string|null;note:string|null;target_type:string;transaction_id:string|null};
const navigate=(path:string)=>{window.history.pushState({},'',path);window.dispatchEvent(new PopStateEvent('popstate'));};
export function ReconcileModal({isOpen,onClose,bankTxn,workspaceId,onChanged,initialAction='matching',ledgerAccountId,statementId}:Props){
 const {accounts,workspace,workspaceSettings}=useApp();
 const {t}=useLanguage();
 const edited=useRef(false);
 const [learned,setLearned]=useState<LearnedDefaults|null>(null),[learningBusy,setLearningBusy]=useState(false),[defaultsApplied,setDefaultsApplied]=useState(false),[learningError,setLearningError]=useState('');
 const [cardCandidate,setCardCandidate]=useState<MatchCandidate|null>(null);
 const [account,setAccount]=useState(''),[candidates,setCandidates]=useState<MatchCandidate[]>([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [mode,setMode]=useState<'matching'|'booking'>('matching'),[kind,setKind]=useState(''),[category,setCategory]=useState('private'),[note,setNote]=useState(''),[counter,setCounter]=useState(''),[fx,setFx]=useState('1'),[checkedMatches,setCheckedMatches]=useState(false),[classification,setClassification]=useState<Reconciliation|null>(null);
 const scoped=accounts.filter(a=>a.workspace_id===workspaceId&&a.is_active);
 const ledgerAccounts=scoped.filter(a=>['asset','liability'].includes(a.type));
 const privatePending=bankTxn?.status==='private'&&classification?.target_type==='private'&&!classification.transaction_id;
 const canAct=bankTxn?.status==='unreconciled'||privatePending;
 useEffect(()=>{
  edited.current=false;setLearned(null);setDefaultsApplied(false);setLearningError('');
  let active=true;setAccount(ledgerAccountId||(workspaceSettings?.workspace_id===workspaceId?workspaceSettings.default_bank_account_id||'':''));
  setCandidates([]);setCardCandidate(null);setLoading(false);setError('');setCategory('private');setNote(bankTxn?.description||bankTxn?.reference||'');setCounter('');setFx(bankTxn?.currency===workspace?.base_currency?'1':'');setClassification(null);setCheckedMatches(false);
  setMode(initialAction==='matching'?'matching':'booking');setKind(initialAction==='private'?'private':'');
  if(bankTxn&&workspaceId){
   void supabase.from('bank_reconciliations').select('category,note,target_type,transaction_id').eq('bank_transaction_id',bankTxn.id).eq('workspace_id',workspaceId).maybeSingle().then(({data})=>{if(!active)return;setClassification(data);if(bankTxn.status==='private'&&data?.target_type==='private'){setMode('booking');setKind('private');setCategory(data.category||'private');setNote(data.note||bankTxn.description||'Private movement');}});
   if(!ledgerAccountId)void supabase.from('bank_accounts').select('ledger_account_id').eq('id',bankTxn.bank_account_id).eq('workspace_id',workspaceId).maybeSingle().then(({data})=>{if(active&&data?.ledger_account_id)setAccount(data.ledger_account_id);});
   if(bankTxn.currency!==workspace?.base_currency)void supabase.rpc('receipt_dated_fx',{p_workspace_id:workspaceId,p_currency:bankTxn.currency,p_date:bankTxn.booked_date}).then(({data})=>{if(active&&Number(data)>0)setFx(String(data));});
  }
  return()=>{active=false;};
 },[bankTxn?.id,workspaceId,initialAction,ledgerAccountId]);
 useEffect(()=>{let active=true;if(!bankTxn||!account||!workspaceId||bankTxn.status!=='unreconciled'){setLoading(false);setCandidates([]);return;}setLoading(true);setError('');setCandidates([]);void supabase.rpc('bank_match_candidates',{p_bank_id:bankTxn.id,p_account_id:account}).then(({data,error})=>{if(!active)return;setLoading(false);if(error)setError(error.message);else setCandidates(data||[]);});return()=>{active=false;};},[bankTxn?.id,account,workspaceId]);
 useEffect(()=>{if(kind==='private'&&!counter){const preferred=scoped.find(a=>a.code==='9600'&&a.type==='equity');if(preferred)setCounter(preferred.id);}},[kind,accounts,workspaceId]);
 const applyDefaults=(value:NonNullable<LearnedDefaults['booking']>,manual=false)=>{
  if(manual)edited.current=true;
  setKind(value.kind);setCategory(value.category);setCounter(value.counter_account_id);setNote(value.note);setDefaultsApplied(true);
 };
 useEffect(()=>{
  let active=true;
  if(!bankTxn||!account||mode!=='booking'||bankTxn.status!=='unreconciled'){setLearningBusy(false);return;}
  setLearningBusy(true);setLearningError('');setLearned(null);setDefaultsApplied(false);
  void supabase.rpc('bank_booking_defaults',{p_bank_id:bankTxn.id,p_account_id:account}).then(({data,error})=>{
   if(!active)return;setLearningBusy(false);
   if(error){setLearningError(error.message);return;}
   setLearned(data);
   if(data?.booking&&!edited.current)applyDefaults(data.booking);
  });
  return()=>{active=false;};
 },[bankTxn?.id,account,mode,workspaceId]);
 const changeKind=(value:string)=>{edited.current=true;setDefaultsApplied(false);setKind(value);setCounter('');setCategory(value==='refund'?'other_refund':value==='bank_fee'?'bank_fee':'private');};
 const reconcile=async(matchKind:string,target:string|null=null)=>{
  if(!bankTxn)return;setBusy(true);setError('');try{const {error}=await supabase.rpc('reconcile_bank_line',{p_bank_id:bankTxn.id,p_kind:matchKind,p_target_id:target,p_account_id:account||null,p_category:'other_excluded',p_note:note.trim()||null});if(error)throw error;await onChanged();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const post=async()=>{
  if(!bankTxn)return;setBusy(true);setError('');try{const {error}=await supabase.rpc('post_bank_statement_booking',{p_bank_id:bankTxn.id,p_bank_account_id:account,p_counter_account_id:counter,p_kind:kind,p_category:category,p_note:note.trim(),p_fx_rate:Number(fx)});if(error)throw error;await onChanged();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const counterAccounts=scoped.filter(a=>a.id!==account&&(kind==='private'?['equity','asset','liability'].includes(a.type):kind==='bank_fee'?['expense','cogs'].includes(a.type):kind==='refund'&&category==='tax_refund'?['asset','liability','equity'].includes(a.type):['asset','liability','equity','income','expense','cogs'].includes(a.type)));
 const confirmCandidate=(candidate:MatchCandidate)=>{if(candidate.kind==='card_correction')setCardCandidate(candidate);else void reconcile(candidate.kind,candidate.id);};
 const bankAmount=bankTxn?Math.round(Number(bankTxn.amount)*(bankTxn.currency===workspace?.base_currency?1:Number(fx))*100)/100:0;
 if(cardCandidate&&bankTxn)return <CardPaymentCorrection bank={bankTxn} candidate={cardCandidate} bankAccountId={account} onClose={()=>setCardCandidate(null)} onChanged={async()=>{setCardCandidate(null);await onChanged();}}/>;
 return <Modal isOpen={isOpen} onClose={onClose} title={mode==='booking'?'Create booking from bank statement':'Match bank statement row'} size="xl">{bankTxn&&<div className="space-y-5">
 <div className="rounded-lg bg-gray-50 p-3"><p className="font-semibold">{bankTxn.booked_date} · {Number(bankTxn.amount).toFixed(2)} {bankTxn.currency}</p><p>{bankTxn.counterparty}</p><p className="text-sm">{bankTxn.description}</p><p className="text-sm text-gray-500">{bankTxn.reference}</p></div>
 {error&&<p role="alert" className="rounded bg-amber-50 p-3 text-sm">{error}</p>}
 {!canAct?<div><p>Status: {bankTxn.status}</p>{classification&&<p>{classification.category?.replace(/_/g,' ')} · {classification.note}</p>}{classification?.transaction_id&&<a href="/transactions" className="text-blue-700 underline">View booked transactions</a>}<p className="text-sm text-gray-500">This line has already been reconciled.</p></div>:<>
 {privatePending&&<p className="rounded bg-amber-50 p-3 text-sm">This row was marked private earlier, but has no ledger booking yet. Choose the private/owner account and post it now.</p>}
 <div className="flex gap-2">{!privatePending&&<Button variant={mode==='matching'?'primary':'secondary'} disabled={busy} onClick={()=>setMode('matching')}>Match existing booking</Button>}<Button variant={mode==='booking'?'primary':'secondary'} disabled={busy} onClick={()=>setMode('booking')}>Create booking</Button></div>
 <label className="block text-sm font-medium">Bank ledger account<select className="mt-1 w-full rounded border p-2" disabled={busy} value={account} onChange={e=>{setAccount(e.target.value);setCheckedMatches(false);if(counter===e.target.value)setCounter('');}}><option value="">Choose bank / clearing account</option>{ledgerAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
 {mode==='matching'?<div><h3 className="font-semibold">Suggested matches</h3><p className="text-sm text-gray-500">Confirm an existing entry to link it without creating another expense. Invoice matches record the received payment; they do not create a revenue journal.</p>
 {loading?<p className="py-3">Finding matches…</p>:candidates.length?<div className="max-h-80 overflow-auto divide-y">{candidates.map(c=><div key={`${c.kind}:${c.id}`} className="flex items-center justify-between gap-3 py-3"><div><p className="font-medium">{c.label}</p><p className="text-sm">{c.date} · {Number(c.amount).toFixed(2)} {c.currency}</p><p className="text-xs text-gray-500">{c.kind==='card_correction'?`Card-account expense · ${c.payment_account_name}`:c.kind==='invoice'?'Open invoice':c.kind==='payment'?'Recorded payment':'Posted booking'} · {matchExplanation(c,bankTxn)}</p></div><Button disabled={busy} onClick={()=>confirmCandidate(c)}>{matchActionLabel(c)}</Button></div>)}</div>:<p className="py-3 text-sm text-gray-500">{account?'No matching posted booking or customer payment found. You can create a booking below.':'Choose the bank ledger account to find matches.'}</p>}
 <Button variant="secondary" disabled={busy} onClick={()=>setMode('booking')}>Create a new booking instead</Button></div>:<div className="space-y-4">
 {learningBusy&&<p role="status" className="text-sm text-gray-500">{t('Bestätigte Buchungen werden geprüft…','Checking confirmed bookings…')}</p>}
 {learningError&&<p className="text-sm text-amber-900">{t('Frühere Vorgaben konnten nicht geladen werden: ','Previous defaults could not load: ')}{learningError}</p>}
 {learned?.booking&&<div className="rounded border bg-green-50 p-3 text-sm"><p>{defaultsApplied?t('Vorgaben aus bestätigter Buchung übernommen. Vor dem Buchen prüfen.','Defaults applied from a confirmed booking. Review before posting.'):t('Passende bestätigte Buchung gefunden.','Matching confirmed booking found.')}</p><p>{learned.counter_account_name} · {learned.examples} {t('bestätigte Buchung(en)','confirmed booking(s)')}</p>{!defaultsApplied&&<Button size="sm" variant="secondary" className="mt-2" disabled={busy} onClick={()=>applyDefaults(learned.booking!,true)}>{t('Vorgaben übernehmen','Use these defaults')}</Button>}</div>}
 {learned?.conflicting&&<p className="rounded bg-amber-50 p-3 text-sm">{t('Frühere Buchungen verwenden unterschiedliche Konten oder Zuordnungen. Bitte manuell auswählen.','Previous bookings use different accounts or classifications. Choose manually.')}</p>}
 {learned?.unavailable_account&&<p className="rounded bg-amber-50 p-3 text-sm">{t('Das früher verwendete Konto ist nicht verfügbar. Bitte ein aktives Konto auswählen.','The previously used account is unavailable. Choose an active account.')}</p>}
 <p className="text-xs text-gray-500">{t('Bestätigte Buchungen dienen als Vorgabe für ähnliche Zeilen dieser Gesellschaft und Bank. Datum, Betrag und Wechselkurs bleiben zeilenbezogen. Jede Buchung muss bestätigt werden.','Confirmed bookings provide defaults for similar rows in this company and bank. Date, amount and exchange rate stay specific to each row. Every booking still requires confirmation.')}</p>
 <label className="block text-sm font-medium">Booking type<select className="mt-1 w-full rounded border p-2" disabled={busy||privatePending} value={kind} onChange={e=>changeKind(e.target.value)}><option value="">Choose booking type</option><option value="private">Private payment / receipt</option>{Number(bankTxn.amount)>0&&<option value="refund">Incoming refund / payout</option>}{Number(bankTxn.amount)<0&&<option value="bank_fee">Bank fee · no VAT claim</option>}</select></label>
 {kind==='private'&&<label className="block text-sm">Private category<select className="mt-1 w-full rounded border p-2" value={category} onChange={e=>{edited.current=true;setCategory(e.target.value);}}><option value="private">Private payment / receipt</option>{workspace?.country==='AT'&&Number(bankTxn.amount)>0&&<><option value="family_allowance">Familienbeihilfe / Kinderbeihilfe</option><option value="childcare_allowance">Kinderbetreuungsgeld / Karenz</option></>}</select></label>}
 {kind==='refund'&&<><label className="block text-sm">Refund category<select className="mt-1 w-full rounded border p-2" value={category} onChange={e=>{edited.current=true;setCategory(e.target.value);setCounter('');}}><option value="other_refund">Other refund</option><option value="tax_refund">Finanzamt / tax refund</option><option value="svs_refund">SVS refund</option></select></label><p className="text-sm text-gray-600">Choose the account appropriate to the refund. A tax refund, social-insurance refund and customer payment have different accounting treatments. No VAT is calculated by this direct booking.</p></>}

 {kind&&<label className="block text-sm font-medium">{kind==='private'?'Private / owner account':kind==='bank_fee'?'Bank fee expense account':'Refund / tax / SVS account'}<select className="mt-1 w-full rounded border p-2" disabled={busy} value={counter} onChange={e=>{edited.current=true;setCounter(e.target.value);}}><option value="">Choose account</option>{counterAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>}
 <Input label="Booking purpose / note" value={note} disabled={busy} onChange={e=>{edited.current=true;setNote(e.target.value);}}/>
 {bankTxn.currency!==workspace?.base_currency&&<Input type="number" min="0.00000001" step="any" label={`Verified rate: 1 ${bankTxn.currency} in ${workspace?.base_currency}`} value={fx} onChange={e=>{edited.current=true;setFx(e.target.value);}}/>}
 {kind&&account&&counter&&Number.isFinite(bankAmount)&&bankAmount!==0&&<div className="rounded border p-3 text-sm"><p className="font-semibold">Booking preview · {workspace?.base_currency}</p><p>{scoped.find(a=>a.id===account)?.name}: {bankAmount>0?'Debit':'Credit'} {Math.abs(bankAmount).toFixed(2)}</p><p>{scoped.find(a=>a.id===counter)?.name}: {bankAmount>0?'Credit':'Debit'} {Math.abs(bankAmount).toFixed(2)}</p>{kind==='private'&&<p className="mt-2 text-gray-600">Posts to the private/owner account and bank; it does not create business income or an expense.</p>}</div>}
 {candidates.length>0&&<label className="flex gap-2 items-start text-sm"><input className="mt-1" type="checkbox" checked={checkedMatches} onChange={e=>setCheckedMatches(e.target.checked)}/>I checked the suggested matches and need a new booking.</label>}
 <Button disabled={busy||loading||learningBusy||!kind||!account||!counter||!note.trim()||!(Number(fx)>0)||(candidates.length>0&&!checkedMatches)} onClick={()=>void post()}>{busy?'Posting…':kind==='private'?'Post to private account':'Post booking & reconcile'}</Button>
 </div>}
 {Number(bankTxn.amount)<0&&!privatePending&&<div className="border-t pt-4"><Button variant="secondary" disabled={busy} onClick={()=>{onClose();navigate(`/new-expense?bank=${encodeURIComponent(bankTxn.id)}&ledger=${encodeURIComponent(account)}${statementId?`&statement=${encodeURIComponent(statementId)}`:''}`);}}>Create expense with VAT / split allocations</Button><p className="mt-2 text-sm text-gray-500">Use the expense form for purchases needing receipt, VAT, private-share or split-allocation review.</p></div>}
 {!privatePending&&<details className="border-t pt-3"><summary className="cursor-pointer text-sm">Ignore for booking</summary><p className="mt-2 text-sm text-gray-500">Keeps this row in the statement and balance check. No ledger booking is created.</p><Input label="Reason for ignoring" value={note} onChange={e=>{edited.current=true;setNote(e.target.value);}}/><Button className="mt-2" variant="secondary" disabled={busy||!note.trim()} onClick={()=>void reconcile('excluded')}>Ignore this row for booking</Button></details>}
 </>}
 <div className="flex justify-end"><Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button></div>
 </div>}</Modal>;
}
