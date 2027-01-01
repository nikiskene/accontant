import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { categories, kinds, ruleMatches, type SpendingRow, type SpendingRule } from '../../../supabase/functions/_shared/personal-spending';

const field = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm';
export function SpendingRules({ rows, rules, ready, disabled, seed, onSave, onDelete }: { rows: SpendingRow[]; rules: SpendingRule[]; ready: boolean; disabled: boolean; seed: SpendingRow | null; onSave: (rule: Omit<SpendingRule, 'id'>) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [pattern, setPattern] = useState(''), [mode, setMode] = useState<SpendingRule['match_mode']>('exact'), [scope, setScope] = useState<SpendingRule['match_scope']>('merchant');
  const [category, setCategory] = useState(''), [kind, setKind] = useState(''), [included, setIncluded] = useState('keep'), [applies, setApplies] = useState('all');
  useEffect(() => { if (seed) { setPattern(seed.merchant); setMode('exact'); setScope('merchant'); setCategory(seed.category); setKind(''); setIncluded('keep'); setApplies('all'); } }, [seed]);
  const normalized = pattern.trim().replace(/\s+/g, ' ').toLowerCase();
  const draft: Omit<SpendingRule, 'id'> = { label: pattern.trim() || 'Spending rule', pattern: normalized, match_mode: mode, match_scope: scope, applies_to_kind: applies, set_category: category || null, set_kind: kind || null, set_included: included === 'keep' ? null : included === 'include' };
  const matches = normalized.length >= 2 ? rows.filter(r => ruleMatches(draft, r)) : [];
  const hasAction = !!category || !!kind || included !== 'keep';
  return <section className="rounded-xl border border-gray-200 bg-white p-4 sm:p-6" id="spending-rules">
    <h2 className="font-semibold">Learn from one expense</h2><p className="mt-1 text-sm text-gray-500">Save a category or exclusion once, preview matching transactions across your statements, and reuse it for future imports. Rules affect Personal Spending only.</p>
    {!ready && <p className="mt-3 text-sm text-amber-700">Apply the supplied spending-audit SQL to enable saved rules and source verification.</p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="grid gap-1 text-sm">Match text<input className={field} maxLength={150} value={pattern} onChange={e => setPattern(e.target.value)} placeholder="Choose Rule beside an expense, or enter a merchant" /></label>
      <label className="grid gap-1 text-sm">Match<select className={field} value={mode} onChange={e => setMode(e.target.value as SpendingRule['match_mode'])}><option value="exact">Equals</option><option value="prefix">Starts with</option><option value="contains">Contains</option></select></label>
      <label className="grid gap-1 text-sm">Look in<select className={field} value={scope} onChange={e => setScope(e.target.value as SpendingRule['match_scope'])}><option value="merchant">Merchant</option><option value="transaction_text">Merchant and description</option><option value="kind">Transaction type</option></select></label>
      <label className="grid gap-1 text-sm">Category<select className={field} value={category} onChange={e => setCategory(e.target.value)}><option value="">Keep current category</option>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Transaction type<select className={field} value={kind} onChange={e => setKind(e.target.value)}><option value="">Keep current type</option>{kinds.map(k => <option key={k}>{k}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Include in analysis<select className={field} value={included} onChange={e => setIncluded(e.target.value)}><option value="keep">Keep current setting</option><option value="exclude">Exclude</option><option value="include">Include</option></select></label>
      <label className="grid gap-1 text-sm">Apply to current types<select className={field} value={applies} onChange={e => setApplies(e.target.value)}><option value="all">All types</option>{kinds.map(k => <option key={k}>{k}</option>)}</select></label>
    </div>
    <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm"><p><strong>{matches.length}</strong> matching transactions across all uploaded statements, including those still awaiting confirmation.</p><ul className="mt-2 space-y-1 text-xs text-gray-600">{matches.slice(0, 5).map(r => <li key={r.id}>{r.booked_date} · {r.merchant} · {r.currency} {Number(r.amount).toFixed(2)} · {r.kind}</li>)}</ul></div>
    <Button className="mt-3" disabled={disabled || !ready || normalized.length < 2 || !hasAction} onClick={() => {
      if (matches.length && !window.confirm(`Apply this rule to ${matches.length} transactions across your uploaded statements and remember it for future imports?`)) return;
      void onSave(draft);
    }}>Save and apply rule</Button>
    <div className="mt-5 space-y-2 border-t pt-4">{rules.map(r => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 p-3 text-sm"><div><p className="font-medium">{r.label}</p><p className="text-xs text-gray-600">{r.match_scope.replace('_', ' ')} {r.match_mode} “{r.pattern}”{r.set_category ? ` · ${r.set_category}` : ''}{r.set_kind ? ` · ${r.set_kind}` : ''}{r.set_included === false ? ' · Excluded' : r.set_included === true ? ' · Included' : ''}</p></div><Button size="sm" variant="ghost" disabled={disabled} onClick={() => { if (window.confirm('Stop remembering this rule? Existing corrections will stay as they are.')) void onDelete(r.id); }}>Forget rule</Button></div>)}{!rules.length && <p className="text-xs text-gray-500">No saved rules yet.</p>}</div>
    <p className="mt-3 text-xs text-gray-500">More specific rules take priority on future imports. Changing transaction type can affect refunds; use “Apply to current types” to limit a type correction. Forgetting a rule does not undo earlier corrections.</p>
  </section>;
}
