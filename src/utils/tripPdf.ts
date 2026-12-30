import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {supabase} from '../lib/supabase';

export type TripExpenseRow = {
 trip_expense_id:string; expense_date:string; merchant:string|null; description:string|null;
 gross_amount:string|number; currency:string; amount_company:string|number|null;
 reporting_currency:string; status:string; source:string; invoice_number?:string|null;
};
export type TripRowLike = {id:string;name:string;status:string;start_date:string;end_date:string};
const money=(n:number)=>n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
export function tripTotals(rows:TripExpenseRow[]) {
 const native:Record<string,number>={};let total=0,missing=0;
 for(const row of rows){native[row.currency]=(native[row.currency]||0)+Number(row.gross_amount);if(row.amount_company==null||!Number.isFinite(Number(row.amount_company)))missing++;else total+=Number(row.amount_company);}
 return {native,total,missing};
}
export async function loadTripRows(workspaceId:string,tripId:string):Promise<TripExpenseRow[]> {
 const {data,error}=await supabase.rpc('trip_report_rows',{p_workspace_id:workspaceId,p_trip_id:tripId});
 if(error)throw error;
 const rows=(data||[]) as TripExpenseRow[];
 const receipts=rows.filter(row=>row.source==='receipt_inbox');
 for(let offset=0;offset<receipts.length;offset+=100){const {data:references,error:referenceError}=await supabase.from('receipt_candidates').select('id,receipt_reference,invoice_number').eq('workspace_id',workspaceId).in('id',receipts.slice(offset,offset+100).map(row=>row.trip_expense_id));if(referenceError)throw referenceError;for(const reference of references||[]){const row=receipts.find(item=>item.trip_expense_id===reference.id);if(row)row.invoice_number=[reference.receipt_reference,reference.invoice_number?`Supplier: ${reference.invoice_number}`:''].filter(Boolean).join(' / ');}}
 return rows.sort((a,b)=>a.expense_date.localeCompare(b.expense_date)||a.trip_expense_id.localeCompare(b.trip_expense_id));
}
export async function downloadTripPdf(params:{workspaceId:string;tripId:string;trip:TripRowLike|null;rows:TripExpenseRow[]}) {
 const {workspaceId,tripId}=params;
 // Always reload: a report must not combine cached detail rows with newer database totals.
 const [{data:company,error:companyError},{data:trip,error:tripError},rows]=await Promise.all([
  supabase.from('workspaces').select('legal_name,base_currency,vat_trn').eq('id',workspaceId).single(),
  supabase.from('trips').select('name,purpose,destination,start_date,end_date,status').eq('workspace_id',workspaceId).eq('id',tripId).single(),
  loadTripRows(workspaceId,tripId),
 ]);
 if(companyError)throw companyError;if(tripError)throw tripError;
 const totals=tripTotals(rows),base=company.base_currency;
 const doc=new jsPDF({unit:'mm',format:'a4',putOnlyUsedFonts:true}),left=18,right=192,width=174;
 let pdfFont='helvetica';
 if(/[\u3400-\u9fff\uf900-\ufaff]/.test(JSON.stringify([company,trip,rows]))){const {chinesePdfFont}=await import('./chinesePdfFont');const font=await chinesePdfFont();doc.addFileToVFS('NotoSansSC-Regular.ttf',font);doc.addFont('NotoSansSC-Regular.ttf','NotoSansSC','normal');pdfFont='NotoSansSC';}
 let y=17;
 const text=(value:string,size=10,bold=false)=>{doc.setFont(pdfFont,pdfFont==='helvetica'&&bold?'bold':'normal');doc.setFontSize(size);const lines=doc.splitTextToSize(value,width)as string[];for(const line of lines){if(y+size*.45>276){doc.addPage();y=17;}doc.text(line,left,y);y+=size*.45;}y+=3;};
 text(company.legal_name,12,true);
 if(company.vat_trn)text(`Tax number: ${company.vat_trn}`,9);
 text('Travel expenses report',16,true);
 text(trip.name,12,true);
 text(`${trip.start_date} to ${trip.end_date} | ${trip.destination||'Destination not recorded'} | ${trip.status==='filed'?'CLOSED':trip.status==='draft'?'OPEN':'READY TO CLOSE'}`);
 text(`Business purpose: ${trip.purpose||'Not recorded'}`);
 text('Gross receipt totals are shown below. Tax deductions and VAT recovery follow the reviewed accounting entries.',9);
 text(`Entity: ${company.legal_name} | Reporting currency: ${base} | ${rows.length} expense(s)`);
 if(trip.status!=='filed')text('DRAFT - close this trip before using it as a final expense report.',10,true);
 text(`Totals in original currencies: ${Object.entries(totals.native).map(([currency,value])=>`${money(value)} ${currency}`).join(' | ')||'No expenses'}`);
 text(totals.missing?`Company total pending: ${totals.missing} expense(s) need an exchange rate. No complete total is available.`:`Total (${base}): ${money(totals.total)}`,11,true);
 autoTable(doc,{
  startY:y+2,margin:{left,right:18,bottom:18},theme:'striped',
  head:[['Date','Invoice number','Supplier','Description','Original amount',base]],
  body:rows.map(row=>[row.expense_date,row.invoice_number||'—',row.merchant||'-',row.description||'-',`${money(Number(row.gross_amount))} ${row.currency}`,row.amount_company==null?'Rate needed':money(Number(row.amount_company))]),
  styles:{font:pdfFont,fontStyle:'normal',fontSize:8,cellPadding:2,overflow:'linebreak'},
  headStyles:{font:pdfFont,fontStyle:pdfFont==='helvetica'?'bold':'normal'},columnStyles:{0:{cellWidth:20},1:{cellWidth:32},2:{cellWidth:30},3:{cellWidth:39},4:{cellWidth:29,halign:'right'},5:{cellWidth:24,halign:'right'}},
 });
 const pages=doc.getNumberOfPages(),stamp=new Date().toLocaleString();
 for(let page=1;page<=pages;page++){doc.setPage(page);doc.setFont(pdfFont,'normal');doc.setFontSize(8);doc.setTextColor(100);doc.text(`Generated ${stamp}`,left,287);doc.text(`${page}/${pages}`,right,287,{align:'right'});}
 const name=trip.name.replace(/[^\w-]+/g,'_').slice(0,60)||'Trip';
 doc.save(`Travel_Expenses_${name}_${trip.start_date}_to_${trip.end_date}.pdf`);
}
