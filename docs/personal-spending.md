# Personal Spending

An owner-only personal spending area at `/personal-spending`, under **Private → Personal Spending**. It uses no company workspace, tax year, accounting transaction, posting or report tables. Company members and accountants receive no access through workspace membership.

## Activation

1. Run [`supabase/manual/128_personal_spending.sql`](../supabase/manual/128_personal_spending.sql) manually in the **Samly** Supabase SQL editor. This creates five private tables, owner RLS, a private 12 MB storage bucket and controlled import RPCs. It does not import any local statements. Run this once; the script is transactional, but is not a repeatable migration.
2. Set `OPENAI_API_KEY` in the Samly Supabase Edge Function secrets if it is not already configured. Never put it in a `VITE_` variable. Optional: `PERSONAL_SPENDING_AI_MODEL`, default `gpt-5.4-mini`.
3. Deploy the new function from this checkout:

   ```sh
   supabase functions deploy personal-spending --project-ref ndktajhxihahgfdcsuij
   ```

   `supabase/config.toml` disables the legacy gateway JWT check for this function. The handler independently validates every user bearer token with `auth.getUser()` and verifies ownership. Its service-only database RPCs cannot be called by ordinary authenticated clients.
4. Publish the frontend through the normal Samly release process after applying the SQL and deploying the function.
5. Open `/personal-spending` while signed in. Existing company and tax-year selectors are hidden on this page.

SQL execution, function deployment, frontend deployment, automated tests, builds and browser checks were not performed during this implementation, following the user's existing Samly workflow preference.

## User flow

- Enter a stable card/account label, without a card number. Choose up to 12 PDFs/CSVs and upload. Uploading itself makes no OpenAI calls. Exact file hashes are deduplicated across the user's uploads.
- Extract each uploaded statement. PDFs go to OpenAI once; the transaction list is then saved for review. CSV is parsed on the server without an AI call.
- Open the original statement and check the extracted dates, amounts, merchant, currency, category and kind. Correct rows as needed. Review printed control totals when available. They are **purchase/refund totals**, not the card balance or amount due. Missing printed totals are explicitly shown; differences are flagged in the extraction notes.
- Transactions use positive amounts and an explicit kind: `spend`, `refund`, `payment`, `transfer`, `income`. Only purchases/fees and refunds affect spending totals. Refunds reduce spending on their posting date. Currency is the settlement currency, not the original foreign-currency amount.
- Overlap detection compares account label, date, merchant, amount, currency and kind. Occurrence counts preserve repeated identical purchases within one file. Matching rows in another statement are flagged and initially excluded; users can restore genuine separate purchases. This is a conservative heuristic, not a guarantee of matching differently worded bank transactions. Use the same account label across months.
- Confirm the reviewed statement to include it in the dashboard. Unconfirmed rows never contribute to totals or advice. Corrections remain possible after confirmation.
- Choose a year/month and currency. Net spending, purchases, refunds, monthly totals, categories and merchants use integer-cent arithmetic in normal code. Different currencies are never added together. Empty months mean no uploaded purchase/refund data, not verified zero spending.
- Save optional goals and request an analysis. The server independently loads the user's confirmed rows and aggregates them. Advice receives merchant/category/month totals, recurring merchant candidates, the selected period, previous period, year-to-date context and goals. It receives no raw statement files during this step. Comparisons are explicitly caveated for partial coverage.
- Reopening unchanged advice reuses a saved result. Edits, additional confirmed data or changed goals alter the dataset hash. An old report is visibly marked as potentially outdated until refreshed.
- Repeat uploads and analysis manually at each month end. No email, scheduled reminder or bank connection is created.
- Deleting a statement removes its stored file and transaction rows and clears the user's saved analyses, including derived suggestions. API usage metadata remains for request limits. Other statements and company accounts remain intact.

## CSV format

The dashboard downloads a template with these exact columns:

