import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
export const eur=(value:unknown)=>Number(value||0).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2});
export function printTable(title:string,company:string,columns:string[],rows:(string|number)[][],note:string,file:string){
 const pdf=new jsPDF({orientation:columns.length>6?'landscape':'portrait'});pdf.setFontSize(15);pdf.text(title,14,18);pdf.setFontSize(10);pdf.text(company,14,25);pdf.setFontSize(8);const lines=pdf.splitTextToSize(note,pdf.internal.pageSize.getWidth()-28);pdf.text(lines,14,32);
 autoTable(pdf,{startY:36+lines.length*4,head:[columns],body:rows,styles:{fontSize:8,cellPadding:2},margin:{left:14,right:14},didDrawPage:()=>{pdf.setFontSize(8);pdf.text(new Date().toLocaleString('de-AT'),14,pdf.internal.pageSize.getHeight()-8);}});pdf.save(file);
}
export function downloadJson(value:unknown,name:string){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
