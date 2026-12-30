import {useState} from 'react';
import {useApp} from '../../contexts/AppContext';
import {supabase} from '../../lib/supabase';
import type {BankTransaction} from '../../lib/types';
import {Modal} from '../../components/Modal';
import {Input} from '../../components/Input';
import {Button} from '../../components/Button';
import type {MatchCandidate} from './bankInboxApi';

type Props={bank:BankTransaction;candidate:MatchCandidate;bankAccountId:string;onClose:()=>void;onChanged:()=>Promise<void>|void};
export function CardPaymentCorrection({bank,candidate,bankAccountId,onClose,onChanged}:Props){
 const {accounts,workspaceId}=useApp();
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [reason,setReason]=useState('Correct payment account: direct bank payment instead of credit card');
 const bankAccount=accounts.find(a=>a.id===bankAccountId&&a.workspace_id===workspaceId);
 const submit=async()=>{
  if(!candidate.payment_line_id){setError('Reload this suggestion before correcting the payment account.');return;}
  setBusy(true);setError('');
  try{
   const {error}=await supabase.rpc('correct_card_payment_and_match',{p_bank_id:bank.id,p_transaction_id:candidate.id,p_payment_line_id:candidate.payment_line_id,p_account_id:bankAccountId,p_confirm_direct_payment:confirmed,p_reason:reason.trim()});
   if(error)throw error;await onChanged();
  }catch(error){setError((error as Error).message||'The payment account could not be corrected.');}finally{setBusy(false);}
 };
 return <Modal isOpen onClose={()=>{if(!busy)onClose();}} closeOnBackdrop={!busy} title="Change payment account to bank & match" size="xl"><div className="space-y-4">
  <div className="rounded border p-3"><p className="font-semibold">Existing expense: {candidate.label}</p><p>{candidate.date} · {Math.abs(Number(candidate.amount)).toFixed(2)} {candidate.currency}</p>{candidate.receipt_id&&<a href={`/receipt-inbox?receipt=${encodeURIComponent(candidate.receipt_id)}`} target="_blank" rel="noreferrer" className="text-blue-700 underline text-sm">Open original receipt</a>}</div>
  <div className="rounded bg-blue-50 p-3"><p className="font-semibold">Bank statement line</p><p>{bank.booked_date} · {Math.abs(Number(bank.amount)).toFixed(2)} {bank.currency}</p><p className="text-sm">{bank.counterparty} · {bank.description}</p></div>
  <div className="text-sm"><p>Current payment account: <strong>{candidate.payment_account_name}</strong></p><p>Change to: <strong>{bankAccount?`${bankAccount.code} · ${bankAccount.name}`:'Selected bank ledger account'}</strong></p></div>
  <p className="text-sm text-gray-600">The expense amount, VAT, private shares, receipt date and reference stay unchanged. The original, a reversing entry and a replacement entry are retained. The replacement is matched to this bank line.</p>
  <p className="rounded bg-amber-50 p-3 text-sm">Use this only when the original payment account was wrong. If you genuinely paid by credit card and this bank line settles the card bill, keep the credit-card booking and reconcile the settlement separately.</p>
  <Input label="Correction reason" value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/>
  <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" disabled={busy} checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span>I checked the merchant, date and amount. This was a direct bank payment for this expense, not a credit-card bill settlement.</span></label>
  {error&&<p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy||!confirmed||reason.trim().length<5||!bankAccount} onClick={()=>void submit()}>{busy?'Correcting & matching…':'Change payment account to bank & match'}</Button></div>
 </div></Modal>;
}
