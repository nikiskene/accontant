import { useState } from 'react';
import { Library } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../contexts/AppContext';
import { Button } from '../../components/Button';
import type { Statement } from '../../../supabase/functions/_shared/personal-spending';

type BankSource = { id: string; workspace_id: string; institution_name: string; file_name: string; file_sha256: string; statement_from: string | null; statement_to: string | null; currency: string; status: string };
export function ReuseBankStatements({ imports, disabled, onUse }: { imports: Statement[]; disabled: boolean; onUse: (id: string) => Promise<void> }) {
  const { workspaces } = useApp();
  const [open, setOpen] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState(''), [search, setSearch] = useState('');
  const [sources, setSources] = useState<BankSource[]>([]);
  async function load() {
    setOpen(true); setLoading(true); setError('');
    try {
      const all: BankSource[] = [];
      for (let offset = 0; ; offset += 1000) {
        // Existing bank-statement RLS limits this list to permitted workspaces.
        const { data, error } = await supabase.from('bank_statement_imports').select('id,workspace_id,institution_name,file_name,file_sha256,statement_from,statement_to,currency,status').not('status', 'in', '(uploaded,rejected)').order('created_at', { ascending: false }).order('id').range(offset, offset + 999);
        if (error) throw error;
        all.push(...(data || [])); if (!data || data.length < 1000) break;
      }
      setSources(all);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load existing bank statements.'); }
    finally { setLoading(false); }
  }
  const available = sources.filter(s => `${s.file_name} ${s.institution_name} ${s.statement_from} ${s.statement_to} ${workspaces.find(w => w.id === s.workspace_id)?.legal_name || ''}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-semibold"><Library className="h-5 w-5 text-blue-600" />Use existing bank statements</h2><Button variant="secondary" disabled={disabled || loading} onClick={() => open ? setOpen(false) : void load()}>{open ? 'Close picker' : 'Choose from tax / bank uploads'}</Button></div>
    <p className="mt-2 text-sm text-gray-500">Reuse transactions already extracted in Statement Imports. No second upload, file copy or AI extraction. Your spending review stays separate from the tax records.</p>
    {open && <div className="mt-4 space-y-3">
      <p className="text-xs text-gray-500">Choose only accounts relevant to your spending. Business rows start excluded; known transfers and card repayments do not count as spending. Incoming amounts start as income—check genuine refunds. Categories start as Other. Tax-side corrections made later do not automatically update the spending copy.</p>
      <div className="flex flex-wrap items-center gap-3"><input aria-label="Search existing bank statements" className="rounded-lg border px-3 py-2 text-sm" value={search} onChange={e => setSearch(e.target.value)} placeholder="Bank, filename, company or year" /><Button size="sm" variant="ghost" disabled={disabled || loading} onClick={() => void load()}>Refresh list</Button></div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {loading ? <p className="text-sm text-gray-500">Loading existing statements…</p> : <div className="max-h-80 divide-y overflow-auto">{available.map(s => { const used = imports.some(i => i.source_bank_import_id === s.id || i.file_hash === s.file_sha256.toLowerCase()); const workspace = workspaces.find(w => w.id === s.workspace_id); return <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="break-all text-sm font-medium">{s.file_name}</p><p className="text-xs text-gray-500">{s.institution_name} · {workspace?.trade_name || workspace?.legal_name || 'Accessible company'} · {s.currency}{s.statement_from ? ` · ${s.statement_from} – ${s.statement_to}` : ''} · {s.status.replace('_', ' ')}</p></div><Button size="sm" disabled={disabled || used} onClick={() => void onUse(s.id)}>{used ? 'Already in spending' : 'Use in spending'}</Button></div>; })}{!available.length && <p className="py-3 text-sm text-gray-500">No extracted statements found. Upload and extract them once in Statement Imports, then refresh this list.</p>}</div>}
    </div>}
  </section>;
}
