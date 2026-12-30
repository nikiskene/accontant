# Existing expenses paid by the wrong account

Owner-run activation: `supabase/manual/123_card_to_bank_matching.sql` after 122.
Expect `card_to_bank_matching_ready: true`, then publish the website. No Edge
Function deployment is required. Installation changes no existing bookings.

The statement view and Bank Inbox already suggest posted entries against the
selected bank ledger account. They now also show possible matches recorded to a
credit-card account, labelled with the current payment account. EU's existing
`2790 · Kreditkarte` is recognized. Card accounts are identified by an explicit
card name or a ledger mapping used by a credit-card statement; other unrelated
bank/private accounts are not treated as cards.

A card suggestion requires an outgoing bank line with exactly the same signed
amount and currency as the expense's single negative card-payment line, and a
booking date within 90 days. There must be a positive business expense allocation
and a balanced posted purchase/journal. Date/reference affect ranking. The merchant,
receipt reference, amount, date and current payment account are displayed. These
are suggestions, not a claim that matching amounts alone identify the merchant.

“Change payment account to bank & match” opens a confirmation dialog. The user
must verify this was a direct bank purchase payment, not a settlement of a
legitimate credit-card bill, and provide a correction reason. Confirming posts:

1. A negative copy of the original journal, on the original expense date.
2. A replacement with the same allocations, VAT/private shares, dates, currency,
   references, cost centres, trip tags and stored AED conversion metadata. Only
   the single card-payment line's account changes to the selected bank account.
3. A match between the replacement and the bank statement row.

The original remains posted and unchanged. Original + negative copy + replacement
net to the original expense/VAT amount, with the corrected payment account. The
new `reversal_of` link and dedicated correction record preserve that history;
reversed originals are excluded from future matching suggestions. No existing
reversal RPC is changed or relied upon. Source receipts get a revision snapshot,
updated payment-account choice and replacement link; their reference and original
file remain unchanged. Individual trip-expense and supplier-invoice links follow
the replacement. Legacy attachments remain with the original journal, which is
retained in the correction history.

The entire correction and match are atomic. Retrying the same bank/source/payment
line/account returns the existing replacement. Already-matched entries, existing
reversals/corrections, locked periods, closed/submitted trips, fixed-asset postings,
multiple negative payment lines and ambiguous multi-receipt journals are excluded
or rejected. Both the expense and bank dates require open tax years. It does not
handle partial payments, aggregated card bills or an amount/currency mismatch.
A real card-bill settlement must keep the original card expense and reconcile the
bank-to-card movement separately.

Validation: live account/schema inspection, source syntax review and whitespace
checks only. No local tests, builds, screen activity or SQL execution, following
the owner's workflow. Owner check: find a known restaurant booked to Kreditkarte,
compare merchant/date/amount, preview the account change, confirm, then verify the
bank row is matched, the receipt points at the replacement and expense/VAT totals
are unchanged. Check that a repeated confirmation cannot post another correction.
