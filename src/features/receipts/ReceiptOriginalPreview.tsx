import {useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {Button} from '../../components/Button';
import {Modal} from '../../components/Modal';
import type {Receipt} from './model';
type Preview={url:string;kind:'pdf'|'image';name:string}|{text:string;kind:'text';name:string};
export function ReceiptOriginalPreview({receipt,expanded,onClose}:{receipt:Receipt;expanded:boolean;onClose:()=>void}){
 const [preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[reload,setReload]=useState(0);
 useEffect(()=>{let active=true,objectUrl='';const abort=new AbortController();setPreview(null);setError('');
  if(!receipt.file_path&&!receipt.email_id){setError('Kein gespeichertes Original / No saved original.');return;}
  setLoading(true);
  void(async()=>{try{
   const {data,error}=await supabase.functions.invoke('receipt-source',{body:{id:receipt.id,action:'preview'}});
   if(error||data?.error){let message=data?.error||error?.message;try{const details=await error?.context?.json();message=details?.error||message;}catch{}throw new Error(message||'Original could not be loaded');}
   if(typeof data?.text==='string'){if(active)setPreview({kind:'text',text:data.text,name:data.filename||'Source email'});return;}
   if(typeof data?.url!=='string')throw new Error('No source URL returned');
   const response=await fetch(data.url,{signal:abort.signal});if(!response.ok)throw new Error(`Original returned ${response.status}`);
   const limit=20*1024*1024;if(Number(response.headers.get('content-length')||0)>limit)throw new Error('Original exceeds the 20 MB preview limit');
   const reader=response.body?.getReader();if(!reader)throw new Error('Original has no content');const chunks:Uint8Array[]=[];let size=0;
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw new Error('Original exceeds the 20 MB preview limit');}chunks.push(value);}
   if(!active)return;const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
   const signature=new TextDecoder('latin1').decode(bytes.slice(0,1024));let mime='',kind:'pdf'|'image'='image';
   if(signature.includes('%PDF-')){mime='application/pdf';kind='pdf';}
   else if(bytes[0]===0xff&&bytes[1]===0xd8)mime='image/jpeg';
   else if(bytes[0]===0x89&&signature.slice(1,4)==='PNG')mime='image/png';
   else if(signature.startsWith('GIF8'))mime='image/gif';
   else if(signature.startsWith('RIFF')&&signature.slice(8,12)==='WEBP')mime='image/webp';
   else if(/\.(txt|eml|csv)$/i.test(receipt.filename||'')){setPreview({kind:'text',text:new TextDecoder().decode(bytes.slice(0,200000)),name:receipt.filename||'Original'});return;}
   else throw new Error('Dieses Format kann nicht sicher angezeigt werden. Original herunterladen oder Quell-E-Mail öffnen. / Preview unavailable for this format.');
   objectUrl=URL.createObjectURL(new Blob([bytes],{type:mime}));setPreview({url:objectUrl,kind,name:receipt.filename||'Original'});
  }catch(error){if(active&&!abort.signal.aborted)setError(error instanceof Error?error.message:String(error));}finally{if(active)setLoading(false);}})();
  return()=>{active=false;abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[receipt.id,receipt.file_path,receipt.email_id,reload]);
 const content=(large=false)=><div className={`overflow-auto rounded-lg bg-gray-100 ${large?'h-[75vh]':'h-[75vh] min-h-[420px]'}`}>
  {loading&&<p role="status" className="p-5">Original wird geladen / Loading original…</p>}
  {error&&<div className="p-5 space-y-3"><p role="status">{error}</p><Button variant="secondary" onClick={()=>setReload(value=>value+1)}>Erneut laden / Retry</Button></div>}
  {preview?.kind==='image'&&<img src={preview.url} alt={preview.name} className="h-auto w-full object-contain"/>}
  {preview?.kind==='pdf'&&<iframe src={preview.url+'#view=FitH'} title={preview.name} className="h-full w-full border-0"/>}
  {preview?.kind==='text'&&<pre className="whitespace-pre-wrap break-words p-4 text-sm">{preview.text}</pre>}
 </div>;
 return <aside id="receipt-original-preview" className="min-w-0 self-start sticky top-2 rounded-xl border bg-white p-3 space-y-3"><div className="flex justify-between gap-3 items-center"><h3 className="font-semibold">Original · Vorschau / Preview</h3><span className="text-xs text-gray-500">PDF / Bild / Image</span></div><p className="text-xs text-gray-500 break-all">{receipt.filename||'Original / Source email'}</p>{content()}{expanded&&<Modal isOpen title="Original · Vorschau / Preview" size="xl" onClose={onClose}>{content(true)}</Modal>}</aside>;
}
