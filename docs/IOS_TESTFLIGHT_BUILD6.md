# Samly 1.1 (6) — scanner footer TestFlight release

App Store Connect app: 6847578566. Bundle: cc.samly.app. Team: Y56U8DFD7X. Existing internal group: Samly beta tester.

## Included

Native footer: Home, Sales, Scan, Costs and More. Scan opens Receipt scanner directly in the main persistent workspace without disturbing the supporting Duo pane; re-tapping the active scanner route preserves its current photo. The native theme hides the web footer to prevent duplicates. Personal Spending is available in More.

## Version correction

The existing TestFlight history includes version 1.1 build 2. This release therefore uses **1.1 build 6**, rather than continuing the stale 1.0 project setting. The accidental 1.0 build 5 upload processed successfully but was never added to the internal tester group and is not the release for testing. Both the canonical Xcode project and repository mirror now use 1.1 (6).

## Build and delivery evidence

Release archive and App Store Connect distribution export succeeded using Xcode 27.3. The exported IPA was verified as cc.samly.app, version 1.1 build 6, and passed codesign verification. Xcode reported upload success. Apple processing is **VALID** and the internal build state is **IN_BETA_TESTING**. Build ID `67e979e6-145d-4734-8184-99a4b9e947c9` is linked to the existing internal group **Samly beta tester**. English TestFlight test notes are saved. The build-upload resource completed with no reported errors or warnings. The accidental 1.0 build 5 was checked and remains outside this group.

Archive: `/Users/iacy/Library/Developer/Xcode/Archives/2027-01-02/Samly-1.1-6-ScannerFooter.xcarchive`.

IPA: `/Users/iacy/Library/CloudStorage/GoogleDrive-iacy.admin@gmail.com/My Drive/05_VIBE Projects/2026/Samly/XCode/samly/AppStore/1.1-build-6/samly.ipa`.

Logs: `/tmp/samly-build6-archive.log`, `/tmp/samly-build6-export.log`, `/tmp/samly-build6-upload.log`.

No simulator, camera or device/functional tests were run. The user performs testing. No SQL, financial postings, App Store review submission or public release is part of this task.

## Owner device checks

Install 1.1 (6) from TestFlight. Check footer placement and scanner access on iPhone/iPad; scan/upload/review a receipt; check company/trip choice, re-tapping Scan while a photo is unsaved, and Duo behavior. Confirm only one footer appears and it clears the home indicator and keyboard.
