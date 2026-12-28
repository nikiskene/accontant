# Samly: Austrian declaration workspace for 2026

Status: original scope and implementation specification. See `docs/austria-2026/README.md` for the implemented workflow, owner-run installation and remaining limits. This is not a verified filing feature. The owner selected 2026. No declaration has been filed and no financial records were changed during this review.

## Intended result

A single Austrian declaration workspace prepares the selected business's 2026 figures and the taxpayer's applicable personal supplements. Show the official form, section, Kennzahl, label, amount, evidence and readiness status. The same reviewed dataset drives FinanzOnline copy values, printouts and a later XML export. Keep the FZCO ledger separate; personal foreign income requires a separate classification decision rather than consolidating company ledgers.

## Forms and applicability

| Form | Scope | Selection rule |
| --- | --- | --- |
| E1 | Personal income-tax return | Core return subject to the taxpayer's filing/residency position. |
| E1a | Sole-trader business income | The missing business supplement in the requested list. Distinguish business activities when needed. |
| E1a-K | Simplified small-business supplement | Alternative only after the eligibility and profit-calculation method are established, not an automatic addition to E1a. |
| U1 | Annual VAT return | Determine from VAT regime and actual filing obligations, including exceptions; reconcile against periodic filings. |
| L1k | Child-related claims | One supplement per child where relevant; requires personal/family information and allocation decisions beyond bookkeeping. |
| L1k-bF | Family bonus in special circumstances | Conditional; monthly circumstances may require additional information. |
| L1ab / L1d | Extraordinary burdens / special-expense supplements | Conditional personal questions. |
| E1kv | Capital income supplement | Conditional; foreign distributions or investments must be reviewed separately. |
| E1b / E11 | Rental income / partnership interests | Conditional; do not infer applicability from ordinary supplier invoices. |
| L1i and other international sections | Specified employment/cross-border matters | Conditional; not a universal form for all foreign income. |
| U30 and ZM | Periodic VAT / recapitulative statements | Separate ongoing obligations where applicable; not substitutes for U1. |

