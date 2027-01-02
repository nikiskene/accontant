# Scanner footer and iOS status

These notes describe the initial source change. The subsequent native release is **1.1 build 6**, available in the internal TestFlight group; see `IOS_TESTFLIGHT_BUILD6.md`.

The latest release evidence in `docs/IOS_TESTFLIGHT_BUILD4.md` records Samly 1.0 build 4 as processed and in the internal TestFlight group, uploaded on 2026-12-29. No current App Store review/public-release state was independently fetched for this change. The local canonical Xcode source matched the repository release mirror before editing.

## Shortcut in the installed app

The live service footer contains Home, Sales, Scan, Costs and More. Scan goes straight to the existing receipt-scanner screen. In the native host, the footer stays visible at iPad/Duo widths, with matching bottom content padding. Existing installed builds receive this after a fresh-origin reload. Company choice, camera/photo permissions, capture and accounting handoff retain the current scanner workflow.

## Canonical native source

Updated `samly/ContentView.swift` and `samly/SamlyTheme.css` in the canonical Google Drive Xcode project and `native/ios/` mirror. The native footer is visible while signed in, outside welcome screens. It opens routes in the main persistent workspace, leaves the supporting workspace alone, and ignores a repeated tap on the currently open route. Its More menu includes the existing workspace routes and Personal Spending. The new native theme hides the service footer to avoid duplicates.

No native build number was incremented, no archive/export was created, and no new TestFlight/App Store upload was made. The change is ready in the open project for the next native build. No simulator, browser, camera or device tests were run.

## Owner checks

Reload Samly and confirm the center Scan footer button opens Receipt scanner on iPhone and iPad. In Duo mode, verify the supporting pane remains intact. In a future native build, confirm only one footer appears, the home indicator does not overlap it, and an active Scan tap preserves an unsaved receipt photo.
