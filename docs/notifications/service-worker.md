# Service worker: push handling

One worker per origin (`/sw.js`, scope `/`), built from `packages/ui/src/notifications/sw.ts`. Offline screen, cache rules and updates: [`docs/pwa/service-worker.md`](../pwa/service-worker.md). This page covers push only.

## `push`

1. Parse the payload as JSON. A garbled payload is shown as plain text under the title "Greenscape" instead of crashing the worker; valid JSON that is not an object shows the title alone.
2. If a window of this portal is visible and focused, do nothing: the open page already shows the toast and plays the sound. The exceptions: `type: 'push.test'` (the test alert) always shows, and so does everything on Apple's push service, because Safari revokes a subscription whose pushes show nothing.
3. `showNotification(title, { body, icon: /icons/<app>-192.png, badge: /icons/badge-96.png, tag: <notification id>, timestamp, image, actions: Open / Dismiss, data: { url, category } })` (browsers without actions or images ignore them). Because `tag` is the id, a repeated push replaces the earlier one instead of stacking. `URGENT` stays on screen until dismissed.

Payload (built on the API in `push.ts`): `{ id, title, body, url, image?, tag, type, category, priority, timestamp }`. A push can show on a locked screen, so for types whose inbox text quotes what someone wrote or an amount (messages, inquiries, quote details, leave notes, correction and cancellation reasons, paid totals) the body is a generic line instead (`pushBody` in `logic.ts`). Titles that would name a person or show an email are replaced too (`pushTitle`). An announcement is pushed as written.

## `notificationclick`

Close the notification, resolve `data.url` against the worker's own origin, and fall back to `/` if it points anywhere else. "Dismiss" only closes. Otherwise a window already on that page is focused; failing that, a window this worker controls is focused and navigated; failing that, a new one is opened. The choice is made first because a click allows only one `focus()` or `openWindow()`. The page still goes through the normal sign-in and permission checks: a push link never grants access.

## Not here

* No custom sounds: a worker cannot play audio. With the app closed, the operating system plays its own notification sound.
* The worker caches no tokens, API answers or private pages.
* No `pushsubscriptionchange` handler: browsers fire it rarely and without a session. The page re-sends the subscription on the next visit instead.
