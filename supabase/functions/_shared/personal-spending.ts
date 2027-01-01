export const categories = ['Groceries', 'Dining', 'Travel', 'Transport', 'Shopping', 'Home', 'Health', 'Family', 'Entertainment', 'Subscriptions', 'Fees', 'Other'] as const;
export const kinds = ['spend', 'refund', 'payment', 'transfer', 'income'] as const;
export type SpendingRow = {
  id: string; import_id: string; booked_date: string; merchant: string; description: string;
  amount: number; currency: string; kind: typeof kinds[number]; category: typeof categories[number];
  included: boolean; duplicate_candidate: boolean; source_page: number | null;
};
export type Statement = {
  id: string; account_label: string; file_name: string; file_path: string;
  status: 'uploaded' | 'processing' | 'needs_review' | 'confirmed' | 'failed';
  currency: string | null; statement_from: string | null; statement_to: string | null;
  source_purchase_total: number | null; source_refund_total: number | null;
  notes: string | null; error: string | null; created_at: string;
  source_kind?: 'upload' | 'bank_statement'; source_bank_import_id?: string | null;
  file_hash?: string;
  extraction_next_page?: number; extraction_total_pages?: number | null;
  verification?: { method: string; version: number; page_count: number; row_count: number; balanced_accounts: number; account_count: number; internal_aliases?: string[] } | null;
};
export type SpendingRule = { id: string; label: string; pattern: string; match_mode: 'exact' | 'prefix' | 'contains'; match_scope: 'merchant' | 'transaction_text' | 'kind'; applies_to_kind: string; set_category: string | null; set_kind: string | null; set_included: boolean | null };
export function ruleMatches(rule: Omit<SpendingRule, 'id'>, row: SpendingRow) {
  if (rule.applies_to_kind !== 'all' && rule.applies_to_kind !== row.kind) return false;
  const text = (rule.match_scope === 'kind' ? row.kind : rule.match_scope === 'transaction_text' ? `${row.merchant} ${row.description}` : row.merchant).trim().replace(/\s+/g, ' ').toLowerCase();
  return rule.match_mode === 'exact' ? text === rule.pattern : rule.match_mode === 'prefix' ? text.startsWith(rule.pattern) : text.includes(rule.pattern);
}
export function spendingCoverage(imports: Statement[], period: string, currency: string) {
  const start = `${period.length === 4 ? period + '-01' : period}-01`, end = `${period.length === 4 ? period + '-12' : period}-31`;
  const relevant = imports.filter(i => i.currency === currency && i.statement_from && i.statement_to && i.statement_from <= end && i.statement_to >= start);
  const confirmedMonths = new Set<string>();
  for (const item of relevant.filter(i => i.status === 'confirmed')) {
    let month = item.statement_from!.slice(0, 7);
    const last = item.statement_to!.slice(0, 7);
    for (let count = 0; month <= last && count < 2400; count++) {
      if (month >= start.slice(0, 7) && month <= end.slice(0, 7)) confirmedMonths.add(month);
      const date = new Date(`${month}-01T00:00:00Z`); date.setUTCMonth(date.getUTCMonth() + 1); month = date.toISOString().slice(0, 7);
    }
  }
  return { confirmed_statements: relevant.filter(i => i.status === 'confirmed').length, pending_review_statements: relevant.filter(i => i.status === 'needs_review').length,
    unprocessed_statements: relevant.filter(i => !['confirmed', 'needs_review'].includes(i.status)).length,
    confirmed_months: [...confirmedMonths].sort(),
    verified_statements: relevant.filter(i => i.verification?.method === 'n26_text' && i.verification.version >= 2).length, limited_to_confirmed: true };
}
export type InsightContent = {
  summary: string; observations: string[];
  suggestions: { title: string; evidence: string; action: string; potential_monthly_saving: number | null }[];
  limitations: string[];
};
export type Insight = { id: string; period: string; currency: string; data_hash: string; content: InsightContent; created_at: string; model: string };

export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

