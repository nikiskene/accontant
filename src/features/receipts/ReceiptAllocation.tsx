import {useState} from 'react';
import {Button} from '../../components/Button';
import {Input} from '../../components/Input';
import {Select} from '../../components/Select';
import type {Account,VatCode} from '../../lib/types';
import {allocationAmounts,invoiceVatFromGross,isSelfAssessedVat,needsVatDecision,type Allocation} from './model';

interface Props {
 value:Allocation; index:number; multiple:boolean; accounts:Account[]; codes:VatCode[];
 country?:string; currency:string|null; errors:Record<string,string>;
 optionalEmpty?:boolean; requireVatCode?:boolean; receiptPrivatePercent?:number|null; calculatedAmounts?:ReturnType<typeof allocationAmounts>; remainingGross?:number;
 onChange:(value:Allocation)=>void; onRemove:()=>void;
}
export function ReceiptAllocation({value:l,index,multiple,accounts,codes,country,currency,errors,onChange,onRemove,receiptPrivatePercent,calculatedAmounts,remainingGross,requireVatCode,optionalEmpty}:Props){
 const [privateEnabled,setPrivateEnabled]=useState(false);
 const [partialEnabled,setPartialEnabled]=useState(false);
 const [partialVat,setPartialVat]=useState(false);
 const selectedCode=codes.find(c=>c.id===l.vat_code_id);
 const selfAssessed=isSelfAssessedVat(selectedCode?.code);
 const update=(key:keyof Allocation,value:string|number)=>{
  const patch:Partial<Allocation>=key==='description'?{description_inherited:false}:{};
  if(key==='gross'&&Math.abs(l.tax-invoiceVatFromGross(l.gross,l.tax_rate,selectedCode?.code))<.005)patch.tax=invoiceVatFromGross(Number(value),l.tax_rate,selectedCode?.code);
  if(['gross','tax','tax_rate','private_percent'].includes(key)){setPartialVat(false);patch.vat_recovery_confirmed=false;patch.reverse_charge_confirmed=false;}
  onChange({...l,[key]:value,...patch});
 };
 const privateVisible=privateEnabled||l.private_percent!==0;
 const partialVisible=partialEnabled||l.deductible_percent!==100;
 const vatVisible=needsVatDecision(l,(selectedCode?.vat_rate||0)*100);
 const recoveryMode=partialVat||(l.vat_recovery_percent!==0&&l.vat_recovery_percent!==100)?'partial':l.vat_recovery_percent===100?'full':'none';
 const expectedVat=invoiceVatFromGross(l.gross,l.tax_rate,selectedCode?.code);
 const mismatch=l.tax_rate>0&&Math.abs(l.tax-expectedVat)>.01;
 const inputVat=country==='AT'?'Input VAT (Vorsteuer)':'Input VAT';
 return <section onInvalidCapture={event=>{const details=(event.target as HTMLElement).closest('details');if(details)details.open=true;}} className="border rounded-xl p-4 space-y-4">
  <div className="flex justify-between items-center gap-3"><h3 className="font-semibold">{multiple?`Subamount ${index+1}`:'Expense and VAT'}</h3>{multiple&&<Button type="button" variant="secondary" onClick={onRemove}>Remove split</Button>}</div>
  <div className="grid sm:grid-cols-2 gap-3">
   <Select label="What kind of expense is this?" aria-label={`Expense account ${index+1}`} error={errors.allocation_account} value={l.account_id} onChange={e=>update('account_id',e.target.value)}><option value="">Choose expense account</option>{accounts.filter(a=>['expense','cogs','asset'].includes(a.type)).map(a=><option key={a.id} value={a.id}>{a.code} · {a.type==='asset'?'[Asset / Anlagevermögen] ':''}{a.name}</option>)}</Select>
   {(multiple||(remainingGross!=null&&Math.abs(remainingGross-l.gross)>.005))&&<Input label="Subamount including VAT" error={errors.allocation_gross} type="number" min={l.restaurant_part?"0":".01"} step=".01" value={l.gross} onChange={e=>update('gross',Number(e.target.value))}/>}
   <Select required={!optionalEmpty&&(requireVatCode||multiple)} label="VAT code" aria-label={`VAT code ${index+1}`} value={l.vat_code_id} onChange={e=>{setPartialVat(false);const code=codes.find(item=>item.id===e.target.value);const rate=code?code.vat_rate*100:0;onChange({...l,vat_code_id:e.target.value,tax_rate:rate,tax:invoiceVatFromGross(l.gross,rate,code?.code),vat_recovery_confirmed:false,reverse_charge_confirmed:false,vat_recovery_percent:0});}}><option value="">{requireVatCode||multiple?'Choose VAT classification (including 0%)':'Manual / no code'}</option>{codes.filter(c=>c.applies_to!=='sales').map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</Select>
   <p className="self-end py-3 text-sm text-gray-600">VAT on receipt: <strong>{Number(l.tax||0).toFixed(2)} {currency}</strong> · {l.tax_rate}%</p>
  </div>
  {accounts.some(a=>a.id===l.account_id&&a.type==='asset')&&<p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Asset / Anlagevermögen: this allocation is recorded on the balance sheet and is excluded from operating expenses in the P&amp;L. Confirm that this is the intended account.</p>}
  {errors.allocation_gross&&!multiple&&<p role="alert" className="text-sm text-red-700">{errors.allocation_gross} Edit the total in Receipt details.</p>}
  <details className="text-sm" open={mismatch||!!errors.allocation_tax}><summary className={`cursor-pointer min-h-11 py-3 ${mismatch?'text-amber-800':'text-blue-700'}`}>{mismatch?'VAT differs from the calculated amount · review':'Edit VAT amount / rate (optional correction)'}</summary><div className="grid sm:grid-cols-2 gap-3"><Input label="VAT rate on receipt (%)" aria-label={`VAT rate ${index+1}`} type="number" min="0" max="100" step=".01" value={l.tax_rate} onChange={e=>update('tax_rate',Number(e.target.value))}/><Input label="VAT amount on receipt" aria-label={`VAT amount ${index+1}`} error={errors.allocation_tax} type="number" min="0" step=".01" value={l.tax} onChange={e=>update('tax',Number(e.target.value))}/></div>{mismatch&&<p className="my-2 text-amber-800">{selfAssessed?'Self-assessed tax is separate; enter zero supplier VAT only after verifying the invoice.':`The total implies ${expectedVat.toFixed(2)} VAT at ${l.tax_rate}%. Compare with the printed receipt.`}</p>}<Button type="button" variant="secondary" onClick={()=>update('tax',expectedVat)}>Calculate VAT from total</Button></details>
  {selfAssessed&&<div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm"><p className="font-semibold">Reverse charge / acquisition · self-assessed VAT</p><p>Supplier invoice amount is the net tax base (no supplier VAT). Self-assessed VAT: <strong>{(Math.round(l.gross*l.tax_rate)/100).toFixed(2)} {currency}</strong>. Confirm eligibility and rate before booking. Mixed private use needs a separate manual review.</p><label className="flex items-start gap-2"><input type="checkbox" checked={l.reverse_charge_confirmed===true} onChange={e=>onChange({...l,reverse_charge_confirmed:e.target.checked,vat_recovery_confirmed:false})}/>I verified the reverse-charge / acquisition treatment and the invoice shows no supplier VAT.</label></div>}
  {vatVisible&&<div className="rounded-lg border p-3 space-y-2"><Select label={selfAssessed?'Recover self-assessed VAT?':`Will you reclaim ${inputVat.toLowerCase()}?`} aria-label={`VAT recovery ${index+1}`} value={partialVat?'partial':l.vat_recovery_confirmed?recoveryMode:''} onChange={e=>{setPartialVat(e.target.value==='partial');onChange({...l,vat_recovery_confirmed:!!e.target.value&&e.target.value!=='partial',vat_recovery_percent:e.target.value==='full'?100:0});}}><option value="">Choose explicitly — not yet reviewed</option><option value="none">No — do not reclaim VAT</option><option value="full">Yes — all eligible VAT on the business share</option><option value="partial">Only part of the VAT on the business share</option></Select>{recoveryMode==='partial'&&<Input label="Recoverable VAT on the business share (%)" aria-label={`VAT recovery percentage ${index+1}`} error={errors.allocation_percentages} type="number" min="0" max="100" step=".01" value={l.vat_recovery_percent} onChange={e=>{const percent=Number(e.target.value);onChange({...l,vat_recovery_percent:percent,vat_recovery_confirmed:e.target.value!==''&&percent>0&&percent<100});}}/>}<p className="text-sm text-gray-500">Confirm your actual entitlement from the document; choosing a VAT code does not establish entitlement.</p></div>}
  <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium min-h-11 py-3">Private share and deductibility</summary>
  <div className="space-y-3 border-t pt-3">
   {receiptPrivatePercent!=null?<p className="text-sm">Receipt-wide Privatanteil: {receiptPrivatePercent}% — applied once to this subamount.</p>:<>
   <label className="flex gap-3 items-center min-h-11"><input type="checkbox" className="w-5 h-5" checked={privateVisible} onChange={e=>{setPrivateEnabled(e.target.checked);if(!e.target.checked)update('private_percent',0);}}/><span>{country==='AT'?'Privatanteil for this subamount':'Part of this receipt is private'}</span></label>
   {privateVisible&&<><Input label="Private share (%)" aria-label={`Private share ${index+1}`} error={errors.allocation_percentages} type="number" min="0" max="100" step=".01" value={l.private_percent} onChange={e=>update('private_percent',Number(e.target.value))}/><p className="text-sm text-gray-500">Enter the personal share. Example: with 10% private use and a fully deductible business remainder, enter 10 here and leave deductibility at 100.</p></>}
   </>}
   <label className="flex gap-3 items-center min-h-11"><input type="checkbox" className="w-5 h-5" checked={partialVisible} onChange={e=>{setPartialEnabled(e.target.checked);if(!e.target.checked)update('deductible_percent',100);}}/><span>The business expense is not fully tax-deductible</span></label>
   {partialVisible&&<><Input label="Tax-deductible business expense (%)" aria-label={`Deductible percentage ${index+1}`} error={errors.allocation_percentages} type="number" min="0" max="100" step=".01" value={l.deductible_percent} onChange={e=>update('deductible_percent',Number(e.target.value))}/><p className="text-sm text-gray-500">Enter the deductible percentage of the business expense: 0 means none, 100 means all. This does not change the private share or VAT recovery.</p></>}
  </div>
  {l.private_percent>0&&l.deductible_percent<100&&<p className="text-sm rounded-lg bg-amber-50 text-amber-900 p-3">Both reductions apply: {l.private_percent}% is private, then {l.deductible_percent}% of the remaining business expense is tax-deductible. Check that you intend both reductions.</p>}
  </details>
  {errors.allocation_values&&<p role="alert" className="text-red-700 text-sm">{errors.allocation_values}</p>}
  {multiple?<Input required={!optionalEmpty} label="Subamount description / dedication" value={l.description} onChange={e=>update('description',e.target.value)} placeholder="Food, beverages, reminder fee…"/>:<details><summary className="cursor-pointer text-sm text-blue-700 min-h-11 py-3">Separate description (optional)</summary><Input label="Line description" value={l.description} onChange={e=>update('description',e.target.value)}/></details>}
  {remainingGross!=null&&remainingGross>0&&Math.abs(remainingGross-l.gross)>.005&&<Button type="button" variant="secondary" onClick={()=>update('gross',remainingGross)}>Use remaining {remainingGross.toFixed(2)} {currency}</Button>}
  <p className="text-sm rounded-lg bg-gray-50 p-3">{(()=>{try{const a=calculatedAmounts||allocationAmounts(l);return `Private ${a.privateAmount.toFixed(2)} · VAT to reclaim ${a.recoverableVat.toFixed(2)} · Tax-deductible expense ${a.deductible.toFixed(2)} · Non-deductible expense ${a.nonDeductible.toFixed(2)} ${currency||''}`;}catch{return 'Check the amounts and percentages above.';}})()}</p>
 </section>;
}

