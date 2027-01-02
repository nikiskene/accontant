# Samly 1.0 (5) — scanner footer release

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

Upload is in progress using Xcode's existing account session. Apple processing and TestFlight group availability have not yet been confirmed. No App Store review submission or public release is part of this task.

## Owner device checks

Install the new build from TestFlight once available. Check footer placement and single-tap scanner access on iPhone/iPad; scan/upload/review a receipt; verify company/trip choice, repeated Scan tap preserving a draft photo, and Duo behavior. Confirm only one footer appears and it clears the home indicator and keyboard.
