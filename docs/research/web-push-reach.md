# Web push reach for Cadence (researched 2026-12-05)

Question: which browsers and platforms can receive web push from Cadence, under what conditions, what it costs to build, and whether web push should ship in v1 or email should be the default out-of-app **Channel** next to the in-app **Notification Feed**.

## Answer

- **Reach:** Desktop Chrome, Edge, Firefox, Opera, and Safari 16+ on macOS Ventura+ can receive push in a normal tab. So can Android Chrome, Firefox, and Samsung Internet. On iOS/iPadOS 16.4+, push works only in a web app saved to the Home Screen, never in a Safari tab [1][2][3]. Android WebView and iOS WKWebView in-app browsers cannot receive push [1].
- **Conditions:** The user grants a permission prompt. Firefox (72+ desktop, 79+ Android) and Safari require a user gesture to show the prompt [1][4][7][2]. Chrome has no hard gesture rule in browser-compat-data. Instead it quietens prompts for sites with low accept rates [5][6] and can auto-revoke permission from low-engagement, high-volume sites [8]. On iOS 26, any site can be opened as a web app from the Home Screen, but the user still has to add it manually [9][10].
- **Build cost:** A service worker (optional only for Safari Declarative Web Push [11]), a manifest (needed for iOS before 26), a VAPID key pair [13], a push-subscriptions table per user and device, and a sender that encrypts payloads (RFC 8291 [14]) and prunes dead subscriptions [12]. Knock has no native web push Channel. It routes web push through FCM [15][16].
- **Recommendation:** Ship **email as the default out-of-app Channel in v1**, alongside the Notification Feed. Defer web push to a later release as an opt-in Channel. Details are under Recommendation below.

## Reach by platform

| Platform / browser | Web push? | Conditions | Source |
| --- | --- | --- | --- |
| Chrome desktop | Yes (42+) | `applicationServerKey` (VAPID) required | [1] |
| Edge desktop | Yes (17+) | `applicationServerKey` required | [1] |
| Firefox desktop | Yes (44+) | `subscribe()`/`requestPermission()` only from a user gesture since 72 | [1][4][7] |
| Opera desktop | Yes (29+) | none noted | [1] |
| Safari macOS | Yes (Safari 16+) | "Notifications are supported on macOS Ventura and later"; gesture required | [1][3] |
| Chrome Android | Yes (42+) | Notifications only via service worker | [1][4] |
| Firefox Android | Yes (48+) | User gesture required since 79 | [1][4] |
| Samsung Internet | Yes (mirrors Chrome) | Service-worker notifications only | [1][4] |
| Safari iOS/iPadOS | 16.4+ **Home Screen web app only** | `Notification` is undefined in a tab. The manifest needs a non-default `display` (pre-iOS 26 rule). Gesture required. | [1][2][4] |
| Android WebView / iOS WKWebView | No | (`webview_ios`: only via a Home Screen web app) | [1] |

MDN marks the Push API "Baseline widely available" since March 2023 [17].

## Conditions

**User gesture and prompt rules**
- Firefox 72+ desktop and Firefox Android 79+: `Notification.requestPermission()` and `PushManager.subscribe()` work only in response to a user gesture such as a click [1][4]. Without one, Firefox shows only a small icon in the address bar [7].
- Safari macOS: "requesting a push subscription requires an explicit user gesture" [3]. iOS/iPadOS: the request must be "in response to direct user interaction" [2].
- Chrome/Edge: browser-compat-data has no gesture note for these [1][4]. **Prior finding "every engine requires a gesture" is not supported.** Instead, Chrome 80+ automatically puts sites with very low accept rates into a **quieter permission UI**, enrolled separately for mobile and desktop [6][5]. Google advises against prompting "immediately after a user lands on the site" [6]. Design every engine the same way: an explicit "Turn on push" button in settings.

**Home Screen install (iOS/iPadOS)**
- From iOS/iPadOS 16.4, push works only for Home Screen web apps [2][1]. No Apple Developer Program membership is needed. Servers that allowlist outbound hosts must allow `*.push.apple.com` [2].
- iOS/iPadOS 26: "By default, every website added to the Home Screen opens as a web app". A manifest is no longer required, giving "zero requirements for 'installability'" [9]. The user still adds the site by hand (Share > Add to Home Screen > Open as Web App) [10]. There is no install prompt Cadence can trigger.

**Revocation and expiry of subscriptions**
- Chrome (announced Oct 10, 2025) auto-revokes notification permission when a site has "very low user engagement and a high volume of notifications". This applies on Android and desktop, and installed web apps are exempt. Users can re-grant it via Safety Check [8].
- Chrome Push API rate limits (rolling out from Jan 2026) apply to disruptive senders: at least 1,000 messages/minute, then HTTP 429 [18]. Cadence is unlikely to hit them.
- Safari: breaking the `userVisibleOnly` promise (a push that shows no notification) "will result in a push subscription being revoked" [3]. Declarative Web Push subscriptions survive service-worker removal, including removal by ITP [11].
- Spec: when the user revokes permission, the browser "MUST deactivate" subscriptions. It may fire `pushsubscriptionchange`. Subscriptions can have an `expirationTime` [19][17].
- RFC 8030: "A push service MAY expire a subscription at any time". Sending to an expired one returns **404** [12]. (Libraries commonly also treat 410 as gone. That is not verified against a primary source here.)

