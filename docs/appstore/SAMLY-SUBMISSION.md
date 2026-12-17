# Samly · App Store submission handoff

Operator: IACy International FZCO. App: Samly – Taxes & Invoices. Apple app ID: 6847578566. Bundle: cc.samly.app. Subscription product ID: cc.samly.app.monthly. Base price: US$9.99/month. No introductory trial: the free edition has no time limit and includes 10 customers, 10 issued invoices and 10 receipts. Existing records remain readable/exportable after reaching the allowance or a paid subscription ending.

## Flow

1. Before signup: native Welcome describes the product and free allowance; Get started and Sign in remain available.
2. Signup and EULA: existing web signup creates the private company/account. The native wrapper no longer jumps directly to Companies when authentication changes; this preserves the pending-signup/EULA flow.
3. After signup: /samly/app opens the native plan landing with free usage, Continue to workspace, Plus benefits and Apple’s localized monthly price. It does not force payment.
4. Upgrade: the native Plan button and existing subscription links open the same screen. Stripe checkout is blocked in this native build. StoreKit handles purchase and restore; the backend verifies Apple’s signed transaction and binds it to the Samly account UUID. Existing paid/lifetime/complimentary accounts are not charged again.
5. Expiry/refund: paid creation rights end at verified expiry/revocation; free allowances apply again. Reading and exporting are retained. Sandbox purchases unlock only explicitly approved, temporary reviewer accounts.

## Already completed in this task

- Subscription schema, secure service-only entitlement recording, owner-readable status and server-side allowance enforcement applied to the connected backend before the user requested no further SQL execution.
- Functions samly-apple-subscription, samly-apple-notifications and create-samly-checkout deployed before that request.
- SAMLY_APPLE_APP_ID=6847578566 configured server-side.
- New web monthly checkout resolves a USD 9.99 monthly price; existing subscriptions are not repriced. Web display copy is updated in the source branch and needs normal website publication to appear publicly.
- The migration file is supabase/migrations/20261217150000_samly_apple_subscriptions.sql. No further SQL was executed after the user’s instruction.
- Focused allowance/security checks and the signed archive completed before the user requested no further testing. No purchase/restore transaction, sandbox renewal/refund or signed-in end-to-end app testing is claimed.

## Apple configuration — user actions

In App Store Connect, open Samly → Monetization → Subscriptions:

- Create one subscription group, Samly Plus.
- Add an auto-renewable subscription: reference name Samly Plus Monthly; product ID cc.samly.app.monthly; duration 1 month.
- Set the base territory to United States and price to USD 9.99. Apple localizes other storefronts. Do not promise every currency has the same numeric price.
- English display name: Samly Plus. Description: Create customers, invoices and receipts beyond the free allowance.
- German display name: Samly Plus. Description: Kunden, Rechnungen und Belege über das kostenlose Kontingent hinaus erstellen.
- Add the subscription’s review screenshot and availability. Complete required group localization and Paid Apps/tax/banking items. No free-trial introductory offer is needed for Samly.
- In App Information, configure App Store Server Notifications V2 for Production and Sandbox:
  https://ndktajhxihahgfdcsuij.supabase.co/functions/v1/samly-apple-notifications
- Attach the first subscription and its subscription group to the same draft submission as the app version.

The app presents the price supplied by StoreKit. If Apple has not made the product available, purchase stays disabled and Continue free remains available. Server code verifies Apple’s certificate chain and signature using Apple’s public roots; no new private App Store Server API key is required for this signed-transaction/notification implementation.

## User-run SQL and testing

Use REVIEW-ACCOUNT.sql to explicitly permit Sandbox access for a separate, non-exempt reviewer account. Do not use the operator’s lifetime-free account to test upgrade. Do not insert fake Production entitlements. Test real Sandbox purchase, restore, renewal, expiry/refund and free limits in TestFlight. Remove the reviewer allowlist after review. The SQL is provided for manual execution; it was not run by the assistant after the user’s instruction.

Check signup→EULA→free plan landing→workspace, the 11th-item upgrade message, continued reading/export, Apple purchase/restore and an already-paid user. Invoice/output designs and generators are unchanged by this work.

## Submission boundaries

The new archive uses version 1.0, build 3 to match the currently prepared first App Store version 1.0. Earlier TestFlight 1.1 (2) is not the selected release artifact. Upload the new IPA with Transporter and select 1.0 (3).

Before pressing Submit for Review, complete App Privacy, screenshots, support/privacy URLs and reviewer access, and confirm the in-app account-deletion requirement. An account-deletion request screen is included under Account settings. Run 20261217160000_samly_deletion_requests.sql manually to enable it. Requests are queued for the operator to process within 30 days; this does not automatically purge financial records or cancel Apple billing. The operator must process full account/personal-data deletion and document only legally required retained records. Before review, confirm the request works and that the operator can fulfil this workflow. The app is not fully ready for submission until this and the real Apple purchase flow are addressed.

No new build has been uploaded or submitted by the assistant. Browser automation was stopped; all Apple setup above remains user-controlled.

## Operator deletion processing

In the Supabase Table Editor, review samly_deletion_requests ordered by due_at. For each request, export/retain only legally required financial records, remove other personal data and storage, delete/anonymise the Auth account as appropriate for required foreign keys, revoke stale access, and mark the request completed with a retention_note explaining any statutory retained records. This is a manual operational queue; no automatic deletion is promised by the code. No deletion was performed during this implementation.
