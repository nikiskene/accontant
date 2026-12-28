# Samly 2026: asset register and declaration preparation

## Install

Run **docs/AUSTRIA_2026_INSTALL.sql** once in Samly's Supabase SQL Editor. It contains migrations 108 and 109. It creates/extends the register and preparation tables and RPCs, installs the official field catalogue and reports installation flags. It does not create assets, post depreciation or submit a return. Existing asset rows are retained; they need review before use with the new posting workflow. No SQL was executed by the agent.

## Assets and AfA

Under the Austrian company choose **Anlagevermögen & AfA**. Enter a new asset or link an existing posted asset-account purchase. The New Expense success screen provides a direct register link when an acquisition was booked to a class-0 asset account.

The tax acquisition value excludes recoverable VAT and includes appropriate ancillary/non-recoverable costs. Enter the supplier address, useful life and in-service date. For older assets enter original tax cost, documented opening value and remaining life; uploading the provided JSON template imports up to 500 assets atomically and rejects duplicate original asset numbers. An import does not post an opening-balance journal: the ledger opening balance must already be recorded and reconciled.

Ordinary linear AfA, eligible degressive AfA (with the explicitly selected switch to linear), and confirmed GWG are available. Private share is applied once. If a linked receipt already excluded private costs, the server rejects a second private deduction. Ordinary cars require at least eight years, linear AfA and explicit confirmation of the manually determined tax cost/VAT treatment; luxury limits are not automatically calculated. Buildings, land and other special depreciation classes need separate treatment and are not auto-calculated.

Saving creates planned yearly rows. Annual posting requires an open calendar tax year, an unlocked period, an adequate asset-account ledger balance and all earlier years posted. Repeating the posting returns the same journal. Posted records lock editing. Reverse the latest posted year with a reason before correcting it; original/reversal journals and the prior schedule are retained through audit history. Later posted years must be reversed first. A disposal schedule writes off residual value; any sale proceeds must be recorded separately and explicitly confirmed.

Print the register for the selected year. It distinguishes planned and posted deductions and shows acquisition, supplier/address, opening/closing values, private share and disposal value.

## Declaration 2026

The new Austrian menu entry provides E1a, U1, E1 and an L1k preparation worksheet. The DE/EN switcher persists across visits and applies to these new screens and their menu entries. Existing application screens are not fully translated.

1. Select the profit method and business-income category and enter the taxpayer's tax number and identity.
2. Review account-to-E1a mappings. Suggestions are not auto-approved; non-deductible accounts require an exclusion reason. Save mappings and manual adjustments before reviewing the figures they generate. A changed manual amount invalidates prior figure review as well.
3. Review the proposed Kennzahlen. Rows link back to their ledger evidence. Override amounts with a reason where needed. Blank is distinct from an explicit zero. Bulk review applies only to displayed populated figures.
4. Review payment timing, private/non-deductible treatment, tax adjustments, opening assets, other income and the applicable supplements. Cash accounting is **not** inferred from the accrual ledger: reconcile settlement/partial/prior-year payments, document the adjustment and enter reviewed tax figures.
5. Enter the final business profit in E1 320 or 330 after applicable tax adjustments and allowances. Enter the reconciled annual U1 balance in 095. Special VAT cases, allowances and personal claims are not automatically calculated.
6. Save and export the transfer sheet or prefilled original PDF. Every export records an immutable snapshot. New ledger, asset or mapping changes invalidate previous figure review fingerprints. Draft blockers remain visible in the output.

Domestic sales VAT proposals use AT-U20/10/13 codes. Input VAT proposal 060 is suppressed if the input-tax postings lack ordinary domestic purchase evidence or include recognized reverse-charge/intra-community codes. Such cases require separate manual classification; a VAT account balance is not treated as sufficient evidence for 060. All U1 figures need review against submitted U30s and applicable adjustments.

The PDF files are the actual official 2026 E1 (30 September), E1a (23 September) and U1 (2 October) editions, stored locally for consistent printing. The numeric field catalogue maps official printed Kennzahlen to their AcroForm text fields. Filled values remain editable. U1 rate-box tax companions are filled for entered bases; other unnumbered personal/total fields may still need completion in the interactive PDF/FinanzOnline. L1k is a clearly marked preparation worksheet, not an official scannable paper form. No filing or authority acceptance is claimed. No XML submission or direct FinanzOnline integration is included.

## Owner-run checks

No local tests, builds, browser work or database SQL execution were performed. Syntax inspection and the hosting build cannot establish financial correctness. Please verify these flows before relying on final figures:

- A January ordinary asset: original/opening 3,000 EUR, three years, no private share: annual AfA 1,000 EUR. A second-half in-service date starts with 500 EUR and retains the remaining book value across the full schedule.
- Private share 10%: 1,000 EUR annual AfA splits into 900 EUR business and 100 EUR private; confirm no second reduction for already allocated receipt costs.
- GWG 1,000 EUR versus 1,000.01 EUR; eligible declining balance; car minimum life; disposal-year timing; fully depreciated retained records; actual opening balances.
- Save/edit before posting; stale-revision rejection; repeated posting; last-year reversal with retained journals; locked periods and inactive/cross-company accounts.
- Original receipt amounts/allocations remain unchanged by asset creation. A capitalized purchase is not also counted as a full ordinary expense deduction.
- Account mappings and subsequent amounts are explicitly reviewed. Changing the ledger or mappings invalidates earlier figure reviews. Cash/tax adjustments and final E1/U1 balances reconcile to external records.
- Download E1/E1a/U1, compare populated fields with the selected 2026 Kennzahlen, reopen in the intended PDF reader, verify values and print layout. Complete missing personal/unnumbered fields before filing. Review L1k per child separately.
- Use both languages, iPad and desktop widths. The older inbox and receipt forms retain their current language coverage.

## Official sources

- https://www.bmf.gv.at/services/finanzonline/informationen-fuer-softwarehersteller/softwarehersteller-jahreserklaerungen.html
- https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/abschreibung.html
- https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/geringwertige-wirtschaftsgueter.h
- https://service.bmf.gv.at/service/anwend/formulare/show_mast.asp?s=L1k

Source PDFs, their hashes and field names are recorded in this folder and `public/forms/at/2026`. The official XML/XSD are included as provenance; Samly does not yet implement the entire BMF validation rule set.
