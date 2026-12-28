import {FormEvent,useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
import {Button} from '../components/Button';
import {Input} from '../components/Input';
import {Select} from '../components/Select';
import { Building2, ChevronRight, Plus } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

export function CompanySwitcher() {
  const { user, workspaces, workspaceId, selectWorkspace, taxYears, selectedTaxYearId } = useApp();

  const [creating,setCreating]=useState(false),[name,setName]=useState(''),[template,setTemplate]=useState(''),[owned,setOwned]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [year,setYear]=useState(taxYears.find(y=>y.id===selectedTaxYearId)?.label||String(new Date().getFullYear()));
  useEffect(()=>{if(user)void supabase.from('workspace_members').select('workspace_id').eq('user_id',user.id).eq('role','owner').then(({data,error:failure})=>{if(failure)setError(failure.message);else setOwned((data||[]).map(row=>row.workspace_id));});},[user?.id]);
  const create=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');try{const {data,error:failure}=await supabase.rpc('add_samly_company',{p_legal_name:name.trim(),p_template_workspace_id:template,p_tax_year:Number(year)});if(failure)throw failure;localStorage.setItem('accounting-workspace-id',data as string);window.location.assign('/company-profile');}catch(e){setError(e instanceof Error?e.message:String(e));setBusy(false);}};

  const open = (id: string) => {
    selectWorkspace(id);
    window.history.pushState({}, '', '/dashboard');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div className="max-w-5xl mx-auto py-10">
      <div className="mb-8">
        <p className="text-sm font-semibold text-blue-600 uppercase tracking-wide">Accounting platform</p>
        <h1 className="text-4xl font-bold text-gray-950 mt-2">Choose a company</h1>
        <p className="text-gray-600 mt-2">Each legal entity has its own ledger, tax settings, documents and numbering.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {workspaces.map((company) => (
          <button key={company.id} onClick={() => open(company.id)}
            className="text-left bg-white border border-gray-200 rounded-2xl p-6 shadow-sm hover:border-blue-400 hover:shadow-md transition">
            <div className="flex items-start justify-between">
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
                <Building2 className="w-6 h-6" />
              </div>
              <ChevronRight className="w-5 h-5 text-gray-400" />
            </div>
            <h2 className="text-xl font-semibold mt-5">{company.trade_name || company.legal_name}</h2>
            <p className="text-sm text-gray-500 mt-1">{company.country} · {company.base_currency}</p>
            {company.id === workspaceId && <p className="text-xs text-blue-600 mt-4">Last opened</p>}
          </button>
        ))}
        <div className="border border-dashed border-gray-300 rounded-2xl p-6 text-gray-600">
          <Plus className="w-6 h-6 mb-4" /><h2 className="font-semibold text-gray-900">Add company</h2><p className="mt-2 text-sm">Create a separate ledger and receipt address. Copy the chart and VAT configuration from a company you own in the same country. Review the tax setup before booking.</p>
          {!creating?<Button className="mt-4" onClick={()=>setCreating(true)}>Add company</Button>:<form onSubmit={create} className="mt-4 space-y-4"><Input label="Legal company name" value={name} onChange={e=>setName(e.target.value)} required maxLength={160}/><Select label="Accounting template / country" value={template} onChange={e=>setTemplate(e.target.value)} required><option value="">Choose a company you own</option>{workspaces.filter(w=>owned.includes(w.id)&&['AT','AE'].includes(w.country)).map(w=><option key={w.id} value={w.id}>{w.legal_name} · {w.country} · {w.base_currency}</option>)}</Select><Input label="First tax year" type="number" min={2000} max={2100} required value={year} onChange={e=>setYear(e.target.value)}/><p className="text-sm">Only chart and VAT configuration are copied. Complete this company's legal details and review accounts and tax codes before using it.</p><div className="flex gap-3"><Button disabled={busy}>{busy?'Creating…':'Create company'}</Button><Button type="button" variant="secondary" disabled={busy} onClick={()=>setCreating(false)}>Cancel</Button></div></form>}{error&&<p role="alert" className="mt-3 text-red-700">{error}</p>}
        </div>
      </div>
    </div>
  );
}
