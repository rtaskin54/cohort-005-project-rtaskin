# What can web push reach without a mobile app?

Research for [#12](https://github.com/rtaskin54/cohort-005-project-rtaskin/issues/12), child of map [#10 Notifications in Cadence](https://github.com/rtaskin54/cohort-005-project-rtaskin/issues/10). Researched 2026-12-04 against primary sources (MDN, WebKit blog, Chrome/Chromium blogs, Mozilla Hacks, caniuse, vendor docs).

## TL;DR

- **Desktop:** Web push works in every major desktop browser: Chrome, Edge, Firefox, Opera, and Safari on macOS 13+. No install is needed.
- **Android:** Chrome, Firefox, Samsung Internet and Opera all support it. No install is needed.
- **iPhone/iPad:** Push works **only** after the user adds Cadence to the Home Screen and opens it from there as a web app. It does not work in a Safari tab. Most Cadence students on iOS will therefore never be reachable by push.
- **Permission:** Every engine requires (Firefox, Safari) or strongly rewards (Chrome) asking from a user gesture. Chrome also hides or auto-revokes prompts and permissions for low-engagement or spammy sites. A realistic opt-in rate is a minority of users.
- **Building it:** It needs a service worker, a manifest (strongly advised), VAPID keys, a subscription table, and server-side sending. The hosted vendors checked (Knock, Novu) do **not** offer native VAPID Web Push. They reach browsers only through FCM, OneSignal, Pushpad and similar services.
- **Recommendation:** Do **not** ship web push in v1. Make **email** the default out-of-app channel, alongside the in-app Notification Feed. Reconsider web push once we know which Notifications are time-critical and which vendor we picked.

## 1. Desktop and Android support

The Push API is Baseline "widely available" since March 2023 ([MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)). caniuse reports about 97% global usage with full or partial support ([caniuse push-api](https://caniuse.com/push-api)):

| Browser | Support |
| --- | --- |
| Chrome (desktop) | 50+ |
| Edge | 17+ (Chromium 79+) |
| Firefox | 44+ |
| Opera | 42+ |
| Safari macOS | 16.1+ (macOS Ventura+; caniuse marks 16.1–17.6 "partial", 18.0+ full) |
| Chrome / Firefox for Android | Supported (current versions) |
| Samsung Internet | 4+ |
| Safari on iOS | "Partial" from 16.4: Home Screen web apps only (see §2) |
| Opera Mini, IE | No |

Safari on macOS uses standard W3C Web Push and does not require an Apple Developer Program membership. Servers that allowlist push endpoints must allow `*.push.apple.com` ([WebKit: Meet Web Push](https://webkit.org/blog/12945/meet-web-push/)).

Delivery behavior differs by browser. Firefox applies a per-site quota to push messages that don't show a notification, and the quota resets on each visit. Chrome has no such quota ([MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)). Chrome has also announced engagement-based push rate limits ([Chrome: web push rate limits](https://developer.chrome.com/blog/web-push-rate-limits)).

## 2. iOS / iPadOS: Home Screen web apps only

- **Availability:** iOS and iPadOS 16.4 added Web Push, but **only for web apps added to the Home Screen**. A regular Safari tab cannot subscribe. The same Push API, Notifications API and Service Worker code works as on other browsers ([WebKit: Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- **Gesture:** The permission request must come from direct user interaction, such as a tap on a "subscribe" button ([same source](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- **Badges and Focus:** Home Screen web apps can also set an icon badge (`setAppBadge`), and their notifications respect Focus modes, with the manifest `id` used to sync across devices ([same source](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- **Installing is now easier (iOS/iPadOS 26):** "By default, every website added to the Home Screen opens as a web app", and "Giving users a web app experience simply no longer requires a manifest file". Users can untoggle "Open as Web App" to make a plain bookmark ([WebKit Features in Safari 26.0](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)). Before iOS 26, a manifest with `display: standalone` or `fullscreen` was required ([WebKit 16.4 post](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- **Still no push in Safari tabs:** caniuse still lists Safari on iOS up to 27.2 as only "partial" ([caniuse](https://caniuse.com/push-api)). The user still has to find Share → Add to Home Screen themselves. No API lets a site trigger that install flow on iOS.
- **EU:** Apple briefly planned to drop Home Screen web apps in the EU under the DMA. It reversed course, and they continue in iOS 17.4+ ([Apple Developer: DMA update](https://developer.apple.com/support/dma-and-apps-in-the-eu/)).
- **Declarative Web Push:** iOS/iPadOS 18.4+ (Home Screen web apps) and Safari 18.5+ on macOS support a JSON payload format. The browser shows the notification without running a service worker. When a service worker is installed, it can still modify the notification ([WebKit: Meet Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/); [WebKit Features in Safari 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/); [Safari 18.5](https://webkit.org/blog/16923/webkit-features-in-safari-18-5/)). Under classic Web Push, WebKit **revokes a subscription** if a push does not produce a visible notification. Declarative messages always produce one, so they avoid that penalty ([Meet Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/)).

**What this means for Cadence:** An iOS student only gets push if they:

1. install Cadence to the Home Screen,
2. open it from there,
3. tap a subscribe button, and
4. accept the prompt.

That is a narrow funnel for a course-selling site that people mostly visit in a browser tab.

## 3. Permission-prompt UX constraints

- **Firefox (72+):** `Notification.requestPermission()` and `PushManager.subscribe()` called without a user gesture are **rejected immediately**. Only a small icon appears in the address bar. Mozilla says unsolicited prompts were denied in over 99% of cases ([Mozilla Hacks: notification permission changes in Firefox 72](https://hacks.mozilla.org/2019/11/upcoming-notification-permission-changes-in-firefox-72/)).
- **Safari (macOS and iOS):** Subscribing requires an explicit user action, and `userVisibleOnly: true` is mandatory. Silent pushes lead to the subscription being revoked ([WebKit: Meet Web Push](https://webkit.org/blog/12945/meet-web-push/)).
- **Chrome:**
  - The quieter permission UI (Chrome 80+) replaces the prompt with a bell icon in the address bar. It applies to users who usually block prompts and to sites with low acceptance rates. Sites with abusive prompts or notifications are auto-enrolled into it (Chrome 84) ([New in Chrome 84](https://developer.chrome.com/blog/new-in-chrome-84); [Chrome Help](https://support.google.com/chrome/answer/3220216)).
  - Chrome on desktop and Android now **auto-revokes** notification permission from sites with low engagement and high notification volume. Installed web apps are exempt. Chrome reports that under 1% of notifications get any interaction ([Google blog: automatic notification permission revocation](https://blog.google/chromium/automatic-notification-permission/)).
- **Gesture and context matter:** Without a gesture or context, only 12% of desktop prompts are accepted. After a user interaction, about 30% are ([web.dev: permissions best practices](https://web.dev/articles/permissions-best-practices)).
- **Best practices:** Use the same web.dev source and [MDN requestPermission](https://developer.mozilla.org/en-US/docs/Web/API/Notification/requestPermission_static):
  - Never prompt on page load.
  - Show a custom pre-prompt explaining the value, and call the browser prompt only when the user says yes.
  - Offer **email as an alternative**.
  - Handle `denied`, which is sticky, with instructions for changing site settings. `default` (dismissed) behaves like denied.
  - Notifications require a secure context (HTTPS).

## 4. What a React Router app needs

Note: The repo is on `react-router` 8.3.0, not v7. React Router has no built-in service worker or push support, so all of this is plain web-platform work.

1. **Service worker:** A static `public/sw.js`, registered from the client (for example in `app/root.tsx`). It handles `push` (calls `registration.showNotification()`), `notificationclick` (opens the deep link), and `pushsubscriptionchange` ([MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)). Declarative Web Push can reduce what Safari needs from the worker. Other browsers still need it.
2. **Web app manifest:** `public/manifest.webmanifest` with `name`, icons, `display: "standalone"` and a stable `id`. It is needed for iOS < 26 Home Screen push and for Focus sync. It also enables the Chrome install that exempts the site from auto-revocation.
3. **VAPID keys:** A server key pair. The public key is passed as `applicationServerKey` to `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` ([MDN PushManager.subscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe)). The private key signs pushes (RFC 8292).
4. **Subscription storage:** A new table keyed by Cadence user id, storing `endpoint`, `p256dh`, `auth` and user agent. A user can have many devices. The endpoint is a secret capability URL, and the subscribe route needs CSRF protection ([MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)). Prune rows when the push service returns 404/410.
5. **Sending:** Encrypt and POST to each endpoint (RFC 8030/8291). In Node this is typically the [`web-push`](https://github.com/web-push-libs/web-push) library.
6. **UI:** A pre-prompt plus a subscribe button in notification preferences. For iOS Safari-tab users, add instructions to add Cadence to the Home Screen.

**Hosted vendors:** A vendor would mostly move items 3–5 off our plate, but the two checked don't do it natively:

- **Knock** lists APNs, FCM, Expo, OneSignal and Amazon SNS as push providers, with no native VAPID web push ([Knock push overview](https://docs.knock.app/integrations/push/overview)).
- **Novu** lists FCM, Expo, APNs, OneSignal, Pusher Beams, Pushpad and a Push Webhook, also with no native VAPID web push ([Novu push integrations](https://docs.novu.co/platform/integrations/push)).

So vendor-delivered web push means signing up for a **second** service (FCM web, OneSignal, Pushpad…) or writing a webhook that runs `web-push` ourselves. Either way, the service worker, manifest and client-side subscribe UX stay our job. That conflicts with the map's "as few services as possible" constraint.

## 5. Recommendation

**Ship email as the default out-of-app channel in v1. Defer web push.**

- **Reach:** Email reaches every user, because `users.email` is already required and unique in `app/db/schema.ts`. Web push reaches only users who opt in on a given device. On iOS it reaches almost nobody unless they install the site to the Home Screen.
- **Cost:** Web push adds a service worker, a manifest, VAPID key management, a subscriptions table, prompt UX and per-browser QA. It likely also needs a second vendor (FCM/OneSignal/Pushpad), since Knock and Novu don't send VAPID web push themselves. Email is a first-class channel in every hosted vendor.
- **Fit:** Cadence's Notifications are low-urgency, things like refund decisions, purchases and seat claims. They suit the Notification Feed plus email. Push mainly pays off for time-critical alerts.
- **Risk:** Chrome's quiet UI, auto-revocation and rate limits, plus Safari's silent-push revocation, all punish a poorly tuned rollout.

Revisit web push as a v2 Channel once the Notification catalogue shows something genuinely time-sensitive, for example a live cohort session starting. At that point, keep the Channel abstraction in the preferences model so push can be added later without a schema rethink.
