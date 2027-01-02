# Samly 1.0 (5) — superseded upload

App Store Connect app: 6847578566. Bundle: cc.samly.app. Team: Y56U8DFD7X.

## Included

- Native footer with Home, Sales, Scan, Costs and More. Scan opens Receipt scanner directly in the main persistent workspace.
- Supporting Duo workspace remains intact. Tapping the already active scanner route does not discard its unsaved photo.
- Native theme hides the web footer to avoid duplicates. Personal Spending is available in the native More menu.
- The live service retains the matching scanner shortcut for older installed builds.

## Build evidence

The canonical Google Drive Xcode project and repository mirror were both set to version 1.0 build 5. Release archive succeeded using Xcode 27.3. App Store Connect export succeeded with the existing team-managed distribution profile and Apple Distribution identity. Exported IPA bundle/version/team were verified, and `codesign --verify --deep --strict` passed. No device, simulator or functional tests were run.

Archive: `/Users/iacy/Library/Developer/Xcode/Archives/2027-01-02/Samly-1.0-5-ScannerFooter.xcarchive`.

IPA: `/Users/iacy/Library/CloudStorage/GoogleDrive-iacy.admin@gmail.com/My Drive/05_VIBE Projects/2026/Samly/XCode/samly/AppStore/1.0-build-5/samly.ipa`.

Logs: `/tmp/samly-build5-archive.log`, `/tmp/samly-build5-export.log`, `/tmp/samly-build5-upload.log`.

## Delivery status

Apple accepted this upload and processing reached VALID. It was not added to the internal TestFlight group. The user identified the existing version 1.1 train, so this accidental 1.0 upload is superseded by **1.1 build 6**. Do not distribute build 5. See `docs/IOS_TESTFLIGHT_BUILD6.md`.

## Testing

Use version **1.1 build 6** for testing. Build 5 remains undistributed and is retained only as upload history.
