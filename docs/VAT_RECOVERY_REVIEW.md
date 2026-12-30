# VAT recovery review (migration 127)

## Deployment

- Apply manual migration 126 first if not already installed.
- Apply `supabase/manual/127_vat_recovery_review.sql` as database owner in a test instance first. Run the entire transaction; an empty result from the SQL editor is normal. It changes functions/grants only. It does not update receipts, allocations or ledger transactions.
- Deploy the matching web client promptly: the database now rejects VAT-bearing receipt postings that omit the new explicit confirmation. Older clients that call the receipt posting RPC must be updated before they can book such receipts. Existing report RPC remains available for legacy clients.
- Generate **Reports → VAT Summary** and **VAT Recovery Review** for the selected company and period. Validate against several original documents and actual ledger tax accounts before making any corrections.

## Review historical bookings

The summary shows full receipt net, receipt VAT and receipt gross (before private/deductibility reductions), independently from posted input/output VAT. Receipt amounts are converted with the saved exchange rate; missing or nonpositive conversion rates are flagged. Ledger-only rows have no document totals. The coded non-tax ledger amount is not a VAT-exclusive invoice base. Amounts in historical uncoded input-tax accounts are assigned to a code only when matching coded metadata reconciles exactly; otherwise shown under UNALLOCATED. Signed tax ledger movements include posted reversals. Source-document totals represent current active posted receipt links, not an immutable as-of-date filing snapshot.

Use VAT Recovery Review to check individual receipt documents, existing recovery, private use and expense deductibility. Enter proposed recovery as a percentage of eligible business-share VAT. Export the proposal CSV (with original currency, receipt ID, allocation number, revision and estimated recovery). The entries are session-local and are **not posted or saved**. Export before navigating away. Reverse-charge and unclassified receipts are deliberately manual review only. No blanket recovery percentage is inferred from a VAT code or expense category.

After approval, plan corrections using the existing audited reversal/rebooking workflow, confirming each receipt and any locked periods/bank matches with the accountant. This release intentionally does not perform those corrections automatically.

## New receipts

Explicitly choose no, full or partial recovery for each VAT-bearing allocation. VAT code selection alone does not establish entitlement. Confirm separately after changes to relevant receipt amounts or private use. On Austrian reverse-charge / intra-community acquisitions, verify the supplier invoice shows no supplier VAT and the applicable rate; the supplier amount remains unchanged, self-assessed output VAT is recorded on account 3500, and separately eligible input VAT on account 2500. Nonrecoverable self-assessed VAT is included in expense. Mixed private use and trip-related self-assessed VAT require manual accounting review and are blocked in this receipt workflow. VAT code filing mappings remain unverified; this report is not a tax declaration.

Tests: `npm run test:vat-review`, `npm run test:statement-vat`, `npm run build`.
