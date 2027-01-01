import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Upload, Sparkles, Download, ExternalLink, Trash2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useApp } from '../contexts/AppContext';
import { Button } from '../components/Button';
import { ReuseBankStatements } from '../features/spending/ReuseBankStatements';
import { SpendingRules } from '../features/spending/SpendingRules';
import { analysisPayload, categories, kinds, spendingCoverage, spendingHash, summarize, validDate, type Insight, type SpendingRow, type SpendingRule, type Statement } from '../../supabase/functions/_shared/personal-spending';

const field = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm disabled:opacity-50';
const panel = 'rounded-xl border border-gray-200 bg-white p-4 sm:p-6';
const money = (n: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);
const check = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

export function PersonalSpending() {
  const { user } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const pauseExtraction = useRef(false);
  const initialPeriodSelected = useRef(false);
  const [imports, setImports] = useState<Statement[]>([]), [rows, setRows] = useState<SpendingRow[]>([]), [insights, setInsights] = useState<Insight[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear())), [month, setMonth] = useState(''), [currency, setCurrency] = useState('');
  const [account, setAccount] = useState(''), [files, setFiles] = useState<File[]>([]), [goals, setGoals] = useState(''), [savedGoals, setSavedGoals] = useState('');
  const [reviewId, setReviewId] = useState(''), [reviewChecked, setReviewChecked] = useState(false), [editing, setEditing] = useState<SpendingRow | null>(null);
  const [page, setPage] = useState(0), [search, setSearch] = useState(''), [currentHash, setCurrentHash] = useState('');
  const [usage, setUsage] = useState({ calls: 0, input: 0, output: 0 });
  const [rules, setRules] = useState<SpendingRule[]>([]), [rulesReady, setRulesReady] = useState(false), [ruleSeed, setRuleSeed] = useState<SpendingRow | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const allImports: Statement[] = [], allRows: SpendingRow[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from('personal_spending_imports').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).order('id').range(offset, offset + 999); check(error);
      allImports.push(...(data || [])); if (!data || data.length < 1000) break;
    }
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from('personal_spending_transactions').select('*').eq('user_id', user.id).order('id').range(offset, offset + 999); check(error);
      allRows.push(...(data || []).map(r => ({ ...r, amount: Number(r.amount) }))); if (!data || data.length < 1000) break;
    }
    const results = await Promise.all([
      supabase.from('personal_spending_preferences').select('goals').eq('user_id', user.id).maybeSingle(),
      supabase.from('personal_spending_insights').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200),
      supabase.from('personal_spending_ai_jobs').select('action,input_tokens,output_tokens').eq('user_id', user.id).gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString()).neq('action', 'csv'),
    ]);
    for (const result of results) check(result.error);
    setImports(allImports); setRows(allRows); setInsights((results[1].data || []) as Insight[]);
    if (!initialPeriodSelected.current && allRows.length) {
      setYear(allRows.map(r => r.booked_date.slice(0, 4)).sort().reverse()[0]);
      initialPeriodSelected.current = true;
    }
    const prefs = results[0].data as { goals: string } | null;
    setGoals(prefs?.goals || ''); setSavedGoals(prefs?.goals || '');
    const jobs = (results[2].data || []) as { input_tokens: number; output_tokens: number }[];
    setUsage({ calls: jobs.length, input: jobs.reduce((s, j) => s + j.input_tokens, 0), output: jobs.reduce((s, j) => s + j.output_tokens, 0) });
    const savedRules = await supabase.from('personal_spending_rules').select('*').eq('user_id', user.id).order('created_at');
    if (savedRules.error && !['PGRST205', '42P01'].includes(savedRules.error.code)) check(savedRules.error);
    setRulesReady(!savedRules.error); setRules((savedRules.data || []) as SpendingRule[]);
    setCurrency(previous => previous || allRows[0]?.currency || 'EUR');
  }, [user]);

  useEffect(() => { setLoading(true); load().catch(e => setError(e.message)).finally(() => setLoading(false)); }, [load]);
  useEffect(() => { setPage(0); }, [year, month, currency, search, reviewId]);
  useEffect(() => { setReviewChecked(false); }, [reviewId, rows]);

  const confirmed = useMemo(() => new Set(imports.filter(i => i.status === 'confirmed').map(i => i.id)), [imports]);
  const confirmedRows = useMemo(() => rows.filter(r => confirmed.has(r.import_id)), [rows, confirmed]);
  const period = month ? `${year}-${month}` : year;
  const summary = useMemo(() => summarize(confirmedRows, period, currency), [confirmedRows, period, currency]);
  const annual = useMemo(() => summarize(confirmedRows, year, currency), [confirmedRows, year, currency]);
  const review = imports.find(i => i.id === reviewId);
  const reviewRows = rows.filter(r => r.import_id === reviewId);
  const reviewPurchases = reviewRows.filter(r => r.kind === 'spend').reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
  const reviewRefunds = reviewRows.filter(r => r.kind === 'refund').reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
  const currencies = [...new Set([currency, ...rows.map(r => r.currency)])].filter(Boolean).sort();
  const years = [...new Set([year, String(new Date().getFullYear()), ...rows.map(r => r.booked_date.slice(0, 4))])].sort().reverse();
  const coverage = useMemo(() => spendingCoverage(imports, period, currency), [imports, period, currency]);
  const payload = useMemo(() => analysisPayload(confirmedRows, period, currency, savedGoals, imports), [confirmedRows, period, currency, savedGoals, imports]);
  useEffect(() => {
    let active = true; setCurrentHash('');
    spendingHash(JSON.stringify(payload)).then(hash => { if (active) setCurrentHash(hash); });
    return () => { active = false; };
  }, [payload]);
  const insight = insights.find(i => i.period === period && i.currency === currency);
  const fresh = !!insight && !!currentHash && insight.data_hash === currentHash;
  const displayedRows = (review ? reviewRows : confirmedRows.filter(r => r.booked_date.startsWith(period) && r.currency === currency)).filter(r => `${r.merchant} ${r.description} ${r.category}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => b.booked_date.localeCompare(a.booked_date) || a.id.localeCompare(b.id));
  const visibleRows = displayedRows.slice(page * 20, page * 20 + 20);

  async function run(label: string, task: () => Promise<void>) {
    setBusy(label); setError(''); setNotice('');
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(''); }
  }
  async function invoke(body: Record<string, unknown>) {
    const { data, error } = await supabase.functions.invoke('personal-spending', { body });
    if (error) {
      let message = error.message;
      try { message = (await error.context?.json())?.error || message; } catch { /* use transport message */ }
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  async function upload() {
    if (!user || !account.trim() || !files.length) throw new Error('Enter a card/account label and choose statements.');
    if (files.length > 12) throw new Error('Upload up to 12 statements at a time.');
    let count = 0;
    try {
      for (const file of files) {
        if (!/\.(pdf|csv)$/i.test(file.name) || file.size > 12 * 1024 * 1024 || !file.size) throw new Error(`${file.name}: choose a PDF or CSV up to 12 MB.`);
        const id = crypto.randomUUID(), filePath = `${user.id}/${id}/statement`;
        const hash = await spendingHash(await file.arrayBuffer());
        const { data: existing, error: existingError } = await supabase.from('personal_spending_imports').select('id').eq('file_hash', hash).eq('user_id', user.id).maybeSingle(); check(existingError);
        if (existing) { count++; continue; }
        const { error: insertError } = await supabase.from('personal_spending_imports').insert({ id, account_label: account.trim(), file_name: file.name.slice(0, 200), file_hash: hash, file_path: filePath }); check(insertError);
        const { error: uploadError } = await supabase.storage.from('personal-spending').upload(filePath, file, { contentType: /\.pdf$/i.test(file.name) ? 'application/pdf' : 'text/csv', upsert: false });
        if (uploadError) { await supabase.from('personal_spending_imports').delete().eq('id', id); throw new Error(uploadError.message); }
        count++;
      }
      setFiles([]); if (fileInput.current) fileInput.current.value = ''; setNotice(`${count} statements available below. Existing files were skipped. Extract each statement, then review and confirm it.`);
    } finally { await load(); }
  }
  async function extract(item: Statement) {
    pauseExtraction.current = false;
    try {
      for (let batch = 0; batch <= 25; batch++) {
        const result = await invoke({ action: 'extract', import_id: item.id });
        if (result.complete !== false) { setReviewId(item.id); setNotice(result.method === 'n26_text' ? 'N26 statement read directly from its embedded text with no AI extraction call. Printed account/Space totals reconciled. Review spending classifications and duplicates before confirming.' : 'Extraction saved. Check dates, amounts, classifications and duplicates against your original statement.'); return; }
        await load();
        if (pauseExtraction.current) { setNotice(`Paused after page ${result.pages_done} of ${result.total_pages}. Choose Continue extraction whenever you are ready; completed batches are saved.`); return; }
        setBusy(`Extracting pages ${result.next_page}–${Math.min(result.next_page + 19, result.total_pages)} of ${result.total_pages}`);
      }
      throw new Error('Extraction paused. Refresh and continue from the saved progress.');
    }
    finally { await load(); }
  }
  async function saveRow() {
    if (!editing) return;
    if (!validDate(editing.booked_date) || !editing.merchant.trim() || !Number.isFinite(editing.amount) || editing.amount <= 0 || !/^[A-Z]{3}$/.test(editing.currency) || Math.abs(editing.amount * 100 - Math.round(editing.amount * 100)) > .00001) throw new Error('Use a valid date, merchant, ISO currency and positive amount with at most two decimal places.');
    const { data, error } = await supabase.from('personal_spending_transactions').update({ booked_date: editing.booked_date, merchant: editing.merchant.trim(), description: editing.description, amount: editing.amount, currency: editing.currency, kind: editing.kind, category: editing.category, included: editing.included }).eq('id', editing.id).select().single(); check(error);
    setRows(previous => previous.map(r => r.id === data.id ? { ...data, amount: Number(data.amount) } : r)); setEditing(null);
  }
  async function saveGoals() {
    const { error } = await supabase.from('personal_spending_preferences').upsert({ user_id: user!.id, goals }); check(error); setSavedGoals(goals);
  }
  async function generateInsights() {
    await saveGoals();
    const data = await invoke({ action: 'insights', period, currency });
    setInsights(previous => [data.insight, ...previous.filter(i => i.id !== data.insight.id)]);
    setNotice(data.cached ? 'Loaded your saved analysis. No AI request was needed.' : 'Analysis saved. You can reopen it without another AI request.');
    await load();
  }
  async function openStatement(item: Statement) {
    let bucket = 'personal-spending', path = item.file_path;
    if (item.source_kind === 'bank_statement') {
      if (!item.source_bank_import_id) throw new Error('The original bank statement is no longer available. Your spending snapshot is still saved.');
      const { data: original, error } = await supabase.from('bank_statement_imports').select('file_path').eq('id', item.source_bank_import_id).single(); check(error);
      if (!original?.file_path) throw new Error('The original file is unavailable or you no longer have permission to view it.');
      bucket = 'finance-documents'; path = original.file_path;
    }
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 120); check(error);
    const a = document.createElement('a'); a.href = data!.signedUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
  }
  async function removeStatement(item: Statement) {
    if (!window.confirm(item.source_kind === 'bank_statement' ? `Remove “${item.file_name}” from Personal Spending and clear saved spending analyses? The original tax/bank statement will remain unchanged.` : `Delete “${item.file_name}”, its transactions and saved spending analyses?`)) return;
    if (item.source_kind !== 'bank_statement') { const { error: fileError } = await supabase.storage.from('personal-spending').remove([item.file_path]); check(fileError); }
    const { data, error } = await supabase.from('personal_spending_imports').delete().eq('id', item.id).select('id'); check(error);
    if (!data?.length) throw new Error('Statement is still processing. Wait a few minutes and retry.');
    setReviewId(''); await load(); setNotice(item.source_kind === 'bank_statement' ? 'Spending snapshot and saved analyses removed. The original tax/bank upload was kept.' : 'Statement, transactions and saved analyses deleted.');
  }
  function template() {
    const csv = 'date,merchant,amount,currency,kind,category,description\n2026-01-03,Example grocery shop,42.50,EUR,spend,Groceries,Weekly groceries\n2026-01-05,Example shop,10.00,EUR,refund,Shopping,Purchase refund\n2026-01-10,Card repayment,500.00,EUR,payment,Other,Monthly card settlement\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); const a = document.createElement('a'); a.href = url; a.download = 'personal-spending-template.csv'; a.click(); URL.revokeObjectURL(url);
  }
  const categoryEntries = Object.entries(summary.categories).sort((a, b) => b[1] - a[1]);
  const merchantEntries = Object.entries(summary.merchants).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const maxMonth = Math.max(1, ...Object.values(annual.months).map(Math.abs));

  return <div className="mx-auto max-w-7xl space-y-6">
    <div><h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><BarChart3 className="h-7 w-7 text-blue-600" />Personal Spending</h1><p className="mt-2 text-sm text-gray-600">Your private spending review. Separate from company accounts, tax reports and the selected tax year. Only you can access these statements.</p></div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {notice && <p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{notice}</p>}
    {busy && <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-blue-700"><span>{busy}… Keep this page open.</span>{busy.startsWith('Extracting') && <Button size="sm" variant="secondary" onClick={() => { pauseExtraction.current = true; setNotice('Pausing after the current batch finishes. Completed pages will be saved.'); }}>Pause after this batch</Button>}</div>}
    <ReuseBankStatements imports={imports} disabled={!!busy || loading} onUse={id => run('Reusing bank transactions', async () => {
      const { data, error } = await supabase.rpc('personal_spending_reuse_bank_statement', { p_source: id });
      if (error) throw new Error(error.code === 'PGRST202' ? 'Run personal spending SQL 129 to enable reuse of bank statements.' : error.message);
      await load(); setReviewId(data.import_id); setSearch(''); setNotice(data.already_exists ? 'This statement is already in Personal Spending. Opened its existing review without adding rows.' : 'Existing bank transactions added for a separate spending review. No upload or AI extraction was needed.');
    })} />
    <section className={panel}>
      <h2 className="font-semibold">Upload statements</h2><p className="mt-1 text-sm text-gray-500">Start with your year, then add a statement each month. PDFs: up to 500 pages, 5,000 transactions and 12 MB each. Large PDFs are processed automatically in saved batches of up to 20 pages; no manual splitting needed. CSV supports 500 rows using the template below and needs no AI extraction. Uploading alone makes no AI calls.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Card/account label<input className={field} maxLength={80} placeholder="e.g. Personal Visa" value={account} onChange={e => setAccount(e.target.value)} /></label>
        <label className="grid max-w-full gap-1 text-sm">PDF or CSV statements<input className={`${field} max-w-full`} ref={fileInput} type="file" accept=".pdf,.csv" multiple disabled={!!busy} onChange={e => setFiles(Array.from(e.target.files || []))} /></label>
        <Button disabled={!!busy || !files.length || !account.trim()} onClick={() => run('Uploading statements', upload)}><Upload className="mr-2 inline h-4 w-4" />Upload {files.length ? `(${files.length})` : ''}</Button>
        <Button variant="ghost" onClick={template}><Download className="mr-1 inline h-4 w-4" />CSV template</Button>
      </div>
      <p className="mt-3 text-xs text-gray-500">Use the same label for the same card to help detect overlapping transactions. Avoid full card or account numbers. CSV amounts are positive; kind is spend, refund, payment, transfer or income. Categories: {categories.join(', ')}.</p>
    </section>
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Your statements</h2><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run('Refreshing statements', load)}>Refresh</Button></div>
      {loading ? <p className="mt-4 text-gray-500">Loading your spending…</p> : !imports.length ? <p className="mt-4 text-sm text-gray-500">Upload your first statement to begin. Nothing here will be posted to your accounts.</p> : <div className="mt-3 max-h-80 divide-y overflow-auto">{imports.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0"><p className="break-all text-sm font-medium">{item.file_name}</p><p className="text-xs text-gray-500">{item.account_label} · {item.source_kind === 'bank_statement' ? 'Reused bank upload · ' : ''}{item.status.replace('_', ' ')}{item.statement_from ? ` · ${item.statement_from} – ${item.statement_to}` : ''}</p>{!!item.extraction_total_pages && <p className="mt-1 text-xs text-blue-700">{Math.min((item.extraction_next_page || 1) - 1, item.extraction_total_pages)} / {item.extraction_total_pages} pages saved{item.status === 'uploaded' ? ' · ready to continue' : ''}</p>}{item.verification?.method === 'n26_text' && <p className="mt-1 text-xs text-emerald-700">Source checked: {item.verification.row_count} rows · {item.verification.page_count} pages · {item.verification.balanced_accounts}/{item.verification.account_count} accounts balanced</p>}{item.error && <p className="max-w-xl text-xs text-red-700">{item.error}</p>}</div>
        <div className="flex flex-wrap gap-2">
          {['uploaded', 'failed', 'processing'].includes(item.status) && <Button size="sm" disabled={!!busy} onClick={() => run('Extracting statement', () => extract(item))}>{item.status === 'processing' ? 'Recover / retry' : (item.extraction_next_page || 1) > 1 ? 'Continue extraction' : item.status === 'failed' ? 'Retry extraction' : 'Extract'}</Button>}
          {['needs_review', 'confirmed'].includes(item.status) && <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => { setReviewId(item.id); setSearch(''); }}>{item.status === 'confirmed' ? 'View / correct' : 'Review'}</Button>}
          <Button size="sm" variant="ghost" disabled={!!busy} aria-label={`Open ${item.file_name}`} onClick={() => run('Opening statement', () => openStatement(item))}><ExternalLink className="h-4 w-4" /></Button>
          <Button size="sm" variant="ghost" disabled={!!busy || item.status === 'processing'} aria-label={`Delete ${item.file_name}`} onClick={() => run('Deleting statement', () => removeStatement(item))}><Trash2 className="h-4 w-4 text-red-600" /></Button>
        </div>
      </div>)}</div>}
      <p className="mt-3 text-xs text-gray-500">Possible overlaps are excluded for review, not deleted. Recovery is available after 10 minutes if processing was interrupted. Extracting a PDF sends its contents to OpenAI.</p>
    </section>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">Year<select className={field} value={year} onChange={e => setYear(e.target.value)}>{years.map(y => <option key={y}>{y}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Period<select className={field} value={month} onChange={e => setMonth(e.target.value)}><option value="">Whole year</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={String(i + 1).padStart(2, '0')}>{new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'long' })}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Currency<select className={field} value={currency} onChange={e => setCurrency(e.target.value)}>{currencies.map(c => <option key={c}>{c}</option>)}</select></label>
      <p className="text-xs text-gray-500">Confirmed statements only. Currencies are kept separate; no exchange-rate estimates.</p>
    </div>
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900"><p><strong>{coverage.confirmed_statements} confirmed statements</strong> in this view · {coverage.pending_review_statements} awaiting confirmation · {coverage.verified_statements} source-verified.</p><p className="mt-1 text-xs">Confirmed months: {coverage.confirmed_months.join(', ') || 'none'}. Amounts and advice below include confirmed statements only.</p>{coverage.pending_review_statements > 0 && <p className="mt-2 font-medium">Your overview is incomplete while statements are awaiting confirmation.</p>}{rulesReady && imports.some(i => i.status === 'needs_review' && i.verification?.method === 'n26_text' && i.verification.version >= 2) && <Button className="mt-3" size="sm" disabled={!!busy} onClick={() => run('Confirming source-verified N26 statements', async () => { if (!window.confirm('Include all source-verified N26 statements in your spending overview? Saved exclusions apply. Categories and external transfers still need your judgment.')) return; const {data,error}=await supabase.rpc('personal_spending_confirm_verified');check(error);await load();setNotice(`${data} source-verified statements confirmed.`); })}>Confirm source-verified N26 statements</Button>}</div>
    <div className="grid gap-4 sm:grid-cols-3">{[['Net spending', summary.net_spending], ['Purchases & fees', summary.purchase_total], ['Refunds', summary.refund_total]].map(([label, amount]) => <div key={label} className={panel}><p className="text-sm text-gray-500">{label}</p><p className="mt-2 text-2xl font-semibold">{currency ? money(Number(amount), currency) : '—'}</p><p className="mt-1 text-xs text-gray-400">{period}</p></div>)}</div>
    <p className="text-xs text-gray-500">This reflects uploaded and confirmed transactions, not necessarily your full spending. Payments, transfers and income are excluded from spending; refunds reduce it on the date posted. An empty month means no uploaded data.</p>
    <div className="grid gap-6 lg:grid-cols-2">
      <section className={panel}><h2 className="font-semibold">Monthly spending · {year}</h2><div className="mt-4 space-y-3">{Array.from({ length: 12 }, (_, i) => { const key = `${year}-${String(i + 1).padStart(2, '0')}`, value = annual.months[key]; return <div key={key} className="grid grid-cols-[2rem_1fr_7rem] items-center gap-2 text-xs"><span>{new Date(2026, i, 1).toLocaleDateString(undefined, { month: 'short' })}</span><div className="h-3 rounded bg-gray-100"><div className={`h-3 rounded ${value < 0 ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${Math.min(100, Math.abs(value || 0) / maxMonth * 100)}%` }} /></div><span className="text-right">{value === undefined ? 'No data' : money(value, currency)}</span></div>; })}</div></section>
      <section className={panel}><h2 className="font-semibold">By category · {period}</h2>{!categoryEntries.length && <p className="mt-4 text-sm text-gray-500">Review and confirm a statement to see your spending.</p>}<div className="mt-4 space-y-3">{categoryEntries.map(([name, value]) => <div key={name} className="flex justify-between gap-3 text-sm"><span>{name}</span><span className="font-medium">{money(value, currency)}</span></div>)}</div></section>
      <section className={panel}><h2 className="font-semibold">Top merchants · {period}</h2><div className="mt-4 space-y-3">{merchantEntries.map(([name, value]) => <div key={name} className="flex justify-between gap-3 text-sm"><span className="break-words">{name}</span><span className="shrink-0">{money(value, currency)}</span></div>)}{!merchantEntries.length && <p className="text-sm text-gray-500">No confirmed purchases yet.</p>}</div></section>
      <section className={panel}><h2 className="font-semibold">Recurring merchants · {year}</h2><p className="mt-1 text-xs text-gray-500">Appearing in at least 3 months. These are candidates for review, not confirmed subscriptions.</p><div className="mt-4 space-y-3">{annual.recurring_candidates.slice(0, 10).map(r => <div key={r.merchant} className="flex justify-between gap-3 text-sm"><span>{r.merchant}<span className="block text-xs text-gray-500">{r.months} months · {r.count} purchases</span></span><span className="shrink-0">{money(r.average_per_active_month, currency)}<span className="block text-right text-xs text-gray-500">per active month</span></span></div>)}{!annual.recurring_candidates.length && <p className="text-sm text-gray-500">Add more months to see recurring patterns.</p>}</div></section>
    </div>
    <SpendingRules rows={rows} rules={rules} ready={rulesReady} disabled={!!busy} seed={ruleSeed} onSave={rule => run('Saving and applying spending rule', async () => { const previous=rules.find(r=>r.pattern===rule.pattern&&r.match_mode===rule.match_mode&&r.match_scope===rule.match_scope&&r.applies_to_kind===rule.applies_to_kind); const merged={...rule,set_category:rule.set_category??previous?.set_category??null,set_kind:rule.set_kind??previous?.set_kind??null,set_included:rule.set_included??previous?.set_included??null}; const {data,error}=await supabase.rpc('personal_spending_save_rule',{p_rule:merged});check(error);await load();setNotice(`Rule saved and applied to ${data.affected} transactions. It will also apply to future imports.`); })} onDelete={id => run('Forgetting spending rule',async()=>{const {error}=await supabase.from('personal_spending_rules').delete().eq('id',id);check(error);await load();setNotice('Rule forgotten. Existing corrections were kept.');})} />
    <section className={panel}>
      <h2 className="flex items-center gap-2 font-semibold"><Sparkles className="h-5 w-5 text-blue-600" />Your spending review · {period}</h2>
      <label className="mt-4 grid gap-2 text-sm">What would you like to improve?<textarea className={field} rows={2} maxLength={2000} value={goals} onChange={e => setGoals(e.target.value)} placeholder="For example: keep family travel, reduce unused subscriptions, understand dining costs." /></label>
      <div className="mt-3 flex flex-wrap gap-3"><Button disabled={!!busy || !summary.transaction_count || loading} onClick={() => run('Preparing your spending review', generateInsights)}><Sparkles className="mr-2 inline h-4 w-4" />{fresh && goals === savedGoals ? 'Open saved analysis' : 'Analyze this period'}</Button><Button variant="secondary" disabled={!!busy || goals === savedGoals} onClick={() => run('Saving goals', async () => { await saveGoals(); setNotice('Goals saved.'); })}>Save goals</Button></div>
      <p className="mt-3 text-xs text-gray-500">AI receives spending aggregates and merchant names for advice. Saved analysis is reused until relevant data or goals change. Last 30 days: {usage.calls}/300 AI attempts · {usage.input.toLocaleString()} input and {usage.output.toLocaleString()} output tokens recorded. Also limited to 100 attempts per 24 hours. CSV and supported N26 text imports do not count.</p>
      {insight && <div className="mt-5 space-y-4 border-t pt-5">{!fresh && <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">This saved analysis may be out of date. Analyze this period again to reflect the latest data and goals.</p>}<p className="text-xs text-gray-500">Saved {new Date(insight.created_at).toLocaleString()}</p><p className="text-sm text-gray-800">{insight.content.summary}</p><ul className="list-disc space-y-2 pl-5 text-sm">{insight.content.observations.map((text, i) => <li key={i}>{text}</li>)}</ul><div className="grid gap-3 md:grid-cols-3">{insight.content.suggestions.map((s, i) => <div key={i} className="rounded-lg bg-blue-50 p-4"><h3 className="text-sm font-semibold">{s.title}</h3><p className="mt-2 text-xs text-gray-600">{s.evidence}</p><p className="mt-2 text-sm">{s.action}</p>{s.potential_monthly_saving !== null && <p className="mt-2 text-xs text-blue-800">Optional scenario: {money(s.potential_monthly_saving, currency)}/month</p>}</div>)}</div><ul className="list-disc space-y-1 pl-5 text-xs text-gray-500">{insight.content.limitations.map((text, i) => <li key={i}>{text}</li>)}</ul></div>}
    </section>
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{review ? `Statement review · ${review.file_name}` : `Transactions · ${period}`}</h2>{review && <Button variant="ghost" size="sm" onClick={() => { setReviewId(''); setSearch(''); }}>Back to period</Button>}</div>
      {review && <div className="mt-3 space-y-2 rounded-lg bg-amber-50 p-4 text-sm"><p>Check against the original statement before confirming. Corrections can also be made later.</p><p className="whitespace-pre-line text-xs">{review.notes}</p><p>Extracted purchases: {money(reviewPurchases, review.currency || 'EUR')} · Refunds: {money(reviewRefunds, review.currency || 'EUR')} (includes possible overlaps for comparison with the source).</p><p className="text-xs">Printed purchase total: {review.source_purchase_total === null ? 'not available' : money(review.source_purchase_total, review.currency || 'EUR')} · Printed refund total: {review.source_refund_total === null ? 'not available' : money(review.source_refund_total, review.currency || 'EUR')}</p><p className="text-xs">{reviewRows.filter(r => r.duplicate_candidate).length} possible overlaps; {reviewRows.filter(r => !r.included).length} rows excluded. Review each flagged overlap: identical legitimate purchases can occur. Restoring one does not restore others automatically.</p>
        {review.status === 'needs_review' && <><label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={reviewChecked} disabled={!!busy} onChange={e => setReviewChecked(e.target.checked)} /><span>I checked the dates, currency, totals, classifications and possible duplicates against my original statement.</span></label><Button disabled={!!busy || !reviewChecked} onClick={() => run('Confirming statement', async () => { const { error } = await supabase.rpc('personal_spending_confirm', { p_import: review.id }); check(error); await load(); if (review.statement_from) setYear(review.statement_from.slice(0, 4)); if (review.currency) setCurrency(review.currency); setMonth(''); setReviewId(''); setNotice('Statement confirmed and included in your spending overview.'); })}><CheckCircle2 className="mr-2 inline h-4 w-4" />Confirm statement</Button></>}
      </div>}
      <label className="mt-4 grid max-w-sm gap-1 text-sm">Search transactions<input className={field} value={search} onChange={e => setSearch(e.target.value)} placeholder="Merchant, description or category" /></label>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-gray-500">{['Date', 'Merchant', 'Category / kind', 'Amount', 'Status', ''].map((h, i) => <th key={i} className="px-2 py-3 font-medium">{h}</th>)}</tr></thead><tbody>{visibleRows.map(r => <tr key={r.id} className={`border-b ${r.included ? '' : 'text-gray-400'}`}><td className="whitespace-nowrap px-2 py-3">{r.booked_date}</td><td className="min-w-40 max-w-xs px-2 py-3"><p className="font-medium">{r.merchant}</p><p className="text-xs text-gray-500">{r.description}</p>{r.source_page && <p className="text-xs text-gray-400">Source page {r.source_page}</p>}</td><td className="px-2 py-3">{r.category}<p className="text-xs text-gray-500">{r.kind}</p></td><td className="whitespace-nowrap px-2 py-3">{money(r.amount, r.currency)}</td><td className="px-2 py-3 text-xs">{r.included ? 'Included' : 'Excluded'}{r.duplicate_candidate && <span className="block text-amber-700">Possible overlap</span>}</td><td className="px-2 py-3"><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setEditing({ ...r })}>Edit</Button><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => { setRuleSeed({ ...r }); document.getElementById('spending-rules')?.scrollIntoView({ behavior: 'smooth' }); }}>Rule</Button></td></tr>)}</tbody></table></div>
      {!displayedRows.length && <p className="py-6 text-sm text-gray-500">No transactions in this view.</p>}
      <div className="mt-4 flex items-center justify-between text-xs text-gray-500"><span>{displayedRows.length} transactions · page {page + 1}</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={!page} onClick={() => setPage(p => p - 1)}>Previous</Button><Button size="sm" variant="ghost" disabled={(page + 1) * 20 >= displayedRows.length} onClick={() => setPage(p => p + 1)}>Next</Button></div></div>
    </section>
    {editing && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="spending-edit-title"><div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-auto rounded-xl bg-white p-6"><h2 id="spending-edit-title" className="font-semibold">Correct transaction</h2>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Date<input className={field} type="date" value={editing.booked_date} onChange={e => setEditing({ ...editing, booked_date: e.target.value })} /></label>
      <label className="grid gap-1 text-sm">Merchant<input className={field} maxLength={300} value={editing.merchant} onChange={e => setEditing({ ...editing, merchant: e.target.value })} /></label>
      <label className="grid gap-1 text-sm">Positive amount<input className={field} type="number" min="0.01" max="99999999.99" step="0.01" value={editing.amount} onChange={e => setEditing({ ...editing, amount: Number(e.target.value) })} /></label>
      <label className="grid gap-1 text-sm">Currency<input className={field} maxLength={3} value={editing.currency} onChange={e => setEditing({ ...editing, currency: e.target.value.toUpperCase() })} /></label>
      <label className="grid gap-1 text-sm">Kind<select className={field} value={editing.kind} onChange={e => setEditing({ ...editing, kind: e.target.value as SpendingRow['kind'] })}>{kinds.map(k => <option key={k}>{k}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Category<select className={field} value={editing.category} onChange={e => setEditing({ ...editing, category: e.target.value as SpendingRow['category'] })}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
    </div><label className="grid gap-1 text-sm">Description<textarea className={field} maxLength={1000} value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} /></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={editing.included} onChange={e => setEditing({ ...editing, included: e.target.checked })} />Include this row (payments, transfers and income still do not count as spending)</label>{editing.duplicate_candidate && <p className="text-xs text-amber-700">This row may overlap another statement. Include it only if it represents a separate transaction.</p>}<div className="flex gap-3"><Button disabled={!!busy} onClick={() => run('Saving transaction', saveRow)}>Save correction</Button><Button variant="secondary" disabled={!!busy} onClick={() => setEditing(null)}>Cancel</Button></div></div></div>}
  </div>;
}
