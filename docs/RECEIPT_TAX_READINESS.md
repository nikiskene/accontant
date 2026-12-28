# Receipt inbox and trip readiness

Implemented on `codex/receipt-tax-readiness`. This release is not active until the database and application deployment steps below are complete. No SQL, tests, builds or browser activity were run during this change, following the owner's standing workflow preference. Source changes received manual review and whitespace checks only.

## One database action for the owner

Paste the complete contents of `docs/RECEIPT_TAX_READINESS.sql` into the **samly.cc** Supabase SQL Editor and run it once. It combines these ordered scripts:

1. `097_map_legacy_eu_receipt_alias.sql`: maps `iacyeu@iacy.com` to the same mailbox and EU workspace as `eu@iacy.com`. Backfills only unassigned, unposted receipts with exact recipient-header evidence and no conflicting entity aliases. Revisions and processing events retain the previous state. No ledger entries are changed.
2. `098_receipt_review_workflow.sql`: source retention, guarded recurring prefill, dated FX lookup, audited bulk entity selection, same-entity trip links and allowance overlap checks.
3. `099_trip_company_currency_reports.sql`: entity-currency reporting and consolidated trip posting. Leaves all existing ledger postings unchanged; freezes converted amounts for future trip postings.

The bundle checks the existing travel-allowance and currency-conversion foundation before changing anything. Its final read-only result shows the configured aliases and required function availability. Keep that result for the release handoff.

4. `100_explain_allowance_policy_dates.sql`: shows the actual policy-date blocker instead of claiming complete fields are missing. Does not backdate the company policy.

## Release sequence

After the SQL succeeds, deploy both edge functions to `ndktajhxihahgfdcsuij`:

```
supabase functions deploy receipt-source --project-ref ndktajhxihahgfdcsuij
supabase functions deploy ingest-receipts --project-ref ndktajhxihahgfdcsuij
```

Then release the frontend from this branch through the existing deployment pipeline. Do not release the frontend before SQL: the trip report and prefill use the new RPCs. Existing Microsoft credentials are reused; the new source function requires the same MS_ENTRA_TENANT_ID, MS_ENTRA_CLIENT_ID and MS_ENTRA_CLIENT_SECRET secrets as ingestion.

## Receipt workflow

- **To review / Lost and found / Booked** have visible queue counts and a company filter, including unassigned receipts.
- Unsupported/oversized/attached-message items stay in **Lost and found**. Small unsupported file attachments are retained in a private quarantine bucket as downloads. Historical unsupported files are recovered from the source mailbox on demand. Oversized files and attached messages have an **Open source email** action and manual fields. If Microsoft cannot supply a source, an explicit error remains; the item is not silently removed.
- Fixing and saving an item moves it to the review queue. Approving posts it. Duplicate and Ignore are explicit reviewer actions with history.
- Unassigned receipts can be selected in batches of up to 50 and assigned to an explicitly chosen entity. This preserves failed status and does not book anything.
- A confirmed receipt supplies a recurring template when entity, supplier, currency, amount and dedication match. Previous dedication choices are offered for matching supplier/amount receipts. Conflicting treatments or inactive/cross-company accounts do not prefill. The review summary shows copied business purpose and VAT/private/deductible amounts before approval.
- Dates, invoice numbers, duplicate overrides and exchange rates are not copied from another receipt. Stored date-based FX fills automatically when available and remains editable. Unknown rates require a value instead of silently using 1.
- Similar-looking documents can suggest an expense account only; fuzzy matching no longer copies historical VAT amounts, private shares, supplier identity or full tax treatments.
- **Book and next** advances directly. **Next receipt** skips without ignoring or altering the item. Existing duplicate, permission, tax-year and posting checks remain enforced.

## Trips

Select the company before creating a trip. It is shown explicitly on creation and cannot be changed afterwards. A receipt can select only a trip in that company; new associations require a draft trip.

Receipt-inbox bookings are linked to the trip's ledger dimensions and included in its report; filing the trip does not post them again. A receipt-only trip can be filed without a second journal entry. Hotel/meals/incidentals categories are checked against overlapping allowances in both directions. Complex private/VAT allocations should be booked through the receipt inbox and linked to the trip.

The printable PDF reloads the canonical trip data, shows the legal entity, purpose, dates, status, expense lines, totals per original currency and the combined amount in the entity's base currency. Different native currencies are never added together. Missing conversion means a pending total, not zero. Draft reports are labelled. Company-currency snapshots preserve future filed trip totals.

## Owner's manual acceptance pass

- Open an unsupported item in Lost and found; retrieve its original or source email; enter the missing details and save. Verify it moves to review and that another unsupported item remains visible.
- Verify legacy `iacyeu@iacy.com` receipts now show Nikolaus SKENE and `fzco@iacy.com` receipts show FZCO.
- Book one recurring receipt, then open a match: confirm amounts, purpose and VAT, and use Book and next. Changing amount or company must clear the automatic treatment; an unresolved duplicate must still block posting.
- In each entity, select a draft trip from receipt review and book an expense. Download its PDF, compare totals and entity, and check that native currencies stay separate. File the trip and verify the inbox receipt was not posted twice.
- Check the tax-year and accountant's final declaration reports separately. This release does not classify the remaining ambiguous receipts or certify that the declaration is complete.
