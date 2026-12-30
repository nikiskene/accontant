// Load the local SIL-licensed font only for reports that contain Chinese text.
let cached:Promise<string>|null=null;
export function chinesePdfFont(){
 if(!cached)cached=(async()=>{
  const response=await fetch('/fonts/NotoSansSC-Regular.ttf');
  if(!response.ok)throw new Error('The Chinese report font could not load. Check your connection and retry.');
  const bytes=new Uint8Array(await response.arrayBuffer());let binary='';
  for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  return btoa(binary);
 })().catch(error=>{cached=null;throw error;});
 return cached;
}
