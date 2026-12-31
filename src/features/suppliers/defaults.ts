import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
import type {Account,Counterparty,VatCode} from '../../lib/types';
import {invoiceVatFromGross,type Booking} from '../receipts/model';

export interface SupplierExpenseDefaults {
 default_purchase_vat_code_id:string|null;
 default_expense_account_id:string|null;
 default_private_percent:number|null;
 default_payment_account_id:string|null;
}
export const emptySupplierDefaults=():SupplierExpenseDefaults=>({default_purchase_vat_code_id:null,default_expense_account_id:null,default_private_percent:null,default_payment_account_id:null});
export const supplierDefaults=(supplier:Partial<Counterparty>):SupplierExpenseDefaults=>({
 default_purchase_vat_code_id:supplier.default_purchase_vat_code_id||null,
 default_expense_account_id:supplier.default_expense_account_id||null,
 default_private_percent:supplier.default_private_percent==null?null:Number(supplier.default_private_percent),
 default_payment_account_id:supplier.default_payment_account_id||null,
});
export function useSupplierDefaultsReady(workspaceId:string|null){
 const [state,setState]=useState<{workspace:string|null;ready:boolean|null;error:string}>({workspace:null,ready:null,error:''});
 useEffect(()=>{let active=true;if(!workspaceId)return;
  void supabase.from('counterparties').select('default_purchase_vat_code_id,default_expense_account_id,default_private_percent,default_payment_account_id').eq('workspace_id',workspaceId).limit(0).then(({error})=>{
   if(active)setState({workspace:workspaceId,ready:!error,error:error?`Supplier accounting defaults are unavailable. Apply the supplier-defaults SQL update, then reopen this supplier. (${error.message})`:''});
  });return()=>{active=false;};
 },[workspaceId]);
 return state.workspace===workspaceId?state:{workspace:workspaceId,ready:null,error:''};
}
// Explicit supplier selection applies its defaults once. Mixed VAT splits keep their classifications.
export function applySupplierDefaults(booking:Booking,supplier:Counterparty,workspaceId:string,accounts:Account[],codes:VatCode[],country?:string):Booking {
 if(supplier.workspace_id!==workspaceId)return booking;
 const defaults=supplierDefaults(supplier);
 const account=accounts.find(a=>a.id===defaults.default_expense_account_id&&a.workspace_id===workspaceId&&a.is_active&&['expense','cogs','asset'].includes(a.type));
 const payment=accounts.find(a=>a.id===defaults.default_payment_account_id&&a.workspace_id===workspaceId&&a.is_active&&['asset','liability','equity'].includes(a.type));
 const code=codes.find(c=>c.id===defaults.default_purchase_vat_code_id&&c.workspace_id===workspaceId&&c.applies_to!=='sales');
 const percent=defaults.default_private_percent;
 const privateShare=percent!=null&&Number.isFinite(percent)&&percent>=0&&percent<=100?percent:null;
 const single=booking.lines.length===1;
 return {...booking,counter_account_id:payment?.id||booking.counter_account_id,
  receipt_private_percent:country==='AT'&&privateShare!=null?privateShare:booking.receipt_private_percent,
  lines:booking.lines.map(line=>{
   const vat=code&&(single||!line.vat_code_id)?code:null;
   const rate=vat?vat.vat_rate*100:line.tax_rate;
   return {...line,account_id:account&&(single||!line.account_id)?account.id:line.account_id,
    vat_code_id:vat?.id||line.vat_code_id,tax_rate:rate,
    tax:vat?invoiceVatFromGross(line.gross,rate,vat.code):line.tax,vat_recovery_confirmed:false,reverse_charge_confirmed:false,
    private_percent:privateShare??line.private_percent};
  })};
}
export const hasSupplierDefaults=(supplier:Counterparty)=>Object.values(supplierDefaults(supplier)).some(value=>value!==null);

