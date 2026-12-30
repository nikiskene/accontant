# Book and match directly from a statement

Owner-run activation: `supabase/manual/122_statement_booking_workbench.sql` after
118. Expect `statement_booking_workbench_ready: true`. Then publish the website.
No Edge Function change is required. Existing ledger entries are not rewritten.

Open Accounting → Bank statements → Open statement · matches & bookings.

1. Review the extracted rows. Correct date, currency, amount and description.
   Approve rows individually or use “I reviewed the remaining rows”.
2. “Ignore for booking” is a reviewed decision, not row deletion. The signed amount
   still contributes to opening balance + movements = closing balance. Ignored
   rows still require a valid date, amount and statement currency. On preparation
   they remain bank rows, marked excluded with an audit note and no ledger entry.
3. “Check balance & enable bookings” rechecks the full statement and prepares its
   rows. The opened statement stays on screen and shows the booking workbench.
4. Choose the actual ledger bank/clearing account for this bank. The choice is
   saved in that company's bank registry. Suggestions use this account and the
   existing company/currency/signed-amount checks, ranked by date/reference.
5. Each row shows suggested existing bookings/payments/invoices, an explanation,
   Confirm match, View all matches and Create booking. Matches require explicit
   confirmation. Existing invoice payment behavior is unchanged: it updates the
   receivable; it does not create a revenue journal.

“Create booking” supports:

- Private payments or receipts: explicitly choose the private/owner equity or
  clearing account. The bank debit/credit and opposite private entry are posted
  together; the private status now has an actual journal. Austrian 9600 equity
  is suggested only when available in the selected company's active accounts.
  Family/childcare allowances remain private, outside business income and VAT.
- Incoming refunds: choose Finanzamt/tax, SVS or other refund, then the correct
  account. Tax refunds require a clearing or equity account; SVS/other refunds
  can use a reviewed expense reversal, income or clearing account as appropriate.
  No account or tax treatment is inferred solely from the payer's name.
- Bank fees: choose an expense account. The direct journal makes no VAT claim.
  Use the full expense form if tax/split/receipt treatment is needed.

The preview shows both signed account movements in the company's currency.
Foreign-currency direct journals require a verified dated conversion rate; the
original signed bank amount, currency and rate are retained in reconciliation
and audit metadata. Posting, linking and marking the bank row are one database
transaction. Identical retries return the existing journal; a different request
for an already-booked row is rejected. Open tax years, locked periods and company
account boundaries are checked on the server.

Existing private classifications without a journal are visibly flagged “Private ·
not yet booked” and can be posted now. Nothing is automatically backfilled to the
ledger. Existing imported statement rows are linked to their bank rows using the
current or legacy import hash; ambiguous/missing links do not permit duplicate
creation. Existing “ignored” rows from older imports that never created a bank
row remain visible as historical ignored rows.

Ignored bank rows without financial links can be restored for booking, with an
audit event. This does not change statement amounts or the historical review
choice. PayPal/card settlement classification is not an expense; excluding a row
creates no transfer journal. Any actual clearing-account movement still needs
its appropriate account treatment and must not be booked twice.

The full expense form remains available for debit rows needing VAT, private-share
or split allocations. It receives the selected bank ledger account and returns to
the same statement when booked. Existing foreign-currency/split settlement limits
of receipt-to-bank matching remain unchanged.

Validation: source syntax review and whitespace checks only. No local tests,
builds, SQL execution or screen activity, following the owner's workflow. Owner
review: ignore one row and verify an unchanged statement balance; confirm an
existing expense; post one private debit/credit and one refund to chosen accounts;
retry after a network interruption; restore an ignored row; check that a posted
row offers no second booking and that receipts return to the original statement.


### Automatic booking completion (125)

Apply `supabase/manual/125_statement_completion_and_vat_summary.sql` after 122–124,
before deploying the updated frontend. The list and workbench show **Booking
completed** once every non-empty imported statement row has a valid posting,
linked customer payment, or deliberate exclusion. The underlying import status
remains `imported` so imported-row protections still apply. Completion is
calculated from current records on each reload and after booking actions;
restoring an exclusion or reversing a linked posting reopens the displayed
status. Stale booking links are flagged rather than silently booked twice.

The same install restores the Reports / VAT Summary RPC with the argument names
used by the client, member-only execution, and the current Austrian/UAE VAT
account codes. It uses signed posted ledger lines and does not change postings.
This operational ledger summary is not a VAT declaration or tax assessment.

Run `npm run test:statement-vat` for the database regression tests. After SQL
installation and frontend deployment, verify a completed statement, restore a
test exclusion in a test company, and generate the VAT report for each company.
