# Samly iOS

Canonical Xcode project: `/Users/iacy/Library/CloudStorage/GoogleDrive-iacy.admin@gmail.com/My Drive/05_VIBE Projects/2026/Samly/XCode/samly/samly.xcodeproj`. This directory mirrors its release source, without archives, signing material or Xcode user state. Bundle `cc.samly.app`, team `Y56U8DFD7X`, version 1.0 build 4.

The app hosts the live `https://samly.cc` service in persistent WKWebViews. Receipt scanner/inbox, VAT/date extraction, trip summaries, supplier defaults, company receipt addresses, profiles, company creation and Viewer/Accountant access are service features; they do not have a separate bundled copy. Reload fetches fresh service content.

Build 4 adds native route shortcuts for My account, Trips, Assets/AfA, Austrian declaration and Company settings. The native account menu opens My account, Companies and Company settings. Explicit navigation bypasses stale local cache; reload revalidates the origin. Receipt/document popup windows open in a separate dismissible preview with printing, preserving the main accounting workspace.

The canonical source already contains StoreKit/free-onboarding and account-deletion request integration from the previously prepared build 3. Those source files are retained, including the shared account session, subscription verification service and signup/EULA flow. The archive is signed and uploaded without changing database configuration, live subscription state or company financial data.

User performs hands-on testing. No simulator or UI testing is run for this release. Build/archive/signature verification and upload are part of the explicitly requested TestFlight release. See `docs/IOS_TESTFLIGHT_BUILD4.md` for release status and device checks.