## What it takes to build

1. **HTTPS + service worker** with `push` and `notificationclick` handlers. `PushManager` is `[SecureContext]` [19][17]. Safari 18.4+ (iOS/iPadOS 18.4, macOS 15.5) can show **Declarative Web Push** payloads without a service worker. The payload is JSON with `web_push: 8030`, `notification.title`, and `navigate`, and it is backward compatible [11].
2. **Web app manifest** with `display: standalone` or similar, so iOS before 26 can install Cadence as a web app [4]. It is also useful on iOS 26 [9].
3. **VAPID key pair** (ECDSA P-256). Each send is signed with a JWT whose `exp` is at most 24h, plus an optional `sub` contact [13]. The public key is passed as `applicationServerKey`, which Chrome/Edge require [1].
4. **Subscriptions table**: user id, endpoint, `p256dh`/`auth` keys, user agent, and created/last-success timestamps. A user can have many rows, one per device and browser. The endpoint is a secret capability URL, so protect the subscribe route against CSRF [17].
5. **Sender**: encrypt payloads with RFC 8291 (aes128gcm) [14]. Set `TTL`/`Urgency` [12]. Delete rows on 404 [12]. Resubscribe on `pushsubscriptionchange` [17].
6. **Permission UX**: an in-app opt-in button per device, a "push blocked" explainer, and per-Channel preferences.

## Vendor note

Knock's push providers are APNs, FCM, Expo, Amazon SNS, and OneSignal. There is no native browser/VAPID provider [15]. Knock's own tutorial sends web push **through FCM**. It uses the Firebase web SDK token stored as FCM channel data [16]. Web push via Knock therefore adds a Firebase project and SDK on top of steps 1–6.

## Recommendation

- **v1: email is the default out-of-app Channel; the Notification Feed is the in-app surface.** Email reaches every role on every device with no install, gesture, or per-device opt-in.
- Push would miss iOS users unless they add Cadence to the Home Screen manually [2][9]. It needs per-device opt-in through gesture-gated prompts [1][3]. It is subject to quiet UI and revocation in Chrome [6][8], and with Knock it adds FCM [16]. That is too much cost for an uneven reach in v1.
- **v1.x**: add web push as an opt-in Channel that mirrors high-value Notifications (for example, an Instructor reply). Use Declarative-Web-Push-shaped payloads so Safari works without depending on the service worker [11].

## Sources

1. https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/PushManager.json
2. https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
3. https://webkit.org/blog/12945/meet-web-push/
4. https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Notification.json
5. https://developer.chrome.com/blog/new-in-chrome-84 (quiet UI history; not fetched directly, cited via search snippet)
6. https://developer.chrome.com/blog/notification-permission-data-in-crux
7. https://blog.mozilla.org/futurereleases/2019/11/04/restricting-notification-permission-prompts-in-firefox/
8. https://blog.google/chromium/automatic-notification-permission/
9. https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
10. https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios
11. https://webkit.org/blog/16535/meet-declarative-web-push/
12. https://www.rfc-editor.org/rfc/rfc8030.html
13. https://www.rfc-editor.org/rfc/rfc8292.html
14. https://www.rfc-editor.org/rfc/rfc8291.html (cited for aes128gcm payload encryption; not fetched this session)
15. https://docs.knock.app/integrations/push/overview
16. https://docs.knock.app/tutorials/sending-web-push-notifications-with-fcm
17. https://developer.mozilla.org/en-US/docs/Web/API/Push_API
18. https://developer.chrome.com/blog/web-push-rate-limits
19. https://www.w3.org/TR/push-api/ (Working Draft, 21 Nov 2026)

## Unverified / open

- Whether push works on iOS 26 for a site **without a manifest** opened as a web app. browser-compat-data still says the manifest needs a non-default `display` [4], and the Safari 26 post does not mention push [9]. Ship a manifest anyway.
- Whether a Home Screen web app added from a **third-party iOS browser** (Chrome, Edge on iOS) gets push. WebKit says those browsers can add sites to the Home Screen, but not whether push works there [2].
- Whether Chrome/Edge will ever hard-require a user gesture. Not documented as a rule. Only quiet UI is documented [6].
- The exact accept-rate threshold for Chrome's quiet UI is not published in the sources read [6].
- Whether the 410-vs-404 handling of dead endpoints differs per push service (FCM, Mozilla autopush, Apple) was not checked against each vendor.
- Whether Knock plans a native web push provider. Its docs say to contact support [15].
- The Chrome quiet-UI launch post (blog.chromium.org, Jan 2020) did not render, so the Chrome 80 date comes from [6].
