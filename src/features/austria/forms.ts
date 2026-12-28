import vatFields from './vatPdfFields2026.json';
import {PDFDocument,PDFTextField,StandardFonts,rgb} from 'pdf-lib';
import catalogue from './catalogue2026.json';
export type FormCode='E1'|'E1a'|'U1';
export const officialSource='https://www.bmf.gv.at/services/finanzonline/informationen-fuer-softwarehersteller/softwarehersteller-jahreserklaerungen.html';
export const fields2026=catalogue as Record<FormCode,{code:string;label:string;pdfField:string;page:number}[]>;
export const suggestedE1a=(code:string):string=>code==='7900'?'':code.startsWith('4')?'9040':code==='6580'?'9225':code.startsWith('70')?'9130':code.startsWith('732')||code.startsWith('733')?'9170':/^73[4-7]/.test(code)?'9160':/^74[0-7]/.test(code)?'9180':code.startsWith('748')||code.startsWith('749')?'9190':/^75[0-3]/.test(code)?'9110':/^76[5-9]/.test(code)?'9200':code.startsWith('782')?'9210':code.startsWith('82')?'9220':'9230';
export function effectiveValues(data:any){
 const map=new Map<string,any>();
 for(const row of data.calculated||[])map.set(`${row.form}/${row.code}`,{...row,reviewed:false,reason:''});
 for(const row of data.values||[]){const key=`${row.form}/${row.code}`,previous=map.get(key);if(row.value!=null)map.set(key,{...row,value:Number(row.value)});else if(previous)map.set(key,{...previous,reviewed:row.reviewed,reason:row.reason});}
 return [...map.values()];
}
export async function exportOfficialForm(formCode:FormCode,data:any,legalName:string){
 const response=await fetch(`/forms/at/2026/${formCode}.pdf`);if(!response.ok)throw new Error('Official PDF could not be loaded');
 const pdf=await PDFDocument.load(await response.arrayBuffer());const form=pdf.getForm();const font=await pdf.embedFont(StandardFonts.Helvetica);
 const write=(name:string,value:string)=>{const field=form.getFieldMaybe(name);if(!field||!(field instanceof PDFTextField))return;const textField=field as ReturnType<typeof form.getTextField>;textField.setText(value);textField.updateAppearances(font);};
 for(const item of effectiveValues(data).filter(row=>row.form===formCode)){
  const field=fields2026[formCode].find(entry=>entry.code===item.code);if(!field)throw new Error(`Unknown 2026 field ${item.code}`);
  write(field.pdfField,Number(item.value).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false}));
 }
 if(formCode==='U1'){
  const rates:Record<string,number>={'022':.2,'029':.1,'006':.13,'124':.049,'037':.19,'052':.1,'007':.07,'072':.2,'073':.1,'008':.13,'125':.049,'088':.19};
  for(const item of effectiveValues(data).filter(row=>row.form==='U1')){const field=(vatFields as Record<string,string>)[item.code];if(field)write(field,(Math.round(Number(item.value)*rates[item.code]*100)/100).toLocaleString('de-AT',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false}));}
 }
 const profile=data.profile||{};const taxNumber=(profile.tax_number||'').replace(/\D/g,'');
 if(taxNumber.length===9){write('Zahl02_1',taxNumber.slice(0,2));write('Zahl02_2',taxNumber.slice(2));}
 if(formCode==='U1'){write('Text06',legalName);write('Text06a',profile.business_address||'');if(profile.vat_prepayment!=null){write('Zahl596',Number(profile.vat_prepayment).toFixed(2).replace('.',','));const total=effectiveValues(data).find(row=>row.form==='U1'&&row.code==='095');if(total)write('Zahl597',(Number(total.value)+Number(profile.vat_prepayment)).toFixed(2).replace('.',','));}}
 else{write('Text06',profile.last_name||'');write('Text06a',profile.first_name||'');write('Zahl07_01',profile.sv_number||'');if(!profile.sv_number&&profile.birth_date)write('Zahl07_03',profile.birth_date.split('-').reverse().join(''));if(formCode==='E1a'){write('Text22',profile.postcode||'');write('Text23',profile.business_address||'');write('Text24',['A','AT'].includes(profile.country)?'':profile.country||'');}if(formCode==='E1'){write('Text17',profile.street||'');write('Text17_01',profile.house_number||'');write('Text17_06_plz',profile.postcode||'');write('Text17_07',profile.city||'');write('Text17_05',profile.country||'');}}
 const draft=!!data.blockers?.length;
 for(const page of pdf.getPages())page.drawText(draft?'SAMLY 2026 - ENTWURF / DRAFT - Angaben vervollstaendigen':'SAMLY 2026 - Gepruefte Vorbereitung / reviewed preparation',{x:25,y:10,size:7,font,color:draft?rgb(.7,.1,.1):rgb(.3,.3,.3)});
 const bytes=await pdf.save({updateFieldAppearances:false});const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=`${formCode}_2026_${draft?'Entwurf':'Vorbereitung'}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
