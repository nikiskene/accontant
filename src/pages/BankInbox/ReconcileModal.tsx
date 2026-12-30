import {useEffect,useState} from 'react';
import {useApp} from '../../contexts/AppContext';
import {supabase} from '../../lib/supabase';
import type {BankTransaction} from '../../lib/types';
import {Button} from '../../components/Button';
import {Modal} from '../../components/Modal';
import {Input} from '../../components/Input';

type Props={isOpen:boolean;onClose:()=>void;bankTxn:BankTransaction|null;workspaceId:string|null;onChanged:()=>Promise<void>|void};
type Candidate={kind:'transaction'|'payment'|'invoice';id:string;date:string;label:string;amount:number;currency:string;score:number};
const navigate=(path:string)=>{window.history.pushState({},'',path);window.dispatchEvent(new PopStateEvent('popstate'));};
export function ReconcileModal({isOpen,onClose,bankTxn,workspaceId,onChanged}:Props){
 const {accounts,workspace,workspaceSettings}=useApp();
 const [account,setAccount]=useState(''),[candidates,setCandidates]=useState<Candidate[]>([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[category,setCategory]=useState('private'),[note,setNote]=useState(''),[classification,setClassification]=useState<{category:string;note:string;target_type:string}|null>(null);
 const ledgerAccounts=accounts.filter(a=>a.workspace_id===workspaceId&&a.is_active&&['asset','liability'].includes(a.type));
 useEffect(()=>{setAccount(workspaceSettings?.workspace_id===workspaceId?workspaceSettings.default_bank_account_id||'':'');setCandidates([]);setError('');setCategory('private');setNote('');setClassification(null);},[bankTxn?.id,workspaceId]);
 useEffect(()=>{let active=true;if(!bankTxn||!account||!workspaceId||bankTxn.status!=='unreconciled')return;setLoading(true);setError('');setCandidates([]);void supabase.rpc('bank_match_candidates',{p_bank_id:bankTxn.id,p_account_id:account}).then(({data,error})=>{if(!active)return;setLoading(false);if(error)setError(error.message.includes('Could not find the function')?'Bank reconciliation needs activation. Run the supplied 118 SQL install file in Supabase.':error.message);else setCandidates(data||[]);});return()=>{active=false;};},[bankTxn?.id,account,workspaceId]);
 useEffect(()=>{let active=true;if(bankTxn&&bankTxn.status!=='unreconciled')void supabase.from('bank_reconciliations').select('category,note,target_type').eq('bank_transaction_id',bankTxn.id).eq('workspace_id',workspaceId!).maybeSingle().then(({data})=>{if(active)setClassification(data);});return()=>{active=false;};},[bankTxn?.id,workspaceId]);
 const reconcile=async(kind:string,target:string|null=null)=>{
  if(!bankTxn)return;setBusy(true);setError('');try{const {error}=await supabase.rpc('reconcile_bank_line',{p_bank_id:bankTxn.id,p_kind:kind,p_target_id:target,p_account_id:account||null,p_category:category,p_note:note.trim()||null});if(error)throw error;await onChanged();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <Modal isOpen={isOpen} onClose={onClose} title="Reconcile bank transaction" size="xl">{bankTxn&&<div className="space-y-5">
 <div className="rounded-lg bg-gray-50 p-3"><p className="font-semibold">{bankTxn.booked_date} · {Number(bankTxn.amount).toFixed(2)} {bankTxn.currency}</p><p>{bankTxn.counterparty}</p><p className="text-sm">{bankTxn.description}</p><p className="text-sm text-gray-500">{bankTxn.reference}</p></div>
 {error&&<p role="alert" className="rounded bg-amber-50 p-3 text-sm">{error}</p>}
 {bankTxn.status!=='unreconciled'?<div><p>Status: {bankTxn.status}</p>{classification&&<p>{classification.category?.replaceAll('_',' ')} · {classification.note}</p>}<p className="text-sm text-gray-500">This line has already been reconciled.</p></div>:<>
 <label className="block text-sm font-medium">Ledger account for this bank<select className="mt-1 w-full rounded border p-2" value={account} onChange={e=>setAccount(e.target.value)}><option value="">Choose bank / clearing account</option>{ledgerAccounts.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
 <div><h3 className="font-semibold">Suggested matches</h3><p className="text-sm text-gray-500">Compare amount, date and reference. Confirm a match to link existing evidence. Invoice payments update the receivables balance; they do not create a second revenue booking.</p>
 {loading?<p className="py-3">Finding matches…</p>:candidates.length?<div className="max-h-72 overflow-auto divide-y">{candidates.map(c=><div key={`${c.kind}:${c.id}`} className="flex items-center justify-between gap-3 py-3"><div><p className="font-medium">{c.label}</p><p className="text-sm text-gray-500">{c.date} · {c.kind==='invoice'?'Open invoice balance':c.kind==='payment'?'Already recorded payment':'Posted ledger booking'} · {Number(c.amount).toFixed(2)} {c.currency}</p></div><Button disabled={busy} onClick={()=>void reconcile(c.kind,c.id)}>{c.kind==='invoice'?'Record this payment':'Confirm match'}</Button></div>)}</div>:<p className="py-3 text-sm text-gray-500">{account?'No matching posted bookings or customer payments found.':'Choose the bank ledger account to find matches.'}</p>}
 </div>
 {Number(bankTxn.amount)<0&&<div className="border-t pt-4"><Button variant="secondary" disabled={busy} onClick={()=>{onClose();navigate(`/new-expense?bank=${encodeURIComponent(bankTxn.id)}`);}}>Create expense from this line</Button><p className="mt-2 text-sm text-gray-500">Review supplier, business purpose, VAT and any private share before posting. The expense and bank match save together.</p></div>}
 <div className="border-t pt-4 space-y-3"><h3 className="font-semibold">Classify without a business expense</h3><select aria-label="Bank line classification" className="w-full rounded border p-2" value={category} onChange={e=>setCategory(e.target.value)}><option value="private">Private payment / receipt</option>{workspace?.country==='AT'&&Number(bankTxn.amount)>0&&<><option value="family_allowance">Familienbeihilfe / Kinderbeihilfe · private, tax-exempt</option><option value="childcare_allowance">Kinderbetreuungsgeld / Karenz · private, tax-exempt</option></>}<option value="internal_transfer">Transfer between own accounts</option><option value="card_settlement">Credit card settlement</option><option value="other_excluded">Other exclusion</option></select>
 <Input label="Reason / note" value={note} onChange={e=>setNote(e.target.value)} placeholder="Explain transfers and exclusions"/>
 <p className="text-sm text-gray-500">Private classifications stay outside business revenue, expenses and VAT. Transfers and card settlements need their corresponding account movement; exclusion alone does not post it.</p>
 <Button variant="secondary" disabled={busy||(['internal_transfer','card_settlement','other_excluded'].includes(category)&&!note.trim())} onClick={()=>void reconcile(['private','family_allowance','childcare_allowance'].includes(category)?'private':'excluded')}>{busy?'Saving…':'Save classification'}</Button></div>
 </>}
 <div className="flex justify-end"><Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button></div>
 </div>}</Modal>;
}
