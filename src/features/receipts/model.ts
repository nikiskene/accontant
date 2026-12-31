export interface Allocation {
 vat_recovery_confirmed?: boolean; reverse_charge_confirmed?: boolean; description_inherited?: boolean; restaurant_part?: '20'|'10'|'tip';
 account_id: string; vat_code_id: string; description: string; gross: number; tax: number; tax_rate: number;
 private_percent: number; deductible_percent: number; vat_recovery_percent: number;
}
export interface Booking {
 non_cash_reviewed?:boolean; payment_review_reason?:string; cost_center_id?:string|null; receipt_private_percent?:number|null; lines: Allocation[]; counter_account_id: string; vat_account_id: string; private_account_id: string;
 nondeductible_account_id: string; fx_rate: number; tax_reason: string; duplicate_override_reason: string;
}
export interface Receipt {
 receipt_reference?:string|null; id: string; inbox_date?:string|null; inbox_tab?:string; inbox_date_source?:string; booking_posted?:boolean|null; trip_id?: string|null; trip_expense_category?:string; file_bucket?: string; workspace_id: string|null; supplier_id: string|null; email_id: string|null; receiving_alias: string|null; vendor: string|null;
 invoice_number: string|null; document_date: string|null; due_date: string|null; currency: string|null;
 gross_amount: number|null; description: string; booking: Partial<Booking>; status: string; revision: number;
 filename: string|null; file_path: string|null; duplicate_status: string; review_reasons: string[];
 failure_reason: string|null; confidence: Record<string,number>; transaction_id: string|null; extraction?: Record<string,unknown>;
}
export const isSelfAssessedVat=(code?:string)=>code==='AT-RC-IN20'||code==='AT-IG-IN20';
export const invoiceVatFromGross=(gross:number,rate:number,code?:string)=>isSelfAssessedVat(code)?0:Math.round(gross*rate/(100+rate)*100)/100;
export const freshVatReview=(booking:Booking):Booking=>({...booking,lines:booking.lines.map(l=>({...l,vat_recovery_confirmed:false,reverse_charge_confirmed:false}))});
export const needsVatDecision=(line:Allocation,rate=0)=>line.tax>0||line.tax_rate>0||rate>0;
export const emptyLine = (): Allocation => ({account_id:'',vat_code_id:'',description:'',gross:0,tax:0,tax_rate:0,private_percent:0,deductible_percent:100,vat_recovery_percent:0,vat_recovery_confirmed:false,reverse_charge_confirmed:false});
export function bookingFor(r: Receipt): Booking {
 return {counter_account_id:'',vat_account_id:'',private_account_id:'',nondeductible_account_id:'',fx_rate:0,tax_reason:'',duplicate_override_reason:'',...r.booking,lines:r.booking.lines?.length?r.booking.lines:[{...emptyLine(),gross:Number(r.gross_amount||0)}]};
}
export function allocationAmounts(l: Allocation, privateAmountOverride?:number) {
 const cents=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
 for(const n of [l.gross,l.tax,l.private_percent,l.deductible_percent,l.vat_recovery_percent]) if(!Number.isFinite(n)) throw new Error('Enter valid numbers');
 if(l.gross<0||l.tax<0||l.tax>l.gross||[l.private_percent,l.deductible_percent,l.vat_recovery_percent].some(n=>n<0||n>100))throw new Error('Invalid allocation');
 const privateAmount=privateAmountOverride===undefined?cents(l.gross*l.private_percent/100):privateAmountOverride;
 if(!Number.isFinite(privateAmount)||privateAmount<0||privateAmount>l.gross)throw new Error('Invalid private share');
 const assessedVat=l.reverse_charge_confirmed?cents(l.gross*l.tax_rate/100):0;
 if(l.reverse_charge_confirmed&&(l.tax!==0||privateAmount!==0))throw new Error('Review reverse charge separately; invoice VAT and private share must be zero');
 const recoverableVat=Math.min(cents((l.tax+assessedVat)*(1-l.private_percent/100)*l.vat_recovery_percent/100),cents(l.gross-privateAmount+assessedVat));
 const businessExpense=cents(l.gross-privateAmount+assessedVat-recoverableVat);
 const deductible=cents(businessExpense*l.deductible_percent/100);
 return {privateAmount,recoverableVat,businessExpense,deductible,nonDeductible:cents(businessExpense-deductible)};
}

export const moneyCents=(value:number)=>Math.round((value+Number.EPSILON)*100);
export function splitMatchesTotal(lines:Allocation[],gross:number){return Number.isFinite(gross)&&gross>0&&moneyCents(gross)===lines.reduce((sum,line)=>sum+moneyCents(line.gross),0);}
// Largest remainders preserve the receipt-wide private share exactly to the cent.
export function receiptPrivateAmounts(lines:Allocation[],percent:number){
 if(!Number.isFinite(percent)||percent<0||percent>100||Math.abs(percent*100-Math.round(percent*100))>1e-8)throw new Error('Privatanteil must be between 0 and 100, with up to two decimals');
 const bp=BigInt(Math.round(percent*100)),denom=10000n;
 const values=lines.map((line,index)=>{if(!Number.isFinite(line.gross)||line.gross<0)throw new Error('Invalid subamount');const cents=BigInt(moneyCents(line.gross)),raw=cents*bp;return {index,cents,whole:raw/denom,remainder:raw%denom};});
 const target=(values.reduce((sum,item)=>sum+item.cents,0n)*bp+5000n)/denom;
 let remaining=target-values.reduce((sum,item)=>sum+item.whole,0n);
 const ranked=[...values].sort((a,b)=>a.remainder===b.remainder?a.index-b.index:a.remainder>b.remainder?-1:1);
 for(const item of ranked){if(remaining<=0n)break;item.whole++;remaining--;}
 return values.map(item=>Number(item.whole)/100);
}
export function receiptAllocationAmounts(booking:Booking){
 const percent=booking.receipt_private_percent;
 const shares=percent==null?null:receiptPrivateAmounts(booking.lines,percent);
 return booking.lines.map((line,index)=>allocationAmounts(percent==null?line:{...line,private_percent:percent},shares?.[index]));
}

// Keep copied purposes linked until the user explicitly edits that subamount.
export function inheritAllocationPurpose(booking:Booking,purpose:string):Booking {
 let changed=false;
 const lines=booking.lines.map(line=>{
  if(line.description_inherited===false || (line.description_inherited!==true && line.description.trim()))return line;
  if(line.description===purpose && line.description_inherited===true)return line;
  changed=true;return {...line,description:purpose,description_inherited:true};
 });
 return changed?{...booking,lines}:booking;
}

export const isUnusedRestaurantLine=(line:Allocation)=>!!line.restaurant_part&&line.gross===0&&line.tax===0;
export const bookingForPosting=(booking:Booking):Booking=>({...booking,lines:booking.lines.filter(line=>!isUnusedRestaurantLine(line))});

export function requiresNonCashReview(receipt:Receipt|null){const payment=receipt?.extraction?.payment as {method?:string;review_required?:boolean}|undefined;return !!payment&&(payment.review_required===true||['miles','points','mixed'].includes(payment.method||''));}

