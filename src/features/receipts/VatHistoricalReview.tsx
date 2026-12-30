import {useState} from 'react';
import {Button} from '../../components/Button';
import {exportRowsToCSV} from '../../utils/exportCsv';

type ReviewRow={
 receipt_id:string;allocation_no:number;transaction_id:string;revision:number;document_date:string;vendor:string;
 vat_code:string;vat_rate:number;currency:string;fx_rate:number|null;receipt_net_amount:number;receipt_vat_amount:number;
 receipt_gross_amount:number;private_percent:number;deductible_percent:number;recovery_percent:number|null;review_required:boolean;review_note:string;
};
const keyOf=(row:ReviewRow)=>`${row.receipt_id}:${row.allocation_no}:${row.revision}`;
const money=(n:number|null)=>n==null?'—':Number(n).toFixed(2);
const selfAssessed=(row:ReviewRow)=>['AT-RC-IN20','AT-IG-IN20'].includes(row.vat_code);
export function VatHistoricalReview({rows,legalName,currency}:{rows:ReviewRow[];legalName:string;currency:string}){
 const [choices,setChoices]=useState<Record<string,string>>({});
 const [pendingOnly,setPendingOnly]=useState(true);
 const taxable=rows.filter(row=>Number(row.vat_rate)>0||Number(row.receipt_vat_amount)>0||row.vat_code==='UNCLASSIFIED');
 const list=pendingOnly?taxable.filter(row=>row.review_required||row.vat_code==='UNCLASSIFIED'):taxable;
 const proposed=(row:ReviewRow)=>{const v=choices[keyOf(row)];if(v==null||v.trim()===''||!Number.isFinite(Number(v))||Number(v)<0||Number(v)>100||selfAssessed(row)||row.vat_code==='UNCLASSIFIED')return null;return Number(v);};
 const reviewed=taxable.filter(row=>proposed(row)!==null);
 const estimate=(row:ReviewRow,pct:number)=>Math.round(Number(row.receipt_vat_amount)*(1-Number(row.private_percent)/100)*pct)/100;
 return <section className="space-y-4 p-5">
  <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">Review only. Your choices are not saved to the ledger. Export the proposed recovery percentages for approval, including receipt IDs and revisions. Reverse-charge or unclassified receipts need individual review before a correction is prepared.</div>
  <div className="flex flex-wrap gap-3 justify-between items-center"><label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={pendingOnly} onChange={e=>setPendingOnly(e.target.checked)}/>Only unconfirmed or unclassified allocations</label><p className="text-sm">{list.length} shown · {reviewed.length} proposals</p><Button variant="secondary" disabled={!reviewed.length} onClick={()=>exportRowsToCSV('vat_review_proposals',reviewed.map(row=>({...row,proposed_recovery_percent:proposed(row),estimated_recovery_in_receipt_currency:estimate(row,proposed(row)!)})),{legalName,currency:'Original receipt currency per row; company '+currency})}>Export proposals</Button></div>
  {!list.length?<p className="text-gray-500">No allocations match this filter.</p>:<div className="overflow-auto"><table className="min-w-full text-sm"><thead className="bg-gray-50 text-left"><tr>{['Receipt / date','VAT code','Currency','Net','Receipt VAT','Gross','Private %','Deductible %','Saved recovery %','Proposed recovery %','Estimated recovery','Review'].map(h=><th key={h} className="px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead><tbody>{list.map(row=>{const key=keyOf(row),pct=proposed(row),manual=selfAssessed(row)||row.vat_code==='UNCLASSIFIED';return <tr key={key} className="border-t align-top"><td className="p-3"><a className="font-medium text-blue-700 underline" href={`/receipt-inbox?receipt=${encodeURIComponent(row.receipt_id)}`} target="_blank" rel="noreferrer">{row.vendor||'Receipt'}</a><p className="text-gray-500 whitespace-nowrap">{row.document_date} · allocation {row.allocation_no}</p></td><td className="p-3 whitespace-nowrap">{row.vat_code}</td><td className="p-3">{row.currency}</td><td className="p-3">{money(row.receipt_net_amount)}</td><td className="p-3">{money(row.receipt_vat_amount)}</td><td className="p-3">{money(row.receipt_gross_amount)}</td><td className="p-3">{row.private_percent}</td><td className="p-3">{row.deductible_percent}</td><td className="p-3">{row.recovery_percent??'—'}</td><td className="p-3">{manual?'Manual review':<input aria-label={`Proposed VAT recovery for ${row.vendor} allocation ${row.allocation_no}`} type="number" min="0" max="100" step="0.01" value={choices[key]??''} placeholder="Review" className="w-24 rounded border p-2" onChange={e=>setChoices(c=>({...c,[key]:e.target.value}))}/>}</td><td className="p-3">{pct===null?'—':money(estimate(row,pct))}</td><td className="p-3 min-w-48">{row.review_note||'Recovery choice recorded'}</td></tr>;})}</tbody></table></div>}
 </section>;
}
