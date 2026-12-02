import { useEffect, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { supabase } from '../../lib/supabase';
import { Button } from '../../components/Button';
import { Select } from '../../components/Select';
import { AllowanceFields, type AllowanceInputs } from './AllowanceFields';

type Snapshot={state?:string;currency?:string;daily_rate?:number;nightly_rate?:number;daily_total?:number;nightly_total?:number;total?:number;note?:string;regime?:string};
export function TripAllowances({tripId,readOnly,onUpdated}:{tripId:string;readOnly:boolean;onUpdated:()=>Promise<void>}) {
  const {workspace,workspaceSettings,accounts,vatCodes}=useApp();
  const [inputs,setInputs]=useState<AllowanceInputs>({});
  const [snapshot,setSnapshot]=useState<Snapshot>({});
  const [account,setAccount]=useState('');const [vat,setVat]=useState('');
  const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [loaded,setLoaded]=useState(false);
  useEffect(()=>{let active=true;setLoaded(false);setMessage('');void supabase.from('trips').select('allowance_inputs,allowance_snapshot').eq('id',tripId).eq('workspace_id',workspace?.id).single().then(({data,error})=>{if(!active)return;if(error)setMessage(error.message);else{setInputs(data.allowance_inputs || {});setSnapshot(data.allowance_snapshot || {});setLoaded(true);}});return()=>{active=false;};},[tripId,workspace?.id]);
  useEffect(()=>{
    const code=workspace?.country==='AT'?(inputs.rate_key==='AT'?'7340':'7341'):'6430';
    setAccount(accounts.find(a=>a.is_active&&a.type==='expense'&&a.code===code)?.id || workspaceSettings?.default_expense_account_id || '');
    setVat(vatCodes.find(v=>v.code==='OOS'&&Number(v.vat_rate)===0&&v.applies_to!=='sales')?.id || '');
  },[tripId,workspace?.id,inputs.rate_key,accounts,vatCodes,workspaceSettings]);
  const save=async(confirm:boolean)=>{
    setBusy(true);setMessage('');
    try {
      const {data,error}=await supabase.rpc('save_trip_allowances',{p_trip_id:tripId,p_inputs:inputs,p_confirm:confirm,p_account_id:account || null,p_vat_code_id:vat || null});
      if(error)throw error;setSnapshot(data);await onUpdated();setMessage(confirm?'Allowance entries added to the draft trip.':'Estimate saved. Any previous draft allowance entries were removed.');
    } catch(error){setMessage((error as Error).message || 'Could not save allowances');}finally{setBusy(false);}
  };
  if (!['AT','AE'].includes(workspace?.country || ''))return null;
  return <section className="space-y-3">
    {loaded&&<AllowanceFields country={workspace!.country} value={inputs} onChange={setInputs} disabled={readOnly||busy}/>}
    {snapshot.currency&&<div className="rounded-lg bg-blue-50 p-3 text-sm"><p className="font-medium">{snapshot.regime || 'Travel allowances'} · {snapshot.currency}</p>{snapshot.daily_rate!=null&&<p>Daily rate: {Number(snapshot.daily_rate).toFixed(2)}{snapshot.nightly_rate!=null?` · Overnight rate: ${Number(snapshot.nightly_rate).toFixed(2)}`:''}</p>}<p>Daily allowance: {Number(snapshot.daily_total || 0).toFixed(2)} · Overnight allowance: {Number(snapshot.nightly_total || 0).toFixed(2)}</p><p className="mt-1">{snapshot.note}</p></div>}
    {!readOnly&&loaded&&<><div className="grid gap-3 sm:grid-cols-2"><Select label="Allowance expense account" value={account} onChange={e=>setAccount(e.target.value)}><option value="">Choose account</option>{accounts.filter(a=>a.is_active&&a.type==='expense').map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select><Select label="VAT classification (no input VAT claim)" value={vat} onChange={e=>setVat(e.target.value)}><option value="">Choose classification</option>{vatCodes.filter(v=>Number(v.vat_rate)===0&&v.applies_to!=='sales').map(v=><option key={v.id} value={v.id}>{v.code} · {v.name}</option>)}</Select></div><div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={busy} onClick={()=>void save(false)}>Save estimate / remove draft entries</Button><Button disabled={busy||!account||!vat||!inputs.eligible_business_trip} onClick={()=>void save(true)}>{busy?'Saving…':'Confirm & add allowance entries'}</Button></div></>}
    {message&&<p role="status" className="text-sm text-amber-800">{message}</p>}
  </section>;
}
