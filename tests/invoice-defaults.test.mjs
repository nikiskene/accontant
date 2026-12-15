import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceDefaults,endpointDefaults} from '../src/features/einvoicing/defaults.ts';
import {invoiceCountryCode} from '../src/features/einvoicing/details.ts';
test('country names normalize without treating address schemes as countries',()=>{
 for(const [name,code] of [['Austria','AT'],['Österreich','AT'],['Germany','DE'],['Deutschland','DE'],['USA','US'],['United States','US'],['Canada','CA'],['Schweden','SE'],['UK','GB']])assert.equal(invoiceCountryCode(name),code);
 assert.equal(invoiceCountryCode('unknown place'),'UNKNOWN PLACE');
});
test('identifier determines scheme, never country alone',()=>{
 assert.equal(endpointDefaults({electronic_address:'ATU12345678'},'Austria').scheme,'9914');
 assert.equal(endpointDefaults({electronic_address:'DE123456789'},'Germany').scheme,'9930');
 assert.equal(endpointDefaults({electronic_address:'12-3456789'},'US').scheme,'9959');
 assert.equal(endpointDefaults({},'AT').scheme,undefined);
 assert.equal(endpointDefaults({electronic_address:'1234567890123'},'AT').scheme,undefined);
 assert.deepEqual(endpointDefaults({electronic_address:'0088:1234567890123'},'Austria'),{country:'AT',scheme:'0088',electronic_address:'1234567890123'});
 assert.equal(endpointDefaults({scheme:'0088',electronic_address:'ATU12345678'},'AT').scheme,'0088');
});
test('explicit invoice overrides customer profile which overrides previous identity; transaction fields never copied',()=>{
 const previous={buyer:{scheme:'9914',electronic_address:'ATU11111111',registration_number:'old'},payment_means:'30',purchase_order:'OLD-PO',buyer_reference:'OLD-REF',exchange_rate:'4.0',supply_date:'2026-01-01',transaction_type:'00000001',details:{delivery:{city:'Old city'}}};
 const customer={country:'Austria',einvoice_profile:{electronic_address:'ATU22222222',scheme:'9914'}};
 const result=invoiceDefaults(customer,{buyer:{registration_number:'override'}},previous);
 assert.equal(result.buyer.electronic_address,'ATU22222222');assert.equal(result.buyer.registration_number,'override');assert.equal(result.buyer.country,'AT');assert.equal(result.payment_means,'30');
 for(const key of ['purchase_order','buyer_reference','exchange_rate','supply_date','transaction_type','details'])assert.equal(result[key],undefined);
 assert.deepEqual(previous.details,{delivery:{city:'Old city'}});
});
test('changing an endpoint cannot inherit an unrelated scheme from the previous invoice',()=>{
 const result=invoiceDefaults({country:'AT',einvoice_profile:{electronic_address:'1234567890123'}},{},{buyer:{scheme:'9914',electronic_address:'ATU11111111'}});
 assert.equal(result.buyer.scheme,'');
 const explicit=invoiceDefaults({country:'AT',einvoice_profile:{electronic_address:'1234567890123',scheme:'0088'}},{},{buyer:{scheme:'9914',electronic_address:'ATU11111111'}});
 assert.equal(explicit.buyer.scheme,'0088');
});
test('current customer country supersedes historical country while a draft override wins',()=>{
 assert.equal(invoiceDefaults({country:'Germany'},{},{buyer:{country:'AT'}}).buyer.country,'DE');
 assert.equal(invoiceDefaults({country:'Germany'},{buyer:{country:'US'}},{buyer:{country:'AT'}}).buyer.country,'US');
});
