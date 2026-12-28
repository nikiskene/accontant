import {useState,type ReactNode} from 'react';
import {CheckCircle2,AlertCircle,Circle} from 'lucide-react';
import {Button} from '../Button';
import {tripTotals,type TripExpenseRow} from '../../utils/tripPdf';
import type {TripClosingReadiness,ReceiptClosingCheck} from '../../utils/tripReadiness';
const money=(n:number)=>n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
type Props={loading:boolean;rows:TripExpenseRow[];reportingCurrency:string;editable?:boolean;onEdit?:(row:TripExpenseRow)=>void;readiness:TripClosingReadiness|null;checkError:string;onRefresh:()=>void};
export function TripReceiptsTable({loading,rows,reportingCurrency,editable=false,onEdit,readiness,checkError,onRefresh}:Props) {
 const totals=tripTotals(rows),[expanded,setExpanded]=useState<string|null>(null);
 const checks=new Map<string,ReceiptClosingCheck>(readiness?.rows.map(row=>[row.id,row] as const)||[]);
 const pending=readiness?.rows.filter(check=>check.source==='receipt_inbox'&&!rows.some(row=>row.trip_expense_id===check.id))||[];
 const passed=rows.filter(row=>checks.get(row.trip_expense_id)?.issues.length===0).length;
 const columns=editable?5:4;
 return <div className="border rounded-xl overflow-hidden">
  <div className="p-3 border-b space-y-2">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Overview · {rows.length} expense(s)</h3><Button size="sm" variant="ghost" disabled={loading} onClick={onRefresh}>{loading?'Checking…':'Refresh checks'}</Button></div>
   <p className="text-sm font-medium">{totals.missing?'Company total pending':`Total (${reportingCurrency}): ${money(totals.total)}`}</p>
   {Object.keys(totals.native).some(currency=>currency!==reportingCurrency)&&<p className="text-xs text-gray-600">{Object.entries(totals.native).map(([currency,value])=>`${currency} ${money(value)}`).join(' · ')}</p>}
   <p className="text-xs text-gray-600">{loading?'Checking required data and trip closing rules…':readiness?`${passed}/${rows.length} visible receipts have complete required data. Green means current closing checks pass; verify the receipt facts yourself.`:checkError||'Closing checks have not run yet.'}</p>
   {readiness?.trip_issues.length? <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-950"><strong>Before closing this trip:</strong><ul className="mt-1 list-disc pl-4 space-y-1">{readiness.trip_issues.map(issue=><li key={issue}>{issue}</li>)}</ul>{pending.length>0&&<a className="mt-2 inline-block text-blue-700 underline" href={`/receipt-inbox?receipt=${pending[0].id}`}>Review linked receipts</a>}</div>:null}
   {!loading&&readiness&&!readiness.ready&&!readiness.trip_issues.length&&<p className="text-xs text-amber-900">Open the amber markers below to see what each receipt needs.</p>}
  </div>
  {loading?<p className="p-4 text-sm">Checking saved receipts…</p>:!rows.length?<p className="p-4 text-sm">Add a receipt using the form, or select this trip when booking a receipt in the inbox.</p>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-xs text-gray-500"><th className="p-2 text-left"><span className="sr-only">Closing check</span></th><th className="p-2 text-left">Date</th><th className="p-2 text-left">Receipt</th><th className="p-2 text-right">Amount</th>{editable&&<th className="p-2"><span className="sr-only">Edit</span></th>}</tr></thead>
   <tbody>{rows.map(row=>{
    const check=checks.get(row.trip_expense_id),issues=[...(check?.issues||[]),...(readiness?.trip_issues||[])];
    const known=!!readiness&&!!check,ready=known&&issues.length===0;
    const label=ready?(readiness?.closed?'Posted; current checks pass':'Ready: current closing checks pass'):known?issues.join(' '):'Not checked';
    return <TripReceiptRow key={row.trip_expense_id} row={row} columns={columns} expanded={expanded===row.trip_expense_id} status={<button type="button" className={`min-h-11 min-w-11 flex items-center justify-center ${ready?'text-green-700':known?'text-amber-700':'text-gray-400'}`} aria-label={label} title={label} aria-expanded={expanded===row.trip_expense_id} onClick={()=>setExpanded(expanded===row.trip_expense_id?null:row.trip_expense_id)}>{ready?<CheckCircle2 className="h-5 w-5"/>:known?<AlertCircle className="h-5 w-5"/>:<Circle className="h-5 w-5"/>}</button>} detail={ready?'Required receipt data and current trip closing checks pass. Closing checks run again when you close the trip.':known?issues.join(' '):checkError||'Refresh checks before relying on this receipt’s status.'} action={editable?(row.source==='receipt_inbox'?<a className="text-blue-700 underline text-xs" href={`/receipt-inbox?receipt=${row.trip_expense_id}`}>Edit</a>:row.source==='trip_allowance'?<span className="text-xs text-gray-500">Use allowances</span>:<Button size="sm" variant="ghost" onClick={()=>onEdit?.(row)}>Edit</Button>):null}/>;
   })}</tbody></table></div>}
 </div>;
}
function TripReceiptRow({row,columns,expanded,status,detail,action}:{row:TripExpenseRow;columns:number;expanded:boolean;status:ReactNode;detail:string;action:ReactNode}) {
 return <><tr className="border-t align-top"><td className="p-1">{status}</td><td className="px-2 py-3 text-xs whitespace-nowrap">{row.expense_date}</td><td className="px-2 py-3 min-w-28"><p className="font-medium">{row.merchant||'Supplier missing'}</p><p className="text-xs text-gray-600 line-clamp-2" title={row.description||undefined}>{row.description||'Description missing'}</p></td><td className="px-2 py-3 whitespace-nowrap text-right text-xs"><p className="font-medium">{money(Number(row.gross_amount))} {row.currency}</p>{row.currency!==row.reporting_currency&&<p className="text-gray-500">{row.amount_company==null?'Rate needed':`${money(Number(row.amount_company))} ${row.reporting_currency}`}</p>}</td>{action&&<td className="p-1">{action}</td>}</tr>{expanded&&<tr className="bg-gray-50"><td colSpan={columns} className="px-3 py-2 text-xs text-gray-700">{detail}</td></tr>}</>;
}
