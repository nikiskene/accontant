import {invoiceCountryCode,record} from './details.ts';
import type {Row} from './core.ts';
const text=(v:unknown)=>String(v??'').trim();
const present=(r:Row)=>Object.fromEntries(Object.entries(r).filter(([,v])=>text(v)!==''));
export const addressSchemes: Record<string,string> = {'0235':'UAE TIN','9914':'Austria VAT ID','9915':'Austria government organisation ID','9930':'Germany VAT ID','0204':'Germany Leitweg-ID','9959':'US EIN','0088':'Global Location Number (GLN)','0060':'D-U-N-S'};
export function endpointDefaults(buyer:Row, country:unknown):Row {
  const result={...buyer,country:invoiceCountryCode(buyer.country||country)};
  const address=text(buyer.electronic_address);
  const combined=/^(\d{4}):(.+)$/.exec(address);
  if(combined) return {...result,scheme:combined[1],electronic_address:combined[2].trim()};
  if(!text(buyer.scheme)) {
    if(result.country==='AT'&&/^ATU\d{8}$/i.test(address)) return {...result,scheme:'9914'};
    if(result.country==='DE'&&/^DE\d{9}$/i.test(address)) return {...result,scheme:'9930'};
    if(result.country==='US'&&/^\d{2}-\d{7}$/.test(address)) return {...result,scheme:'9959'};
    if(result.country==='AE'&&/^1\d{9}$/.test(address)&&address===text(buyer.tin)) return {...result,scheme:'0235'};
  }
  return result;
}
// Only stable customer identity and payment method are reusable. Dates, PO,
// exchange rates, tax treatment, delivery and transaction flags are invoice-specific.
export function invoiceDefaults(customer:Row, metadata:Row={}, previous:Row={}):Row {
  let identity:Row={};
  const profile=record(customer.einvoice_profile);
  for(const layer of [record(previous.buyer),{...profile,country:profile.country||customer.country},record(metadata.buyer)]) {
    // Endpoint and scheme belong together. A replacement address must not keep
    // the previous address's scheme when its own type is unknown.
    if(text(layer.electronic_address)&&text(layer.electronic_address)!==text(identity.electronic_address)) identity={...identity,scheme:''};
    identity={...identity,...present(layer)};
  }
  const buyer=endpointDefaults(identity,customer.country);
  return {...metadata,buyer,payment_means:metadata.payment_means||previous.payment_means||''};
}
