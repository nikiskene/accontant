# Declarations and P&L audit follow-up

Private reconciliation evidence is stored outside the repository in `/Users/iacy/Documents/Samly/Audits/2026-01-01_to_2026-02-28/`. Financial records and original receipts are not committed here. Audit used read-only REST/RPC requests and independent Decimal arithmetic; no SQL execution, ledger writes, classification changes or rate changes.

P&L account sums reconciled for Austrian Jan-Feb 2026, full Austrian 2026, FZCO 2026 and FZCO 2025, including existing immutable-invoice reporting-classification overrides and credit notes. Foreign posted-ledger snapshots matched configured conversion. Remaining data limits: undated/unassigned receipt backlog, incomplete 2026 EUR/AED rates and declaration/issued-invoice source reconciliation. These are not resolved by display fixes.

## Changes

- PDF sign convention preserves losses and expense credits/refunds rather than applying absolute values.
- Report context is invalidated on company/type/date/year changes; stale asynchronous responses are ignored. Generated period is visible and account codes retain their original format. Local dates avoid UTC rollover.
- Migration 117 makes layout totals add the same rounded account amounts shown in the raw report, removing a possible one-cent difference from hidden fractional FX amounts. It preserves live source-row classification logic.
- Navigation is Declarations / Erklärungen. Tax year is selected/created inside the page. Migration 116 reuses/creates one calendar year in an authorized Austrian EUR company. It does not create filings or copy another year's values.
- The 2026 editor validates response shapes before applying state, catches async load/save errors, exposes loading state and sits inside a recoverable render error boundary. A white screen's exact device exception was not available; the change prevents silent render failure and shows diagnostic details instead.
- Only 2026 official forms/field mappings and declaration calculation backend are configured. Other years are selectable/creatable but display an explicit unsupported-form message and never run 2026 calculations/exports.

## Owner action

Run `docs/DECLARATIONS_AND_REPORT_FIXES_INSTALL.sql` (116 + 117). Reload Samly, open Declarations, select 2026, and report any visible error details if loading still fails. Verify year creation; new years do not have official forms until configured. Re-export a loss-period P&L to verify the negative result and compare displayed-account sums with layout totals. No local builds/tests, browser/camera activity, or SQL execution were performed.
