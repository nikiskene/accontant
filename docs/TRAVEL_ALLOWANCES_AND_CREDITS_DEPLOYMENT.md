# Manual SQL deployment — 2 December 2026

## Release status

Released 2 December 2026. The user ran both SQL files successfully and supplied the installed function signatures. PR #21 merged into main as `30515b5cf905a22a8a3eadf5eefc2c06e89f4509`; Netlify production deployment `6b102861ad3844ea65f51cfe` is ready. The live samly.cc bundle contains both `credit_invoice_in_full` and `create_trip_with_allowances`.

The terminal deployment account still received Supabase 403 responses after GitHub was reconnected. Both `send-sales-document` and `send-payment-escalation` were instead deployed from the user's signed-in Supabase function editor, using the repository source. The function list visibly confirmed both were updated. No invoice, customer email, or trip expense was created to test production. Full authenticated end-to-end issuance and sending remain unexercised.


In the existing Samly Supabase project (`ndktajhxihahgfdcsuij`), run these complete files in order:

1. `supabase/manual/094_credit_invoice_in_full.sql`: full-credit action, credit-aware receivables and P/L, automatic-email delivery claim.
2. `supabase/manual/095_trip_travel_allowances.sql`: travel rates, trip calculations, expense guards, and the selected FZCO MD policy.

Each migration has its own transaction. Stop if SQL returns an error. Re-running these files is supported. Running them does not credit any invoice, send email, post trip expenses, or recalculate historical trips.

Expected final results: the credit action and P/L helper function names; 174 verified Austrian rates; `IACy International FZCO` with AED 400 / AED 600 and effective/approval date 2026-12-02; the new trip-creation function name. If the FZCO policy result is empty, do not claim a per diem: its seed deliberately targets only the exact existing FZCO company ID and legal name.

After SQL succeeds, deploy the `send-sales-document` and `send-payment-escalation` edge functions and release the frontend from this branch. SQL alone does not add the buttons or new trip form. Real email delivery and signed-in invoice/trip flows have not been exercised. Browser deployment changed only the two existing edge functions; the user performed the SQL installation.

## Trip behavior

New trips prefill the applicable rate and compute a saved draft allowance. With eligibility and expense classification completed, Create Trip adds the allowance expense entries atomically. Otherwise the trip holds an estimate until the details are completed. Existing draft trips can calculate/recalculate through the allowance panel; submitted/filed trips cannot be changed.

Austria uses the workspace country, not destination or currency, to select Austrian rules. The 174 country/city rates are from the official RIS schedule, verified 2026-12-02. Domestic rates are EUR 30/day and EUR 17/night. The verified rate window is 2025–2026; other years are held for review. Actual elapsed hours are calculated in Vienna time, with the >3-hour threshold and one-twelfth calculation. Location limits (5 consecutive/regular days or 15 irregular days), previous visits, provided lunches/dinners, and the foreign differential above EUR 45 are reflected in the estimate. Prior trips are not inferred from free-text destinations; the traveler records relevant previous visits. Split different destination rates and calendar years into separate trips. For foreign travel, the input times describe the period abroad (flight departure/arrival in Austria); domestic connecting portions require separate review. Overnight flat claims require actual stays with costs, and are not combined with hotel receipt claims. This is a calculation aid, not automatic certification of tax eligibility.

For IACy International FZCO only, the owner selected AED 400/day within UAE/GCC (AE, SA, BH, KW, OM, QA), AED 600/day elsewhere, on 2026-12-02. This is a company meals-and-incidentals policy, prorated by actual hours / 24 in Dubai time, not a government tax allowance. It is not applied retrospectively. Flights and hotels remain documented actual costs. Separately provided costs reduce the allowance. Owner/MD costs still require business-purpose and arm’s-length support. There is no default UAE overnight flat claim, no automatic input VAT claim, and no duplicate covered meal/incidentals receipts.

Allowance entries are source expenses, not fictitious cash payments. They use the existing Prepare / Submit trip posting workflow and its FX, classification, and accounting-period checks. The user selects an active expense account and a zero-VAT purchase classification; existing matching travel accounts and OOS codes are suggested where available. Claiming Austrian input VAT on allowances requires separate review and is not automated.

## Sources

- Austrian domestic and entrepreneur rules: https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/reisekosten.html
- Official foreign rates (current consolidated version): https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20001671&Paragraf=1&FassungVom=2026-12-02
- BMF guidance on provided meals and foreign differential: https://findok.bmf.gv.at/volltext?dokumentId=dca4ae0e-a5f3-4dac-9770-5e6dced9dfa5
- UAE business/employee/connected-person expenditure: https://tax.gov.ae/DataFolder/Files/Pdf/2024/Determination%20of%20Taxable%20Income%20-%2031%2007%202024.pdf
- The user-supplied Dubai government HR schedule applies to government employees, not a private FZCO. No government MD entitlement is inferred from it.
