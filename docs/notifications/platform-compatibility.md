# Platform compatibility

Feature detection only (`'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window`). When it is missing the settings say so, and the inbox, live updates and sounds keep working.

| Platform | Push with the app closed | Notes |
|---|---|---|
| Chrome, Edge (Windows, macOS, Linux) | Yes, while the browser runs in the background | If the browser is fully quit, notifications arrive when it next starts, within the TTL (24 h important, 6 h normal, 1 h low). |
| Firefox desktop | Yes, while Firefox runs | Same TTL rules. |
| Safari on macOS | Yes | Uses Apple's push service; no extra setup with VAPID. |
| Chrome, Edge, Samsung Internet on Android | Yes, installed or not | Installing the portal gives it its own icon and notification settings. |
| iPhone / iPad, iOS/iPadOS 16.4+ | **Only when the site or portal is added to the Home Screen** and opened from there (the customer site has its own manifest, `apps/web/app/manifest.ts`) | Safari tabs cannot subscribe. "Turn on alerts" must be tapped inside the installed app. |
| iOS below 16.4, in-app browsers (Facebook, Instagram), some private windows | No | Shown as "This browser cannot show alerts when the site is closed". |

## Sound

* App open: the portal's own chimes (Web Audio), once the person has interacted with the page (autoplay rule), following mute, volume and "important only".
* App closed: the operating system's notification sound. A service worker cannot play audio, and none is attempted.

## Verified

Automated (Chromium, Playwright): a push delivered to each portal's service worker is displayed with that portal's icon, with no window open. See [testing.md](testing.md).

Verified on Windows through the vendors' real push services (`tests/e2e/push-delivery.spec.ts`, employee portal on localhost, headless): Edge (WNS) and Chrome (FCM), with the portal's tab open and with it closed while the browser kept running.

**Not verified:** a notification seen and tapped on screen, the browser fully quit, Android, iPhone/iPad Home Screen app, Safari, Firefox, and a deployed HTTPS origin. Run the device checklist in [testing.md](testing.md) once per platform.
