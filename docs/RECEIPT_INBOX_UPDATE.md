# Receipt inbox and company-aware expense entry

## Owner database step

Run the complete contents of `docs/RECEIPT_INBOX_UPDATE.sql` in the **samly.cc** Supabase SQL Editor. It combines scripts 104 and 105. The final result should show `inbox_month_tabs`, `permanent_unbooked_deletion`, `manual_expense_splits` and `eu_privatanteil` as true. This installs functions/views and cleanup infrastructure; it does not delete or rebook existing receipts, modify historical tax treatment, or change allowance rates.

## Release sequence

After SQL succeeds, deploy `delete-receipt`, `ingest-receipts` and `postmark-receipt-inbound` to project `ndktajhxihahgfdcsuij`, then release the frontend. The receipt-source request-header fix was deployed separately through PR 29. No local builds, test suites, browser activity or SQL execution were performed. Changes received source review, syntax-only source parsing and whitespace checks; device/financial-flow acceptance remains with the owner.

## Inbox behaviour

- EU, FZCO and Lost and found are separate tabs. Lost and found contains unassigned receipts and failed/unsupported items; assigned failures do not also appear in the company tab. Status is a secondary filter, with month tabs including the year and an explicit Undated group.
- Month/date priority is the saved receipt date, then an unambiguous original invoice/email date from clearly labelled body/header evidence. Forwarding date, Graph received time and system creation time are never fallback dates. Ambiguous date formats/chains stay Undated. Choosing a month never edits the accounting date. Date parsing is deliberately conservative; correcting the receipt date moves its inbox group after save.
- Grouping/counts run server-side through a security-invoker view, retaining existing row permissions. Receipt bodies/headers are not downloaded to the iPad just to construct month tabs.
- Booked receipts open as a saved summary and suppress obsolete extraction warnings. A genuine missing/unposted ledger entry remains visible. Editing/correction is explicit; closed-trip protections remain in force.
- The source-link flow prepares a real link for a deliberate tap instead of depending on an empty popup. Downloads remain time-limited. Microsoft original-email access retains mailbox permission checks.
- Never-booked items have Delete permanently with explicit confirmation. The server rejects booked/history-linked items, removes staging/revisions/processing/AI metadata and queues stored originals for immediate removal. Shared source-email content is removed when its last receipt is removed; original Outlook mail is untouched. A minimal one-way source fingerprint prevents accidental re-import, and a deletion audit retains identifiers only, without invoice facts. File removal failures remain queued with an explicit pending-cleanup response and retry during scheduled ingestion. Deletion is not advertised as fully complete if file cleanup is pending.
- Both Graph and Postmark honour deleted-source suppression. New messages retain original Date evidence. Unsupported Postmark attachments become visible Lost and found items rather than being silently skipped.

## New Expense and EU allocation

New Expense previously used AED as a fallback and searched for UAE VAT account 2210 regardless of company. It now resets all company-specific choices on company changes, uses the selected company's base currency/accounts/VAT codes and shows Austria/EUR or UAE/AED explicitly. Austrian Vorsteuer defaults to the configured Austrian account (2500); UAE input VAT uses 2210. No UAE registration or corporate-tax fields are requested for an EU expense.

New Expense posts through the same controlled receipt-booking engine in one database transaction. A failure rolls back the new receipt and journal instead of leaving client-created partial headers/lines. Successful entries appear under Booked in the receipt inbox, preserve supplier/cost-centre/trip associations, and keep correction history. Existing expenses are not migrated or rewritten.

EU users can set one receipt-wide Privatanteil percentage or individual line shares. The global percentage is applied once; largest-remainder cent allocation makes the private amount match the rounded percentage of the total. VAT recovery applies only to the business share, and private costs do not enter deductible business expense. Business deductibility remains a separate choice. Turning off the global percentage preserves the line shares for individual editing.

Each subamount has its own description, expense account, VAT classification, gross and VAT amounts. New Expense requires a purchase VAT code, including for zero-VAT amounts. Split receipts require descriptions and codes per line in both entry paths. The sum must match the receipt total exactly; no one-cent tolerance or silent rescaling is used. Remaining-amount controls help balance entries. Receipt amounts and VAT amounts are validated to two decimal places. Tax-treatment notes can supplement the business purpose entered in New Expense; that explicit purpose is reused rather than forcing duplicate typing for routine entries.

The app does not infer a statutory rate from labels such as food, beverages or reminder fees. The user selects the applicable company-specific VAT code and verifies printed amounts, private use and entitlement to reclaim VAT.
