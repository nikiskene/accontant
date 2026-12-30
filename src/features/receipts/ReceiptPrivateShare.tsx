import {Input} from '../../components/Input';
import type {Booking} from './model';
export function ReceiptPrivateShare({booking,onChange}:{booking:Booking;onChange:(booking:Booking)=>void}){
 const enabled=booking.receipt_private_percent!=null;
 const set=(percent:number|null)=>onChange({...booking,receipt_private_percent:percent,lines:booking.lines.map(line=>({...line,private_percent:percent??line.private_percent,vat_recovery_confirmed:false,reverse_charge_confirmed:false}))});
 return <section className="rounded-xl border bg-blue-50 p-4 space-y-3"><label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5" checked={enabled} onChange={e=>set(e.target.checked?booking.lines.every(line=>line.private_percent===booking.lines[0]?.private_percent)?booking.lines[0]?.private_percent||0:0:null)}/>Use one Privatanteil percentage for the whole receipt</label>{enabled?<><Input label="Private share of the receipt total (%)" type="number" min="0" max="100" step=".01" value={booking.receipt_private_percent??0} onChange={e=>set(Number(e.target.value))}/><p className="text-sm">Applied once across all subamounts, with cent rounding balanced to the receipt-wide private share. The private share is excluded from the business expense and VAT recovery.</p></>:<p className="text-sm text-gray-600">Use one percentage for the whole receipt, or set different private shares in the individual subamounts below.</p>}</section>;
}