// Strict CSV format avoids silently guessing date formats or reversing debit signs.
export function parseSpendingCsv(text: string) {
  const records: string[][] = [];
  let record: string[] = [], cell = '', quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else if (!cell || quoted) quoted = !quoted;
      else throw new Error('Invalid CSV quotation. Use the template.');
    } else if (ch === ',' && !quoted) { record.push(cell.trim()); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      record.push(cell.trim()); if (record.some(Boolean)) records.push(record); record = []; cell = '';
    } else cell += ch;
  }
  if (quoted) throw new Error('CSV contains an unclosed quote.');
  record.push(cell.trim()); if (record.some(Boolean)) records.push(record);
  const header = records.shift()?.map(v => v.toLowerCase());
  const expected = ['date', 'merchant', 'amount', 'currency', 'kind', 'category', 'description'];
  if (!header || header.join(',') !== expected.join(',')) throw new Error('CSV columns must be: date,merchant,amount,currency,kind,category,description. Download the template.');
  if (!records.length || records.length > 500) throw new Error('Upload 1–500 transactions per statement.');
  return records.map((r, i) => {
    const [date, merchant, amount, currency, kind, category, description] = r;
    if (r.length !== 7 || !validDate(date) || !merchant || merchant.length > 300 || !/^\d+(\.\d{1,2})?$/.test(amount) || +amount <= 0 || +amount >= 100000000 || !/^[A-Z]{3}$/.test(currency) || !(kinds as readonly string[]).includes(kind) || !(categories as readonly string[]).includes(category) || description.length > 1000) throw new Error(`CSV row ${i + 2} is invalid. Use ISO dates, positive amounts with a decimal point, and the template's kind/category values.`);
    return { booked_date: date, merchant, amount: +amount, currency, kind, category, description, source_page: null };
  });
}

export function summarize(rows: SpendingRow[], period: string, currency: string) {
  const selected = rows.filter(r => r.included && r.currency === currency && r.booked_date.startsWith(period));
  const category: Record<string, number> = {}, merchant: Record<string, number> = {}, monthly: Record<string, number> = {};
  const recurring = new Map<string, { merchant: string; months: Set<string>; cents: number; count: number }>();
  let purchases = 0, refunds = 0, excludedMovements = 0;
  for (const r of selected) {
    if (r.kind !== 'spend' && r.kind !== 'refund') { excludedMovements++; continue; }
    const cents = Math.round(Number(r.amount) * 100), signed = r.kind === 'refund' ? -cents : cents;
    if (r.kind === 'spend') purchases += cents; else refunds += cents;
    category[r.category] = (category[r.category] || 0) + signed;
    merchant[r.merchant] = (merchant[r.merchant] || 0) + signed;
    const month = r.booked_date.slice(0, 7);
    monthly[month] = (monthly[month] || 0) + signed;
    if (r.kind === 'spend') {
      const key = r.merchant.trim().toLowerCase();
      const entry = recurring.get(key) || { merchant: r.merchant, months: new Set<string>(), cents: 0, count: 0 };
      entry.months.add(month); entry.cents += cents; entry.count++; recurring.set(key, entry);
    }
  }
  const dollars = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([key, n]) => [key, n / 100]));
  return { period, currency, transaction_count: selected.length, purchase_total: purchases / 100, refund_total: refunds / 100, net_spending: (purchases - refunds) / 100,
    excluded_payment_transfer_income_count: excludedMovements, categories: dollars(category), merchants: dollars(merchant), months: dollars(monthly),
    recurring_candidates: [...recurring.values()].filter(r => r.months.size >= 3).map(r => ({ merchant: r.merchant, months: r.months.size, count: r.count, average_per_active_month: Math.round(r.cents / r.months.size) / 100 })).sort((a, b) => a.merchant.localeCompare(b.merchant)),
  };
}

export function analysisPayload(rows: SpendingRow[], period: string, currency: string, goals: string, imports: Statement[] = []) {
  const year = period.slice(0, 4);
  const current = summarize(rows, period, currency);
  const previousDate = new Date(`${period.length === 7 ? period : year + '-01'}-01T00:00:00Z`);
  if (period.length === 7) previousDate.setUTCMonth(previousDate.getUTCMonth() - 1);
  else previousDate.setUTCFullYear(previousDate.getUTCFullYear() - 1);
  const previous = previousDate.toISOString().slice(0, period.length);
  // Hash all relevant reviewed rows so edits invalidate cached advice, even if totals stay the same.
  const relevant = rows.filter(r => r.currency === currency && (r.booked_date.startsWith(year) || r.booked_date.startsWith(previous))).map(r => ({ id: r.id, date: r.booked_date, merchant: r.merchant, amount: Number(r.amount), kind: r.kind, category: r.category, included: r.included })).sort((a, b) => a.id.localeCompare(b.id));
  return { summary: { current, previous: summarize(rows, previous, currency), year_to_date: summarize(rows.filter(r => r.booked_date <= (period.length === 7 ? `${period}-31` : `${year}-12-31`)), year, currency), coverage: spendingCoverage(imports, period, currency), goals }, relevant };
}

export async function spendingHash(value: string | ArrayBuffer) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}