BMF publishes the [2026 annual-return structure, XML schema and validation documents](https://www.bmf.gv.at/services/finanzonline/informationen-fuer-softwarehersteller/softwarehersteller-jahreserklaerungen.html). The [Einkommensteuer form catalogue](https://service.bmf.gv.at/Service/Anwend/formulare/show_mast.asp?STyp=KAT&Typ=SM&s=Einkommensteuer) identifies the individual supplements. The form list is an applicability checklist, not a conclusion that every listed form is required for this taxpayer.

## Current Samly findings

The read-only inspection before implementation (28 December 2026) found:

- Fixed Assets is a list of cards; there is no complete asset-entry, annual-posting or printable-register workflow in that screen.
- The Austrian workspace currently has zero fixed-asset records and zero depreciation-schedule records. Existing assets must be imported or entered; an empty register cannot establish that the business owns no assets.
- An asset-creation RPC and schedule table exist in migration 024. The RPC needs hardening before use: method/GWG combinations can be inconsistent, nullable degressive rates evade the current range check, account-company validation is missing, and a degressive schedule has a fixed loop horizon that can leave a residual balance. There is no linked annual posting workflow in the current screen.
- Reports exposes P&L, balance sheet, trial balance and VAT summary. It does not expose a complete E1/E1a/U1/L1k declaration workspace.
- Live form metadata contains two U30 versions and a draft 2026 U1 version. The three stored Austrian VAT mappings are unverified. A verified form-version label does not mean every Kennzahl or ledger mapping is implemented.
- Income-tax profit calculation must be configured separately from VAT cash/accrual treatment. The existing VAT-method setting cannot establish whether the business uses Einnahmen-Ausgaben-Rechnung, a permitted pauschal method or a balance-sheet method.

Source references: `src/pages/FixedAssets.tsx`, `src/pages/Reports.tsx`, `src/pages/AustrianTaxSetup.tsx`, `supabase/manual/020_add_austrian_tax_assets_defaults.sql`, `supabase/manual/023_add_austrian_tax_year_and_finanzonline.sql`, `supabase/manual/024_add_austrian_afa_workflow.sql`.

## Everyday asset capture

1. During receipt entry offer “This purchase is a fixed asset”. Link the selected receipt subamount to its asset record; retain the original document and existing audit trail.
2. Ask for the description/category, purchase date, in-service date, supplier/address, cost components, recoverable input VAT, business/private use and useful life. Show a short explanation for each decision and prefill only evidenced values.
3. Offer GWG where eligible, ordinary linear AfA and supported eligible alternatives. Special classes or uncertain treatment remain visibly unresolved.
4. Save the asset and acquisition linkage atomically. Capitalized cost and later AfA must not also remain as a full ordinary expense deduction. Mixed receipts can contain both assets and ordinary costs.
5. Show a clear annual schedule and the current-year tax deduction before confirmation. Saving a receipt alone must not silently post an annual AfA entry.

The required [Anlageverzeichnis](https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/einnahmen-ausgaben-rechnung.html) records individual assets, acquisition details, supplier identity/address, useful life, annual AfA and residual value. Maintain and print this register; it is generally retained rather than routinely attached to the return.

## AfA and register requirements

- Import pre-2026 assets with documented original cost, prior accumulated depreciation, remaining useful life and opening book value. Never restart their depreciation from the import date.
- Determine the tax cost basis from actual acquisition costs and VAT recovery, including eligible ancillary costs. Handle private use and deductibility without applying the same reduction twice.
- For ordinary linear AfA, use the appropriate useful life and in-service timing, including applicable first-year and disposal-year half-year treatment. Review special classes separately.
- Eligible degressive AfA needs the permitted rate, exclusions and a controlled transition to linear depreciation. Do not truncate the schedule merely because the initially entered useful-life loop ends.
- Support disposals, proceeds, retirements, later capital additions, corrections and retained fully depreciated assets. Show opening value, additions, disposals, AfA, accumulated depreciation and closing value per year.
- GWG is an election with eligibility checks. The current EUR 1,000 limit depends on VAT entitlement; the relevant deduction year also depends on the profit method. A date-versioned rule must cover imported historical assets.
- Track potentially relevant Gewinnfreibetrag / Investitionsfreibetrag decisions separately with their eligibility, evidence and holding-period effects. Do not auto-claim either from an asset purchase alone.
- Annual posting is idempotent and linked to the tax year. A repeated action cannot post the same AfA twice. Corrections to closed years use explicit reviewed versions and correction entries.

Official background: [USP Abschreibung](https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/abschreibung.html), [USP GWG](https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/geringwertige-wirtschaftsgueter.h).

## Declaration calculations and review

- Import the 2026 official field catalogue and validation rules; preserve leading zeroes in Kennzahlen. Do not copy previous-year field positions or assume every field has a Kennzahl.
- Version account-to-E1a mappings separately from VAT-context-to-U1 mappings. Account code alone is insufficient for all tax treatments.
- Separate accounting profit from taxable profit. Respect the confirmed profit method, payment timing where relevant, private use, non-deductible amounts, AfA/GWG and applicable tax adjustments.
- Reconcile U1 to posted VAT transactions, reverse charge, intra-community items, allowable input tax, corrections and prior U30 declarations. Capture actual submitted/payment information rather than assuming bank payments equal declared VAT.
- Add personal information as explicit inputs: child claims, other income, losses carried forward, personal deductions and relevant foreign-income facts. Never manufacture personal values from the business ledger or copy another person's historic claim.
- Every calculated amount drills down to its transaction, receipt, asset or explicit manual entry. A manual adjustment needs a reason and keeps both calculated and overridden values.
- Distinguish zero, not applicable, missing and unverified. Unknown is never exported as zero. Identify unresolved receipt queues and their potential effect on the selected year's totals.
- Keep “calculated”, “reviewed”, “exported”, “submitted” and “accepted” separate. Freeze a dated export snapshot; later corrections create a new version. Acceptance requires the authority's confirmation, not a successful file download.

## Output and printing

Provide two outputs from the same reviewed snapshot:

1. **FinanzOnline transfer sheet:** official form/section/Kennzahl/description/value in the order of the 2026 declaration, with copy actions and a compact print view.
2. **Form printout:** fill the actual official 2026 PDF where a suitable downloadable form is available. Preserve field placement and form version. Where only an official paper form is offered, provide a clearly identified preparation worksheet following its sections.

The BMF [L1k catalogue](https://service.bmf.gv.at/service/anwend/formulare/show_mast.asp?s=L1k) states the form is not available for download and offers accessible/paper routes. A Samly worksheet must not claim to be an officially accepted machine-readable substitute. VAT returns are generally electronic; [USP explains the paper exception and that filing itself is free](https://www.usp.gv.at/themen/steuern-finanzen/umsatzsteuer-ueberblick/umsatzsteuervoranmeldung-und-umsatzsteuererklaerung.html).

A previous declaration can identify relevant sections and presentation, but its values and applicability must be reviewed for 2026. The prior declaration mentioned in chat was not available as an attachment during this review.

## Transmission options

FinanzOnline use is free. A paid gateway should not be assumed necessary. BMF publishes [XML transmission specifications](https://www.bmf.gv.at/services/finanzonline/informationen-fuer-softwarehersteller/datenstromuebermittlung.html) and 2026 schemas, so a later validated export/upload workflow is worth evaluating before a fully authenticated integration. Credentials, authorizations, schema validation and authority acknowledgements are separate implementation requirements. Do not mark an exported or merely transmitted file as an accepted declaration.

## Implementation order and completion criteria

1. Obtain the previous declaration and asset register; confirm the 2026 profit method, VAT regime and relevant personal supplements.
2. Complete asset entry/import, depreciation calculation, annual posting and the printable register.
3. Implement E1a and U1 mappings and the declaration transfer sheet with reconciled totals and traceable evidence.
4. Add E1 personal completion and the applicable L1k/other supplements, then official-form output where available.
5. Add validated XML export and, only if worthwhile, direct transmission.

Before any final-ready label, the required field mappings must be evidenced against the 2026 source, all relevant transactions and assets reconciled, missing personal inputs resolved, and the financial calculations meaningfully verified. The owner's standing preference remains: no local builds/tests, browser activity or SQL execution by the agent. Financial checks and SQL installation require the agreed owner-run workflow; source review or a hosting compile cannot certify declaration correctness.
