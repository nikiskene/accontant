// src/utils/reportTypes.ts

export type ReportType = 'profit_and_loss' | 'balance_sheet' | 'trial_balance' | 'vat_summary' | 'vat_review';

export function toISODate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

export function todayISO() {
  return toISODate(new Date());
}

export function startOfYearISO() {
  return `${new Date().getFullYear()}-01-01`;
}
