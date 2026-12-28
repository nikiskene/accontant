# Receipt capture: tabs and restaurant shortcut

New Expense and receipt-inbox editing share a single subamount editor. Multiple lines appear as keyboard-accessible tabs showing VAT rate, gross amount and field-completeness status. A single expense has no tab bar. Totals and the difference remain visible above the active editor. Payment stays outside the tabs. Special VAT recovery, private-share and deductibility controls expand within the active line.

For Austrian companies, the restaurant checkbox sets up three empty lines on active expense account 7650: AT-V20 (20%), AT-V10 (10%), AT-V0 (Trinkgeld, 0%). Codes are looked up in the selected company's purchase classifications by exact code and checked against the expected rates; missing setup produces a visible error. The shortcut does not set VAT recovery or decide business deductibility. Existing allocations require confirmation before replacement. Unchecking retains entered amounts and removes the restaurant template labels.

Enter gross amounts from the receipt, including any tip in the receipt total. VAT calculates from gross while the tax value follows the calculated amount; an independently edited VAT amount is preserved. Empty restaurant lines (both gross and tax exactly zero) are omitted only when posting, including booked-receipt corrections. Draft saves retain empty template lines. Ordinary zero-value lines still require correction/removal. Total equality and all existing server posting checks remain required.

Descriptions inherit the main business purpose until individually edited. Explicit booking attempts open the first incomplete allocation. Tab checkmarks mean local subamount fields are complete; they do not certify tax treatment or replace server posting checks.

No SQL, backend deployment or data backfill is required. Account and VAT-code availability were inspected read-only. Functional testing and device QA remain owner-run; no local tests, builds or screen activity were performed.
