import {useEffect,useState} from 'react';
export type Language='de'|'en';
const read=():Language=>localStorage.getItem('samly-language')==='en'?'en':'de';
export function useLanguage(){
 const [language,setValue]=useState<Language>(read);
 useEffect(()=>{const update=()=>setValue(read());window.addEventListener('samly-language',update);window.addEventListener('storage',update);return()=>{window.removeEventListener('samly-language',update);window.removeEventListener('storage',update);};},[]);
 const setLanguage=(value:Language)=>{localStorage.setItem('samly-language',value);window.dispatchEvent(new Event('samly-language'));};
 return {language,setLanguage,t:(de:string,en:string)=>language==='de'?de:en};
}
export function LanguageSwitcher(){const {language,setLanguage}=useLanguage();return <div className="flex gap-1" role="group" aria-label="Sprache / Language">{(['de','en']as const).map(value=><button type="button" key={value} aria-pressed={language===value} className={`min-h-11 rounded px-3 text-sm ${language===value?'bg-white text-black':'border border-gray-500'}`} onClick={()=>setLanguage(value)}>{value.toUpperCase()}</button>)}</div>;}
