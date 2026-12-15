import {useState} from 'react';
import {Button} from '../../components/Button';
import {supabase} from '../../lib/supabase';
import {record} from './details';
import type {Row} from './core';
export function RememberBuyer({customerId,workspaceId,buyer}:{customerId:string;workspaceId:string;buyer:Row}) {
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const save=async()=>{
  setBusy(true);setMessage('');
  try {
   const loaded=await supabase.from('counterparties').select('einvoice_profile').eq('id',customerId).eq('workspace_id',workspaceId).single();
   if(loaded.error)throw loaded.error;
   const saved=await supabase.from('counterparties').update({einvoice_profile:{...record(loaded.data.einvoice_profile),...buyer}}).eq('id',customerId).eq('workspace_id',workspaceId).select('id').single();
   if(saved.error)throw saved.error;
   setMessage('Customer details saved for future invoices.');
  }catch(error){setMessage((error as Error).message||'Could not save customer details.');}
  finally{setBusy(false);}
 };
 return <div className="space-y-2"><Button type="button" variant="secondary" disabled={busy||!customerId} onClick={save}>{busy?'Saving customer…':'Remember these customer details'}</Button>{message&&<p role="status" className="text-sm">{message}</p>}</div>;
}
