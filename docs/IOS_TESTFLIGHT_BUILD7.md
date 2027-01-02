# Samly 1.1 (7) — compact iPad navigation

Bundle: cc.samly.app. App Store Connect app: 6847578566. Internal group: Samly beta tester.

## Included

- Drag the sidebar's right edge to resize it. Drag below the compact threshold to snap to a 68-point icon rail, or use the collapse/expand button. Expanded width is 200–320 points.
- Labels appear on pointer hover and keyboard focus. Touch-and-hold shows a label without navigating; an ordinary tap opens the route. Tooltips live outside the scrolling sidebar so they are not clipped.
- Width is remembered locally. Tablet/desktop layouts use a pinned sidebar from 768 CSS points; narrower phone/Duo panes keep the full overlay drawer. Scrollable accounting content can shrink without pushing navigation off-screen.
- The persistent native scanner footer and existing Duo controls remain available. No database changes or new permissions are required.

The navigation is served by the live Samly service, so earlier installed hosts also receive it after a reload. Build 7 packages the current native host under the existing 1.1 version train.

## Release status

Canonical Xcode project and repository mirror are set to 1.1 (7). Archive, signed export, upload and Apple processing evidence will be recorded here as they complete.

No simulator, browser, camera or device/functional tests are performed; the user will test on iPad. No App Store review submission or public release is included.

## Owner checks

Check iPad portrait and landscape, dragging to icons and back, the toggle, hover/hold labels, scrolling the icon rail, and width after reopening. Confirm a long hold does not navigate but a normal tap does. Check keyboard arrows on the edge separator, narrow/Duo panes, and the scanner footer.
