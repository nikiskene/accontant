# Samly 1.1 (7) — compact iPad navigation

Bundle: cc.samly.app. App Store Connect app: 6847578566. Internal group: Samly beta tester.

## Included

- Drag the sidebar's right edge to resize it. Drag below the compact threshold to snap to a 68-point icon rail, or use the collapse/expand button. Expanded width is 200–320 points.
- Labels appear on pointer hover and keyboard focus. Touch-and-hold shows a label without navigating; an ordinary tap opens the route. Tooltips live outside the scrolling sidebar so they are not clipped.
- Width is remembered locally. Tablet/desktop layouts use a pinned sidebar from 768 CSS points; narrower phone/Duo panes keep the full overlay drawer. Scrollable accounting content can shrink without pushing navigation off-screen.
- The persistent native scanner footer and existing Duo controls remain available. No database changes or new permissions are required.

The navigation is served by the live Samly service, so earlier installed hosts also receive it after a reload. Build 7 packages the current native host under the existing 1.1 version train.

## Release status

Canonical Xcode project and repository mirror are set to 1.1 (7). Release archive succeeded with Xcode 27.3. App Store distribution export succeeded; the IPA was verified as cc.samly.app / 1.1 (7), with team Y56U8DFD7X, and passed codesign verification. Upload succeeded. Apple processing is **VALID** and the internal build state is **IN_BETA_TESTING**. Build `b3b9e353-4575-4e78-b831-1eb2b06c03b1` is linked to the existing **Samly beta tester** group, with English test notes saved. The build-upload resource completed with no reported errors or warnings.

Archive: `/Users/iacy/Library/Developer/Xcode/Archives/2027-01-02/Samly-1.1-7-CompactSidebar.xcarchive`.

IPA: `/Users/iacy/Library/CloudStorage/GoogleDrive-iacy.admin@gmail.com/My Drive/05_VIBE Projects/2026/Samly/XCode/samly/AppStore/1.1-build-7/samly.ipa`.

Logs: `/tmp/samly-build7-archive.log`, `/tmp/samly-build7-export.log`, `/tmp/samly-build7-upload.log`.

The sidebar source was deployed to production from commit baba61a794a0d04db559ecf52fdccff4cbaae1ab before TestFlight distribution.

No simulator, browser, camera or device/functional tests are performed; the user will test on iPad. No App Store review submission or public release is included.

The service footer tracks the content area when the sidebar is pinned, so older native hosts and tablet browsers do not place footer buttons underneath the sidebar.

## Owner checks

Check iPad portrait and landscape, dragging to icons and back, the toggle, hover/hold labels, scrolling the icon rail, and width after reopening. Confirm a long hold does not navigate but a normal tap does. Check keyboard arrows on the edge separator, narrow/Duo panes, and the scanner footer.
