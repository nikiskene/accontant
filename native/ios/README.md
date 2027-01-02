# Samly iOS

Canonical Xcode project: `/Users/iacy/Library/CloudStorage/GoogleDrive-iacy.admin@gmail.com/My Drive/05_VIBE Projects/2026/Samly/XCode/samly/samly.xcodeproj`. This directory mirrors its release source, without archives, signing material or Xcode user state. Bundle `cc.samly.app`, team `Y56U8DFD7X`, version 1.1 build 7.

The app hosts the live `https://samly.cc` service in persistent WKWebViews. Receipt scanner/inbox, VAT/date extraction, trip summaries, supplier defaults, company receipt addresses, profiles, company creation and Viewer/Accountant access are service features; they do not have a separate bundled copy. Reload fetches fresh service content.

Build 4 adds native route shortcuts for My account, Trips, Assets/AfA, Austrian declaration and Company settings. The native account menu opens My account, Companies and Company settings. Explicit navigation bypasses stale local cache; reload revalidates the origin. Receipt/document popup windows open in a separate dismissible preview with printing, preserving the main accounting workspace.

The canonical source already contains StoreKit/free-onboarding and account-deletion request integration from the previously prepared build 3. Those source files are retained, including the shared account session, subscription verification service and signup/EULA flow. The archive is signed and uploaded without changing database configuration, live subscription state or company financial data.

User performs hands-on testing. No simulator or UI testing is run for this release. Build/archive/signature verification and upload are part of the explicitly requested TestFlight release. See `docs/IOS_TESTFLIGHT_BUILD4.md` for release status and device checks.

## Scanner footer — build 6

The canonical Xcode source and this mirror now include a persistent native footer: Home, Sales, Scan, Costs and More. Scan opens `/receipt-scanner` directly in the main workspace and leaves the supporting Duo workspace intact. Re-tapping the active route preserves the current scanner/photo instead of reloading it. The native theme hides the web footer and removes its extra bottom padding to avoid duplicate bars.

The live web footer also includes Scan and stays visible inside existing iOS hosts at iPad widths. This delivers the shortcut to existing TestFlight users after an origin reload without waiting for another binary. Mobile browser navigation uses the same five shortcuts; desktop browsers keep their sidebar layout.

Build 6 uses the existing 1.1 version train and is VALID / IN_BETA_TESTING in the existing Samly beta tester group. Its release evidence is recorded in `docs/IOS_TESTFLIGHT_BUILD6.md`; the superseded 1.0 build 5 was not distributed. Device and camera checks remain with the owner. The original source-change notes are in `docs/IOS_SCANNER_FOOTER.md`.

## Compact iPad sidebar — build 7

The live workspace now has a drag-resizable sidebar at tablet/desktop widths (768 points and above). It snaps to a 68-point icon rail, or an expanded width of 200–320 points. The header toggle switches between icons and full navigation. Hover, keyboard focus or touch-and-hold shows the icon's label; a normal tap still navigates. The choice is saved locally and reused across workspace navigation. Narrow/Duo panes retain the overlay drawer.

Build 7 retains version 1.1 and the native scanner footer from build 6. It is VALID / IN_BETA_TESTING in the existing Samly beta tester group; release evidence is in `docs/IOS_TESTFLIGHT_BUILD7.md`.
