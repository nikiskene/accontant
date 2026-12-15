import {Input} from '../../components/Input';
import {Select} from '../../components/Select';
import {Button} from '../../components/Button';
import type {Row} from './core';
import {text} from './core';
import {addressSchemes,endpointDefaults} from './defaults';
export function BuyerFields({buyer,onChange,vatNumber}:{buyer:Row;onChange:(buyer:Row)=>void;vatNumber?:unknown}) {
 const set=(key:string,value:string)=>{
  const next={...buyer,[key]:value};
  onChange(endpointDefaults(next,buyer.country));
 };
 const preferred:Record<string,string>={AT:'9914',DE:'9930',US:'9959',AE:'0235'};
 const schemes=Object.entries(addressSchemes).sort(([a],[b])=>Number(b===preferred[text(buyer.country)])-Number(a===preferred[text(buyer.country)]));
 const fallback=buyer.routing==='uae_fallback'||buyer.routing==='export_fallback';
 return <div className="space-y-3"><div className="grid sm:grid-cols-2 gap-4">
 <Select label="Customer type" value={text(buyer.type)} onChange={e=>set('type',e.target.value)}><option value="">Confirm customer type</option><option value="business">Business</option><option value="consumer">Consumer</option></Select>
 <Input label="Customer country code" value={text(buyer.country)} onChange={e=>set('country',e.target.value)}/>
 <Select label="Electronic invoice routing" value={text(buyer.routing)} onChange={e=>set('routing',e.target.value)}><option value="">Confirm how this customer receives invoices</option><option value="peppol">Registered Peppol address</option>{buyer.country==='AE'?<option value="uae_fallback">UAE buyer has not implemented e-invoicing</option>:<option value="export_fallback">Foreign buyer is not registered in Peppol</option>}</Select>
 <Input label="Confirmed customer TIN" value={text(buyer.tin)} onChange={e=>set('tin',e.target.value)}/>
 {!fallback&&<><Input label="Electronic address or full scheme:address" value={text(buyer.electronic_address)} onChange={e=>set('electronic_address',e.target.value)}/><Select label="Electronic address scheme" value={text(buyer.scheme)} onChange={e=>set('scheme',e.target.value)}><option value="">Choose identifier type</option>{schemes.map(([code,label])=><option key={code} value={code}>{code} — {label}</option>)}{text(buyer.scheme)&&!addressSchemes[text(buyer.scheme)]&&<option value={text(buyer.scheme)}>{text(buyer.scheme)} — saved scheme</option>}</Select><Input label="Other scheme code (four digits)" maxLength={4} inputMode="numeric" value={text(buyer.scheme)} onChange={e=>set('scheme',e.target.value.replace(/\D/g,''))}/></>}
 {['registration_number','registration_type','registration_authority','passport_country'].map(key=><Input key={key} label={({registration_number:'Legal registration number',registration_type:'Registration type (actual foreign type or TL / EID / PAS / CD)',registration_authority:'Registration issuing authority',passport_country:'Passport issuing country, if applicable'})[key]} value={text(buyer[key])} onChange={e=>set(key,e.target.value)}/>)}
 </div>{fallback?<p className="text-sm text-gray-600">The applicable fallback address and scheme 0235 are filled automatically. Use this only when the customer is not registered for Peppol.</p>:<p className="text-sm text-gray-600">Use the customer’s registered identifier. Country alone does not determine its scheme. Paste a full Peppol ID to fill both fields.</p>}
 {buyer.routing==='peppol'&&['AT','DE'].includes(text(buyer.country))&&text(vatNumber)&&<Button type="button" variant="secondary" onClick={()=>onChange(endpointDefaults({...buyer,scheme:'',electronic_address:text(vatNumber)},buyer.country))}>Use customer VAT ID as registered address</Button>}
 {buyer.country==='AE'&&/^1\d{9}$/.test(text(buyer.tin))&&<Button type="button" variant="secondary" onClick={()=>onChange({...buyer,scheme:'0235',electronic_address:buyer.tin})}>Use confirmed UAE TIN address</Button>}
 </div>;
}