```csv
date,merchant,amount,currency,kind,category,description
2026-01-03,Example grocery shop,42.50,EUR,spend,Groceries,Weekly groceries
2026-01-05,Example shop,10.00,EUR,refund,Shopping,Purchase refund
2026-01-10,Card repayment,500.00,EUR,payment,Other,Monthly card settlement
```

Use ISO dates, positive decimal-point amounts with at most two decimals, a single settlement currency per file, and one of the displayed categories. This first version does not map arbitrary bank CSV columns automatically and does not support three-decimal currencies. The CSV examples are sample data; replace them before uploading.

## API usage and limits

- Up to 20 PDF pages, 12 MB and 500 transactions per statement. Password-protected/unreadable PDFs need an unlocked copy or template CSV. Incomplete AI output is rejected rather than silently importing a partial list.
- Server-enforced reservation: one spending job at a time per user, up to 20 AI attempts in a rolling 24 hours and 60 in 30 days. CSV import does not consume that allowance. This permits an initial 12-month import. These are **request limits**, not a dollar cap. Provider-level budgets can provide an additional cap.
- Extraction output is capped at 26,000 tokens and advice at 2,200 tokens. API input/output usage is saved per attempt when returned by the provider and shown for the rolling 30 days. Failed attempts count toward request limits; provider failures may not include token usage.
- Ordinary uploads, dashboard calculations, transaction corrections and reopening current saved reports make no OpenAI requests.
- Requests use `store: false`. Original statements remain in private Supabase storage until deleted. PDF extraction sends document contents to OpenAI; model instructions omit cardholder identifiers from the extracted rows. `store: false` is not a promise of zero provider retention.
- A request interrupted by a function timeout can be recovered after 10 minutes with **Recover / retry**. Failed attempts can be retried subject to limits. Successfully extracted/confirmed statements cannot be extracted again, protecting corrections and preventing repeated API spend.

## Manual acceptance checks

1. Upload a small PDF, extract, inspect the original and confirm. Check a known purchase, refund and card repayment: the repayment must not inflate spending.
2. Import the edited CSV template and check its totals. It should add zero AI attempts.
3. Upload the same file again: it should be skipped. Upload an overlapping different file with the same account label: possible duplicate occurrences should start excluded.
4. Correct a category, amount, date and inclusion flag. Check that the selected period totals update and saved advice becomes outdated.
5. Generate advice, reopen it unchanged and check the AI attempt count does not grow. Change goals and regenerate once.
6. Add a second currency and select it. Verify no mixed-currency total is shown.
7. Sign in as a different user, including a member of the same company. Statements, files, goals, advice and usage must be private to the original owner.
8. Delete a statement. Its transactions and saved reports should disappear. The accounting/tax reports should remain unchanged.
9. Try a password-protected PDF or malformed CSV. Confirm it produces a readable error and no confirmed partial import.

This initial release has not been runtime validated. In particular, verify real card-statement extraction, function bundling, owner isolation and mobile usability before relying on its figures.

## Reuse existing tax/bank uploads (SQL 129)

Run `supabase/manual/129_personal_spending_reuse_bank_statements.sql` once after SQL 128. No Edge Function redeployment is needed for this addition. In Personal Spending, open **Choose from tax / bank uploads** and select an already extracted statement. The picker uses existing bank-statement access permissions; the database independently checks access before copying any rows.

The operation creates a private review snapshot from extracted rows, with source statement/row references. It does not duplicate the original PDF, call OpenAI, change tax classifications or create accounting bookings. Reusing the same source or file returns the existing spending import. Business rows start excluded, known internal transfers and card settlements keep their non-spending kinds, other debits start as spending, and incoming amounts start as income. Categories start as Other. Review refunds, unknown rows, cash withdrawals and duplicates before confirming. Tax-side ignored rows are retained because an accounting exclusion is not necessarily a spending exclusion.

Deleting the spending snapshot keeps the original bank statement and file. Opening its source checks current tax-side permissions again. Later tax edits do not sync automatically; the spending snapshot and any spending corrections stay independent. The initial reuse operation supports 1–500 non-zero extracted rows per statement.
