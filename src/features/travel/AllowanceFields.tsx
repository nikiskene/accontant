import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../contexts/AppContext';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import rates from './rates.json';

export type AllowanceInputs = {
  rate_key?: string; region?: string; departure?: string; return?: string;
  nights?: number; lodging_mode?: string; overnight_costs_confirmed?: boolean;
  eligible_business_trip?: boolean; prior_days_at_location?: number;
  visit_pattern?: string; established_location?: boolean; meals?: number[];
  provided_costs_deduction?: number;
};

export function AllowanceFields({country,value,onChange,disabled=false}:{country:string;value:AllowanceInputs;onChange:(v:AllowanceInputs)=>void;disabled?:boolean}) {
  const {workspaceId}=useApp();
  const [policy,setPolicy]=useState<{daily_uae_gcc:number;daily_international:number;effective_from:string}|null>(null);
  useEffect(()=>{let active=true;setPolicy(null);if(country==='AE'&&workspaceId)void supabase.from('trip_travel_policies').select('daily_uae_gcc,daily_international,effective_from').eq('workspace_id',workspaceId).maybeSingle().then(({data})=>{if(active)setPolicy(data);});return()=>{active=false;};},[country,workspaceId]);
  const set=(patch:Partial<AllowanceInputs>)=>onChange({...value,...patch});
  const rate=rates.find(r=>r.key===value.rate_key);
  if (!['AT','AE'].includes(country)) return null;
  return <div className="space-y-3 rounded-lg border p-4">
    <h3 className="font-semibold">Daily &amp; overnight allowances</h3>
    {country==='AT'?<>
      <Select label="Destination rate (Austrian rules)" value={value.rate_key || ''} disabled={disabled} onChange={e=>set({rate_key:e.target.value})}>
        <option value="">Choose country / special city</option>{rates.map(r=><option key={r.key} value={r.key}>{r.label}</option>)}
      </Select>
      {rate&&<p className="text-sm">Daily rate €{rate.daily.toFixed(2)} · Overnight rate €{rate.nightly.toFixed(2)}. Verified for 2025–2026.</p>}
    </>:<>
      <Select label="Destination region" value={value.region || ''} disabled={disabled} onChange={e=>set({region:e.target.value})}><option value="">Choose region</option><option value="uae_gcc">UAE / GCC (AE, SA, BH, KW, OM, QA)</option><option value="international">Elsewhere</option></Select>
      <p className="text-sm text-gray-600">{policy?`Company policy: AED ${Number(policy.daily_uae_gcc).toFixed(2)}/day UAE/GCC · AED ${Number(policy.daily_international).toFixed(2)}/day elsewhere. Applies to trips starting on or after ${policy.effective_from}. `:''}An approved company policy supplies the daily rate. Hotels and flights use actual receipts; there is no statutory UAE overnight flat rate.</p>
    </>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Input type="datetime-local" label={`Allowance start (${country==='AT'?'Vienna':'Dubai'} time)`} value={value.departure || ''} disabled={disabled} onChange={e=>set({departure:e.target.value})}/>
      <Input type="datetime-local" label={`Allowance end (${country==='AT'?'Vienna':'Dubai'} time)`} value={value.return || ''} disabled={disabled} onChange={e=>set({return:e.target.value})}/>
    </div>
    {country==='AT'?<>
      <p className="text-xs text-gray-600">For foreign travel use departure from / arrival in Austria for the period abroad. Split different country rates and calendar years into separate trips. Domestic connecting portions need separate review.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Visits to this location" value={value.visit_pattern || 'consecutive'} disabled={disabled} onChange={e=>set({visit_pattern:e.target.value})}><option value="consecutive">Consecutive / regularly recurring (5 days)</option><option value="irregular">Irregular visits (15 days)</option></Select>
        <Input type="number" min="0" max="366" label="Prior days at this location" value={value.prior_days_at_location || 0} disabled={disabled} onChange={e=>set({prior_days_at_location:Number(e.target.value)})}/>
      </div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!value.established_location} disabled={disabled} onChange={e=>set({established_location:e.target.checked})}/>This location is already a regular place of work</label>
      <Input label="Provided lunches/dinners per 24-hour period (e.g. 0,2,1)" value={(value.meals || []).join(',')} disabled={disabled} onChange={e=>set({meals:e.target.value===''?[]:e.target.value.split(',').map(x=>Number(x.trim()))})}/>
      <Select label="Accommodation" value={value.lodging_mode || 'actual_receipts'} disabled={disabled} onChange={e=>set({lodging_mode:e.target.value})}><option value="actual_receipts">Actual hotel receipts / no flat claim</option><option value="flat_rate">Overnight flat rate (no hotel receipt claim)</option></Select>
      {value.lodging_mode==='flat_rate'&&<><Input type="number" min="0" label="Actual overnight stays" value={value.nights || 0} disabled={disabled} onChange={e=>set({nights:Number(e.target.value)})}/><label className="flex gap-2 text-sm"><input type="checkbox" checked={!!value.overnight_costs_confirmed} disabled={disabled} onChange={e=>set({overnight_costs_confirmed:e.target.checked})}/>These stays incurred accommodation costs and are not also claimed through hotel receipts or supplied free.</label></>}
    </>:<><Input type="number" min="0" step="0.01" label="Deduction for separately provided meals/incidentals (AED)" value={value.provided_costs_deduction || 0} disabled={disabled} onChange={e=>set({provided_costs_deduction:Number(e.target.value)})}/><p className="text-xs text-gray-600">The daily company rate is prorated by actual hours / 24. Meals and incidentals covered by it cannot also be claimed as receipts.</p></>}
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!value.eligible_business_trip} disabled={disabled} onChange={e=>set({eligible_business_trip:e.target.checked})}/>{country==='AT'?'Business travel at least 25 km from the usual workplace; prior visits and provided meals have been included.':'This is business travel under the company MD policy; private costs and overlapping claims are excluded.'}</label>
  </div>;
}
