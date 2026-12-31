import { validDate, type SpendingRow } from './personal-spending.ts';

type ExtractedRow = Pick<SpendingRow, 'booked_date' | 'merchant' | 'description' | 'amount' | 'currency' | 'kind' | 'category' | 'source_page'>;
type Control = { opening: number; closing: number; debit: number; credit: number };
const germanMoney = '([+-]?\\s*(?:\\d{1,3}(?:\\.\\d{3})*|\\d+),\\d{2})\\s*€';
const normalize = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
const cents = (value: string) => Math.round(Number(value.replace(/\s/g, '').replace(/\./g, '').replace(',', '.')) * 100);
const iso = (value: string) => value.split('.').reverse().join('-');

function category(text: string): SpendingRow['category'] {
  if (/Lebensmittel/i.test(text)) return 'Groceries';
  if (/Bars\s*&\s*Restaurants/i.test(text)) return 'Dining';
  if (/Transport|\bAuto\b/i.test(text)) return 'Transport';
  if (/Reisen|Hotels?/i.test(text)) return 'Travel';
  if (/Shopping/i.test(text)) return 'Shopping';
  if (/Gesundheit|Apotheke/i.test(text)) return 'Health';
  if (/Wohnen/i.test(text)) return 'Home';
  if (/Freizeit/i.test(text)) return 'Entertainment';
  if (/Gebühren|Gebuehren/i.test(text)) return 'Fees';
  return 'Other';
}

// Only the identified German N26 text layout is accepted. Monetary controls
// cover every main/Space account; parsing must fail rather than omit rows.
export function parseN26Statement(pages: string[]) {
  if (!pages.length || !/BIC:\s*NTSBDE/.test(pages[0]) || !/Kontoauszug\s+Nr\./.test(pages[0]) || !/Beschreibung\s+Verbuchungsdatum\s+Betrag/.test(pages[0])) return null;
  const spaceName = (text: string) => text.match(/\bSpace:\s*([\s\S]*?)(?=Datum geöffnet:|Datum geschlossen:|\d{2}\.\d{2}\.\d{4}\s+bis|$)/)?.[1]?.trim();
  const ownSpaces = new Set(pages.map(spaceName).filter((s): s is string => !!s).map(normalize));
  const holder = normalize(pages[0].split('\n').map(s => s.trim()).find(Boolean) || '');
  const accounts = new Map<string, { debit: number; credit: number; controls: Control | null }>();
  const rows: ExtractedRow[] = [];
  let zeroRows = 0;
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const text = pages[pageIndex].replace(/\u00a0/g, ' '), name = spaceName(text), key = name ? `space:${normalize(name)}` : 'main';
    const account = accounts.get(key) || { debit: 0, credit: 0, controls: null };
    const controlValue = (label: string) => text.match(new RegExp(label + '\\s*' + germanMoney, 'i'));
    const opening = controlValue('Dein alter Kontostand'), closing = controlValue('Dein neuer Kontostand');
    if (opening || closing) {
      const debit = controlValue('Ausgehende Transaktionen'), credit = controlValue('(?:Einkommende|Eingehende) Transaktionen');
      if (!opening || !closing || !debit || !credit || account.controls) throw new Error(`N26 page ${pageIndex + 1}: missing or repeated account control totals. No rows were imported.`);
      account.controls = { opening: cents(opening[1]), closing: cents(closing[1]), debit: Math.abs(cents(debit[1])), credit: Math.abs(cents(credit[1])) };
      accounts.set(key, account); continue;
    }
    const heading = /Beschreibung\s+Verbuchungsdatum\s+Betrag/.exec(text);
    if (!heading) {
      if (/Wertstellung\s+\d{2}\.\d{2}\.\d{4}/.test(text)) throw new Error(`N26 page ${pageIndex + 1}: unrecognized transaction layout. No rows were imported.`);
      continue;
    }
    const body = text.slice(heading.index + heading[0].length).split(/(?:Space\s+)?Kontoauszug\s+Nr\./)[0];
    const pattern = new RegExp('Wertstellung\\s+\\d{2}\\.\\d{2}\\.\\d{4}\\s+(\\d{2}\\.\\d{2}\\.\\d{4})\\s+' + germanMoney, 'g');
    let previousEnd = 0, matched = 0;
    for (const match of body.matchAll(pattern)) {
      const prefix = body.slice(previousEnd, match.index).trim(); previousEnd = match.index! + match[0].length; matched++;
      const lines = prefix.split('\n').map(s => s.trim()).filter(Boolean);
      const metadata = /^(?:(?:Business\s+)?Mastercard|Belastungen|Gutschriften|N26 Prämie|IBAN:|Ursprungsbetrag)/i;
      const start = lines.findIndex(line => !metadata.test(line));
      const merchantLines = start < 0 ? [] : lines.slice(start);
      const stop = merchantLines.findIndex(line => metadata.test(line));
      const merchant = merchantLines.slice(0, stop < 0 ? 1 : stop).join(' ').trim();
      const date = iso(match[1]), signed = cents(match[2]);
      if (!merchant || merchant.length > 300 || !validDate(date) || !Number.isSafeInteger(signed) || Math.abs(signed) >= 10000000000) throw new Error(`N26 page ${pageIndex + 1}, transaction ${matched}: invalid merchant, date or amount. No rows were imported.`);
      if (signed < 0) account.debit -= signed; else account.credit += signed;
      if (!signed) { zeroRows++; continue; }
      const direction = merchant.match(/^(?:An|Von)\s+(.+)$/i), isOwnSpace = !!direction && ownSpaces.has(normalize(direction[1]));
      const isOwnAccount = !!holder && normalize(merchant) === holder;
      const isCash = /Geldautomat/i.test(prefix);
      const kind: SpendingRow['kind'] = isOwnSpace || isOwnAccount || isCash ? 'transfer' : signed < 0 ? 'spend' : /(?:Business\s+)?Mastercard|N26 reimbursement/i.test(prefix) ? 'refund' : 'income';
      const description = lines.filter(line => !/^IBAN:|^BIC:/i.test(line)).join(' ').replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}\b/g, '[account]').slice(0, 1000);
      rows.push({ booked_date: date, merchant, description, amount: Math.abs(signed) / 100, currency: 'EUR', kind, category: category(prefix), source_page: pageIndex + 1 });
    }
    if (matched !== (body.match(/Wertstellung\s+\d{2}\.\d{2}\.\d{4}/g) || []).length || body.slice(previousEnd).trim()) throw new Error(`N26 page ${pageIndex + 1}: an incomplete transaction could not be read. No rows were imported.`);
    accounts.set(key, account);
  }
  for (const account of accounts.values()) {
    const control = account.controls;
    if (!control || account.debit !== control.debit || account.credit !== control.credit || control.opening + account.credit - account.debit !== control.closing) throw new Error('N26 transactions do not reconcile with the printed account/Space totals. No rows were imported.');
  }
  if (!rows.length || rows.length > 5000) throw new Error('N26 statement must contain 1–5,000 transactions.');
  const dates = rows.map(r => r.booked_date).sort();
  return { rows, currency: 'EUR', statement_from: dates[0], statement_to: dates[dates.length - 1], purchase_total: null, refund_total: null,
    notes: `Read ${pages.length} N26 PDF pages directly from embedded text, without an AI extraction call. Checked debit, credit and balance totals for ${accounts.size} main/Space accounts. Internal transfers between named Spaces and cash withdrawals are classified as transfers; incoming card transactions as refunds. Review these classifications, any unrecognized external account transfers and categories before confirming.${zeroRows ? ` ${zeroRows} zero-value rows omitted.` : ''}` };
}
