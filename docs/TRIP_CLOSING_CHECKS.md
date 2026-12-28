# Trip layout and closing checks

Owner database step: run `supabase/manual/103_trip_closing_readiness.sql` in samly.cc before deploying this frontend. The final result should say `trip_closing_readiness: true`. This script changes functions only; it does not edit existing expenses, classifications, rates or ledger rows.

The add/edit form is on the left; a narrower, compact overview is on the right. Smaller screens put the form first. Supplier and description share a column, and original/converted amounts share another. Each saved row has an accessible status marker; tapping it reveals the actual missing information. Refresh checks reloads both saved rows and readiness without changing the open form.

The green marker means the saved receipt has no row blockers and there are no trip-wide blockers at the time checked. Amber shows row or trip blockers. Grey means not checked; a failed check request never produces green. Actual receipt facts and tax treatment still require human review. Closing re-runs the same database validator and then performs the existing atomic prepare/post workflow. The close rolls back if direct expenses did not end up linked to posted accounting entries.

Row checks cover company, supplier, description, date, valid positive amount/currency, account and purchase VAT classification, expense-date FX, supplier/cost-centre ownership, allowance overlaps, and existing posting state. Inbox receipts must be booked with a posted entry linked to this trip and any existing duplicate warning resolved. Linked receipts still awaiting review appear as a trip-wide blocker with a direct review link.

Trip-wide checks include write access, current lifecycle state, at least one expense, period locks, duplicate trip postings, the trip clearing account, open tax year, company-to-AED posting FX and input VAT account where needed. Closed historical rows are checked as posted entries, with historical inactive accounts permitted; they are not reopened or reclassified.

No local tests, builds, browser actions or SQL execution were performed, following the owner's standing workflow preference. Source changes received manual review and whitespace checks. The user-run SQL and deployment must precede device validation.
