# Samly 1.0 (4) — TestFlight release

App Store Connect app: 6847578566. Bundle: cc.samly.app. Existing internal group: Samly beta tester.

## Included

- Live service: scanner uploads before VAT reconciliation; bounded QR detection, request/session recovery and photo retry; receipt date/VAT extraction and informational rewards-payment flags; visible booking errors; single-company open-trip assignment and existing printable trip summaries.
- Live service: My account, company creation, per-company @samly.cc addresses, supplier defaults, EU/FZCO separation and Viewer/Accountant invitations; assets/AfA and 2026 declaration preparation.
- Native host: shortcuts for the recent screens and a visible My account action; fresh-origin reload/navigation; separate receipt/document popup previews and printing.
- Preserves prepared native StoreKit/free-onboarding/deletion-request support.

## Release evidence

Canonical project remains the Google Drive Xcode project currently open on the owner's Mac. Repository source mirrors it. Archive: `/Users/iacy/Library/Developer/Xcode/Archives/2026-12-29/Samly-1.0-4.xcarchive`. Signed Release archive succeeded; `codesign --verify --deep --strict` passed. Upload log: `/tmp/samly-build4-upload.log`. Apple processing is `VALID`; internal state is `IN_BETA_TESTING`. Build ID `f40d8279-fb56-47ab-8efd-edc84a8e7fea` is linked to the existing internal group **Samly beta tester**. English TestFlight test notes are saved. The build-upload resource completed with no errors or warnings. No App Store review submission or public release is authorized by this TestFlight task.

## Owner device checks

Install build 4 from TestFlight. Confirm scanner photo/identify/upload and inbox handoff; restaurant VAT remains editable and is balanced only before booking; select an open trip and verify its summary; inspect/print receipt and trip documents; open My account and company settings; check iPad/Duo sizing and session/company selection. Native purchase/restore and external sign-in/deep-link flows remain separately unverified. No simulator, browser/camera interaction, SQL execution or financial postings were performed.
