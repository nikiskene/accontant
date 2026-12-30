import {forwardRef,useId,useImperativeHandle,useRef,useState} from 'react';
import type {Account,VatCode} from '../../lib/types';
import {ReceiptAllocation} from './ReceiptAllocation';
import {allocationAmounts,isSelfAssessedVat,needsVatDecision,emptyLine,inheritAllocationPurpose,isUnusedRestaurantLine,moneyCents,receiptAllocationAmounts,splitMatchesTotal,type Allocation,type Booking} from './model';

export interface ReceiptSplitEditorHandle { validate:()=>boolean }
interface Props {
 booking:Booking; purpose:string; total:number; currency:string|null; country?:string;
 accounts:Account[]; codes:VatCode[]; errors:Record<string,string>; requireVatCode?:boolean;
 onChange:(booking:Booking)=>void;
}
function lineIssues(line:Allocation,props:Props):string[] {
 if(isUnusedRestaurantLine(line))return [];
 const issues:string[]=[];
 if(!Number.isFinite(line.gross)||line.gross<=0||Math.abs(line.gross*100-moneyCents(line.gross))>1e-8)issues.push('Enter a positive subamount to the cent.');
 if(!props.accounts.some(a=>a.id===line.account_id&&a.is_active&&['expense','cogs','asset'].includes(a.type)))issues.push('Choose an expense account.');
 if((props.requireVatCode||props.booking.lines.length>1||line.vat_code_id)&&!props.codes.some(c=>c.id===line.vat_code_id&&c.applies_to!=='sales'))issues.push('Choose a purchase VAT code.');
 if(props.booking.lines.length>1&&!line.description.trim())issues.push('Enter the business purpose or a separate dedication.');
 if(!Number.isFinite(line.tax)||Math.abs(line.tax*100-moneyCents(line.tax))>1e-8)issues.push('Enter VAT to the cent.');
 const code=props.codes.find(c=>c.id===line.vat_code_id);
 if(needsVatDecision(line,(code?.vat_rate||0)*100)&&line.vat_recovery_confirmed!==true)issues.push('Explicitly choose VAT recovery.');
 if(isSelfAssessedVat(code?.code)){
  if(line.reverse_charge_confirmed!==true||line.tax!==0||Number(props.booking.receipt_private_percent??line.private_percent)!==0||line.tax_rate!==Number(code?.vat_rate)*100)issues.push('Verify the reverse-charge invoice, rate and zero private share.');
 }else if(line.reverse_charge_confirmed)issues.push('Review the VAT classification again.');
 try{allocationAmounts(line);}catch{issues.push('Check VAT, private share and deduction percentages.');}
 return issues;
}
export const ReceiptSplitEditor=forwardRef<ReceiptSplitEditorHandle,Props>(function ReceiptSplitEditor(props,ref){
 const {booking,total,currency,country,accounts,codes,onChange}=props;
 const [active,setActive]=useState(0),[showErrors,setShowErrors]=useState(false),[templateError,setTemplateError]=useState('');
 const panel=useRef<HTMLDivElement>(null),id=useId();
 const index=Math.min(active,Math.max(0,booking.lines.length-1)),multiple=booking.lines.length>1;
 const issues=booking.lines.map(line=>lineIssues(line,props));
 useImperativeHandle(ref,()=>({validate:()=>{
  const first=issues.findIndex(items=>items.length>0);
  if(first<0)return true;
  setShowErrors(true);setActive(first);window.setTimeout(()=>{panel.current?.scrollIntoView({block:'nearest'});panel.current?.focus();},0);return false;
 }}));
 const allocated=booking.lines.reduce((sum,line)=>sum+moneyCents(line.gross),0),difference=moneyCents(total)-allocated;
 const matched=splitMatchesTotal(booking.lines,total),restaurant=booking.lines.some(line=>line.restaurant_part);
 const write=(lines:Allocation[])=>onChange(inheritAllocationPurpose({...booking,lines},props.purpose));
 const add=()=>{setActive(booking.lines.length);write([...booking.lines,{...emptyLine(),private_percent:booking.receipt_private_percent??0,gross:Math.max(0,difference/100)}]);};
 const restaurantChange=(checked:boolean)=>{
  setTemplateError('');
  if(!checked){write(booking.lines.map(({restaurant_part,...line})=>line));return;}
  const account=accounts.find(a=>a.code==='7650'&&a.is_active&&a.type==='expense');
  const vat=['AT-V20','AT-V10','AT-V0'].map(code=>codes.find(c=>c.code===code&&c.applies_to!=='sales'));
  if(!account||vat.some((code,i)=>!code||Math.abs(code.vat_rate-[.2,.1,0][i])>1e-8)){
   setTemplateError('Restaurant setup needs active expense account 7650 and purchase VAT codes AT-V20 (20%), AT-V10 (10%) and AT-V0 (0%) in this company.');return;
  }
  if(booking.lines.some(line=>line.gross!==0||line.tax!==0)||booking.lines.length>1){
   if(!window.confirm('Replace the current subamounts with empty 20%, 10% and Trinkgeld lines? The receipt total and main details stay unchanged.'))return;
  }
  write((['20','10','tip'] as const).map((part,i)=>({...emptyLine(),restaurant_part:part,account_id:account.id,vat_code_id:vat[i]!.id,tax_rate:vat[i]!.vat_rate*100,private_percent:booking.receipt_private_percent??0})));
  setActive(0);setShowErrors(false);
 };
 let amounts:ReturnType<typeof receiptAllocationAmounts>=[];try{amounts=receiptAllocationAmounts(booking);}catch{}
 const label=(line:Allocation,i:number)=>line.restaurant_part==='tip'?'Trinkgeld':line.restaurant_part?`${line.tax_rate}% VAT`:`${i+1} · ${line.tax_rate}% VAT`;
 const line=booking.lines[index];
 return <section className="space-y-3" aria-label="Expense subamounts">
  {country==='AT'&&<div className="rounded-lg border bg-slate-50 p-3"><label className="flex items-center gap-3 min-h-11 font-medium"><input type="checkbox" className="h-5 w-5" checked={restaurant} onChange={event=>restaurantChange(event.target.checked)}/>This is a restaurant receipt</label>{restaurant&&<p className="text-sm text-gray-600">Account 7650 · Enter the gross amounts shown on the receipt. Trinkgeld uses 0% VAT. Empty restaurant lines are left out when booking. VAT recovery and deductibility remain editable below.</p>}{templateError&&<p role="alert" className="text-sm text-red-700">{templateError}</p>}</div>}
  <div className="sticky top-0 z-10 rounded-lg border bg-white p-3 shadow-sm flex flex-wrap justify-between gap-2 text-sm" role="status"><span>Receipt <strong>{Number(total||0).toFixed(2)} {currency}</strong> · Allocated <strong>{(allocated/100).toFixed(2)}</strong></span><span className={matched?'text-green-800':'text-amber-800'}>{matched?'✓ Matches exactly':`Difference ${(difference/100).toFixed(2)} ${currency||''}`}</span></div>
  {multiple&&<div className="flex items-center gap-2 overflow-x-auto pb-1"><div role="tablist" aria-label="Subamounts" className="flex gap-2">{booking.lines.map((item,i)=><button key={i} id={`${id}-tab-${i}`} aria-controls={`${id}-panel-${i}`} role="tab" type="button" aria-selected={index===i} tabIndex={index===i?0:-1} onKeyDown={event=>{let next=i;if(event.key==='ArrowRight')next=(i+1)%booking.lines.length;else if(event.key==='ArrowLeft')next=(i+booking.lines.length-1)%booking.lines.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=booking.lines.length-1;else return;event.preventDefault();setActive(next);document.getElementById(`${id}-tab-${next}`)?.focus();}} onClick={()=>setActive(i)} className={`min-h-11 whitespace-nowrap rounded-lg border px-3 py-2 text-left text-sm ${index===i?'border-blue-600 bg-blue-50 text-blue-900':'bg-white hover:bg-gray-50'}`}><span className="font-medium">{label(item,i)}</span><span className="ml-2">{Number(item.gross||0).toFixed(2)} {currency}</span><span className="ml-2" title={isUnusedRestaurantLine(item)?'Unused; omitted when booking':issues[i].length?'Fields need attention':'Subamount fields complete'}>{isUnusedRestaurantLine(item)?'—':issues[i].length?'⚠':'✓'}</span></button>)}</div><button type="button" onClick={add} className="min-h-11 shrink-0 rounded-lg border px-3 text-sm text-blue-700">+ Add</button></div>}
  {line&&<div ref={panel} tabIndex={-1} role={multiple?'tabpanel':undefined} id={`${id}-panel-${index}`} aria-labelledby={multiple?`${id}-tab-${index}`:undefined} className="outline-none">
   {showErrors&&issues[index].length>0&&<p role="alert" className="mb-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{issues[index].join(' ')}</p>}
   <ReceiptAllocation key={index} value={country==='AT'&&booking.receipt_private_percent!=null?{...line,private_percent:booking.receipt_private_percent}:line} index={index} multiple={multiple} optionalEmpty={isUnusedRestaurantLine(line)} requireVatCode={props.requireVatCode} country={country} currency={currency} accounts={accounts} codes={codes} errors={props.errors} receiptPrivatePercent={country==='AT'?booking.receipt_private_percent:null} calculatedAmounts={amounts[index]} remainingGross={(moneyCents(total)-booking.lines.reduce((sum,item,i)=>sum+(i===index?0:moneyCents(item.gross)),0))/100} onChange={value=>write(booking.lines.map((item,i)=>i===index?value:item))} onRemove={()=>{write(booking.lines.filter((_,i)=>i!==index));setActive(Math.max(0,index-1));}}/>
  </div>}
  {!multiple&&<button type="button" onClick={add} className="min-h-11 rounded-lg border px-3 text-sm text-blue-700">+ Add subamount / VAT rate</button>}
 </section>;
});

