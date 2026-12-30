# Monthly bank statements and reconciliation

For the current on-statement booking workflow and private/refund posting, also
activate migration 122 and see `STATEMENT_BOOKING_WORKBENCH.md`.

Activation: run `supabase/manual/118_bank_reconciliation.sql` manually in the
samly.cc Supabase SQL editor. This assumes the existing statement import and
receipt booking migrations (025, 027 and 105 onward) are installed. No existing
financial records are rewritten by installation. The final result should say
`bank_reconciliation_ready: true`.

Accounting → Statement Imports retains the original PDF, extracts proposed rows,
requires review of every row and checks opening balance + movements = closing
balance before import. Imported rows cannot be edited or imported again. Migration 122 permits “Ignore for booking” while retaining every row and signed
amount in the completeness and balance checks.

For the supplied Bank Austria February 2026 PDF, select pages 2–13. Page 1 is the
cover; pages 14–35 are individual vouchers, repeating summary transactions.
The statement ends on 2 February and includes January movements; use transaction
dates, not the filename or assumed calendar month, for accounting.

Bank Inbox → Upload monthly PDF opens the upload area. After import:

- Confirm an existing posted ledger booking using its signed bank-account amount,
  company and currency. Suggestions rank amount, date and invoice reference.
- Link an already-recorded customer payment without recording it again.
- Record an open sales invoice's payment, including partial payments. This calls
  the existing receivables payment function; it does not create a revenue journal.
  A fully paid invoice is matched through its existing payment, not paid twice.
- Create an expense from a debit using the normal expense form, including supplier,
  allocation and VAT review. Posting and matching are one database transaction.
  Choose the actual bank ledger account as the counter account. Payment date,
  gross amount and currency must agree. Foreign-currency bank reconciliation is
  supported only when the ledger bank amount and currency agree exactly; it does
  not infer FX differences, fees or settlement splits.
- Classify private receipts/payments. Austrian credits have separate
  Familienbeihilfe / Kinderbeihilfe and Kinderbetreuungsgeld / Karenz categories;
  both are private, outside business revenue/expenses and VAT. No benefit category
  is inferred solely from the payer's name.
- Document exclusions and transfers with a reason. Exclusion itself does not post
  a transfer or a card settlement; the corresponding account movement still needs
  accounting treatment.

Supplier invoices that already reference the matched posted bank transaction are
marked paid when the full invoice total matches. Creating a payable settlement
for an unposted supplier invoice, allocating multiple bank lines to one ledger
booking, aggregated payments and automatic FX-difference journals are not included.

Original bank PDFs support payment evidence; they do not automatically establish
business purpose or an entitlement to input VAT. Existing receipt evidence stays
attached to the original booking. Files remain in private storage and are opened
with short-lived signed links.

Validation: source syntax review and whitespace checks only. No local tests, builds,
browser actions or SQL execution, following the owner's standing workflow.
Deployment builds do not establish authenticated functional QA. Owner checks:
upload the sample, review and balance it, match one existing expense and payment,
create one new expense, classify each family benefit, and confirm retries cannot
duplicate a posting. Check the matching ledger account for each bank.
