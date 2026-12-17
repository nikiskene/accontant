# Samly for iPhone, iPhone Duo and iPad

Submission version 1.0 (build 3), bundle cc.samly.app, Apple team Y56U8DFD7X. Open samly.xcodeproj in Xcode. Requires iOS 17 or later. This directory is the version-controlled source; the user's Google Drive Xcode project receives the same source after validation.

## Release behavior

- Native mint Welcome and About screens, EN/DE introduction, returning-account shortcut, persistent welcome dismissal and replay from the logo/About.
- Matching mint native controls and bundled screen-only stylesheet for the existing https://samly.cc service. No website publication or database migration is needed for this app-specific theme.
- The stylesheet applies only to first-party HTML in the main frame, uses known UI classes, and is restricted to screen media. PDF/blob document frames never receive it. Navigation and file outputs continue to use existing service behavior.
- Wide Duo/iPad windows retain independent primary/supporting panes with a shared account; large accessibility text sizes collapse to one pane. Native header and working toolbar adapt to sign-in state.
- Reports adds a positive revenue/cost/net-result chart before generated P/L account rows. It reads exactly those rendered account rows, uses the same number locale and reporting currency, preserves signs for losses/refunds, and never modifies raw rows or exports. Unexpected schemas or invalid numeric cells suppress the chart rather than guess totals.
- ITSAppUsesNonExemptEncryption is false: the app relies on Apple's WebKit HTTPS implementation.

## Output boundary

The visual redesign adds native presentation resources; no web UI publication is needed. Invoice templates, amounts, VAT treatment, PDF generators, e-invoice payloads, CSV exporters, document layouts and issued invoice records are unchanged. A separate reporting-classification migration permits accounting classifications to be corrected without editing frozen invoice lines. A company-specific backfill was applied separately and is documented only in the private handoff; report labels reflect that correction, while report and document layouts stay the same. Existing document previews are rendered in isolated PDF iframes. The chart is hidden in print, and all mint theme rules are @media screen.

The P/L table retains its ledger sign convention; the overview presents revenue as the inverse of income credit balances and costs as expense/cost-of-sales debits. This is report revenue, not the dashboard's invoices-only or cash-collected KPI. All currencies in a generated P/L follow the service's reporting currency and rate conversion. No additional conversion or invented monthly series is added by the native chart.

## Build and tests

From repository root:

```sh
node --test tests/samly-native-report-chart.test.mjs
xcodebuild -project native/ios/samly.xcodeproj -scheme samly -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build
xcodebuild -project native/ios/samly.xcodeproj -scheme samly -configuration Release -destination 'generic/platform=iOS' -archivePath /tmp/Samly.xcarchive -allowProvisioningUpdates archive
```

Export the signed archive with app-store-connect method and team Y56U8DFD7X. Nothing in this repository automatically uploads or submits a build. Use a manual internal TestFlight group for the Transporter upload if the automatic Xcode group does not accept it.

Validation evidence and remaining limits are recorded in validation/RESULTS.md. Test/fixture values are synthetic. Private company audit results are kept out of the source repository.

## App Store subscription release

See docs/appstore/SAMLY-SUBMISSION.md from the repository root. Product cc.samly.app.monthly uses USD 9.99/month as its base price. The native Welcome and post-signup plan landing permit free access; StoreKit supplies the displayed local price, purchase and restore. Transactions use the Samly account UUID and are checked server-side with Apple’s certificate/signature verifier. Native Stripe checkout links are intercepted. No free-trial claim is made.

The operator is IACy International FZCO. Account settings includes deletion initiation; its separate SQL must be run manually, and the operator must process the request queue within the disclosed 30 days. No automated data purge was implemented or performed. Apple product/group setup, reviewer Sandbox allowlisting, purchases and final App Store metadata remain user-controlled.
