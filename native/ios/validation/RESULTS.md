# Validation · 15 December 2026

- Simulator build: succeeded.
- Signed Release archive: succeeded.
- App Store Connect export: succeeded, version 1.1 build 2, Apple Distribution signing, expected bundle/team and get-task-allow=false.
- Four report-chart tests passed: multiple income accounts, income credits, signed losses, locale parsing and malformed data rejection.
- Synthetic browser fixture: chart rendered above source table at desktop and 390px width. Print emulation hid the chart and retained source rows. Fixture origin guard was adjusted only in the temporary local validation server; shipping script is restricted to samly.cc.
- Source comparison: salesDocumentPdf, exportPLPdf, exportBSPdf, exportCsv, DocumentLayoutPreview and DocumentTemplates are byte-identical to current main.
- The revenue-classification transaction used an atomic invariant to keep the company/period total constant and remove the confirmed wrong domestic classification; a subsequent read confirmed the target reporting classifications and unchanged total. No source invoice records were updated.
- Further simulator and visual testing stopped at the user's request. Duo runtime migration failed and the second display remained black; do not claim unfolded interaction validation. No signed-in app end-to-end, real-device camera, print or export QA is claimed.
- Private company amounts, identifiers and backfill SQL are intentionally excluded from repository fixtures and this results file.
