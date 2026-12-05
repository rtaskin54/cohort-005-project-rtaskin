# Research: which hosted notification vendor fits Cadence?

Ticket: [#28](https://github.com/rtaskin54/cohort-005-project-rtaskin/issues/28), child of map [#27 Map: Notifications in Cadence](https://github.com/rtaskin54/cohort-005-project-rtaskin/issues/27).
Researched 2026-12-05 against vendor pricing pages and docs. The superseded findings in [#11](https://github.com/rtaskin54/cohort-005-project-rtaskin/issues/11) were the starting point, and every fact below was re-checked against the cited source. Prices and limits change often, so re-check them before buying.

This is a recommendation only. The decision belongs to "Pick the notification vendor" (#31).

## Recommendation

- **Recommended: Knock.** It meets every hard constraint on its free plan: 10,000 messages/mo with no hard cap, unlimited feeds, channels and environments, and preferences included [P1]. It has a low-level JS client (`@knocklabs/client`) with a feed store and `markAs*` methods for our own UI [D2, D3], and user `getPreferences`/`setPreferences` [D16]. Recipients are identified by our own user id [D1]. Enhanced security (RS256 signed user tokens) is off by default, so the DevUI user switcher works in dev with only the public key, and it can be turned on in production [D4]. Gaps: no first-party web push, so browser push goes through Knock's FCM channel and needs a free Firebase project [D5]. Production is expensive: Starter is $250/mo for 50K messages, then $0.005/message [P1].
- **Runner-up: Novu Cloud.** It has a comparable free tier (10,000 workflow runs/mo, all channels) [P2] and a headless `@novu/js` client covering notifications, realtime events and preferences [D7]. HMAC subscriber hashes are an opt-in toggle, so dev works unsigned [D8]. Topics target groups (up to 100,000 subscribers each) [D11]. Pro starts at $30/mo, much cheaper than Knock [P2]. But the free plan caps us at **5 workflows**, which is tight for a Notification catalogue spanning four roles, keeps activity for only 24 hours [P2], and browser push again goes through FCM or another provider [D9].
- **Rejected:**
  - **SuprSend.** It has native VAPID web push (no Firebase) [D19] and optional ES256 user tokens [D18], but **preferences are "Not included" on Free**. They first appear on Business at $250/mo [P5]. Preferences are in scope, so this fails in development.
  - **MagicBell.** It has VAPID web push from `PushSubscription` tokens [D13] and a preferences API [D15], but the free Builder plan has only **1,000 deliveries/mo**, counted per channel [P4]. Every client call also needs a backend-signed HS256 User JWT [D14], so dev has no unsigned path.
  - **Courier.** It has a 10,000-send free tier [P3], but every client SDK always needs a server-minted JWT from `POST /auth/issue-token`, dev included [D12]. Its pricing page doesn't say whether Inbox or Preferences are on the free plan [P3], and it has no native web push (FCM, OneSignal, etc.) [D17].

## Comparison

| Criterion | Knock | Novu Cloud | SuprSend | MagicBell | Courier |
|---|---|---|---|---|---|
| Free tier usable in dev (hard rule) | Yes. 10,000 messages/mo, no hard cap, unlimited environments, 30-day logs [P1] | Yes, with caps. 10,000 runs/mo, **max 5 workflows**, 2 envs, 24h activity, 3 team members [P2] | 10,000 notifications/mo, but no preferences [P5] | Weak. 1,000 deliveries/mo, 1 project [P4] | 10,000 sends/mo [P3] |
| Headless feed API | `@knocklabs/client` FeedClient: `fetch`, `fetchNextPage`, `markAsSeen/Read/Archived/Interacted` and their inverses, `markAll*`, `listenForUpdates`, store [D3]. Described as "a low-level set of methods" [D2] | `@novu/js`: `list`, `count`, `read/unread/seen/archive`, bulk ops, `novu.on(...)` realtime events [D7] | Feed instances in the JS SDK; "headless" not stated [D18] | `magicbell-js` Browser/Node client [D15] | Client SDK with `signIn({ userId, jwt })` [D12] |
| Email | Bring your own (SES, Resend, Postmark, SendGrid, SMTP, ...). The built-in "Knock (testing only)" provider sends 100 emails/mo, only to Knock account members [D6, D6b] | 19 providers plus a demo integration for testing [D10] | Included on Free [P5] | SES, Mailgun, SMTP, SendGrid, ... [D15] | Yes, via providers |
| Browser web push | **FCM only.** "Knock does not have a first-party web push channel." Needs Firebase SDK, VAPID key from Firebase, and a service worker [D5] | FCM, OneSignal, Pusher Beams, Pushpad, ...; no native VAPID stated [D9] | **Native VAPID.** Dashboard key and SuprSend service worker, `registerPush()` [D19] | **VAPID** key pair; tokens from `PushSubscription` [D13] | FCM, OneSignal, ...; no native web push guide [D17] |
| Per-user preferences | Included on Free [P1]. Categories, channels, channel types, workflows [D16]. Client `user.getPreferences/setPreferences`, server `users.setPreferences` [D16] | `preferences.list`, `update`, `bulkUpdate`, schedules [D7] | **Not on Free/Essentials**, Business+ only [P5] | `GET/PUT /channels/user_preferences` by category and channel [D15] | Topics and hosted or embedded preference center; plan not stated [D20] |
| Recipient = Cadence user id | Yes. "Use your internal identifier"; immutable, max 256 chars, no `/` or `#`; inline identify on trigger [D1] | `subscriberId` passed to the client [D7] | `distinct_id` [D18] | `user_external_id` claim [D14] | "The `user_id` is yours, not Courier's" [D12] |
| Signed user tokens for prod | RS256 JWT with `sub` (plus `iat`, `exp`, optional grants). "Enhanced security mode is off by default" [D4] | HMAC-SHA256 `subscriberHash`, opt-in toggle; Inbox won't load without it once on [D8] | ES256 JWT, "only needed in production", `refreshUserToken` [D18] | HS256 User JWT signed with project secret, always [D14] | Server-minted JWT, always [D12] |
| Targeting groups | Multiple recipients per trigger [D21]; objects and subscriptions [D22]; audiences (dynamic or static segments) [D23], plan availability not stated | Topics, up to 100,000 subscribers per topic [D11] | Not verified | Broadcasts, categories and topics [D15] | Not verified |
| Production pricing | Starter $250/mo incl. 50K messages, then $0.005/msg; Enterprise custom [P1] | Pro from $30/mo (30K+ runs), Team from $250/mo (250K+), $1.20 per 1K over [P2] | Essentials $100/mo (50K, $2/1K over); Business $250/mo (50K, $5/1K over) [P5] | Startup $249/mo incl. 50K, then $0.0025/delivery [P4] | Business $0.005 per send, including the first 10K [P3] |

## Notes for Cadence

- **DevUI user switching:** With Knock, the browser calls `new Knock(publicKey)` then `authenticate({ id: currentUser.id })`. Knock "will not reject requests that do not include a signed user token" while enhanced security is off [D4]. The docs suggest keeping it off in the development environment and on in production [D4], where a React Router loader would sign the RS256 token server-side.
- **Recipient ids:** Use Cadence's `users.id` primary key, prefixed if needed. Knock ids are per environment and can't be changed once set [D1].
- **Unit of billing:** Knock bills "a single message delivered to a single user on a single channel". Feed plus email counts as 2, and messages blocked by preferences, failed or bounced are not billed [P1]. MagicBell also counts per channel [P4]. So a 3-channel Notification uses about 3 units: the 10K free tier is about 3,300 multi-channel Notifications/mo, plenty for dev.
- **Overage on Knock Free:** There is no hard cap. Knock contacts you about billing the following month [P1].
- **Email in dev:** Knock's test provider is limited to 100 emails/mo to Knock account members [D6b], so testing email to arbitrary DevUI users needs a real provider (e.g. Resend) or sandbox mode [D6].
- **If avoiding Firebase matters more than preferences on Free:** SuprSend and MagicBell are the only candidates with native VAPID web push. Each fails another constraint (preferences on Free, and 1,000 deliveries respectively).

## Changes since #11

- Knock now lists a 30-day log retention, unlimited environments, guide recipients and agent credits on Free [P1]. The core terms are unchanged.
- Novu's free plan also limits seats to 3 team members [P2].
- Courier Business bills from the first send at $0.005 [P3], same as before.
- MagicBell's free plan is called "Builder" (1 project) [P4].
- Knock's test email provider is limited to 100 emails/mo to account members [D6b]. #11 didn't mention this.

## Not verified in this pass

- Whether Knock audiences are on the free plan [D23].
- Group targeting in SuprSend and Courier.
- Whether Courier's Inbox and Preferences are on its free plan.
- Whether SuprSend's feed is described as headless.
- Server-side Node SDK details for Novu, SuprSend, MagicBell and Courier.

## Sources

Pricing pages:
- [P1] Knock pricing: https://knock.app/pricing
- [P2] Novu pricing: https://novu.co/pricing
- [P3] Courier pricing: https://www.courier.com/pricing
- [P4] MagicBell pricing: https://www.magicbell.com/pricing
- [P5] SuprSend pricing: https://www.suprsend.com/pricing

Knock docs:
- [D1] Users: https://docs.knock.app/concepts/users
- [D2] JavaScript SDK overview: https://docs.knock.app/in-app-ui/javascript/overview
- [D3] FeedClient reference: https://docs.knock.app/in-app-ui/javascript/sdk/feed-client
- [D4] In-app security and authentication: https://docs.knock.app/in-app-ui/security-and-authentication
- [D5] Web push via FCM tutorial: https://docs.knock.app/tutorials/sending-web-push-notifications-with-fcm (push providers: https://docs.knock.app/integrations/push/overview)
- [D6] Email overview: https://docs.knock.app/integrations/email/overview
- [D6b] Knock test email provider: https://docs.knock.app/integrations/email/knock-test
- [D16] Preferences: https://docs.knock.app/preferences/overview, https://docs.knock.app/in-app-ui/javascript/sdk/user-client, https://docs.knock.app/preferences/custom-preference-center
- [D21] Trigger workflow API: https://docs.knock.app/api-reference/workflows/trigger
- [D22] Recipients: https://docs.knock.app/concepts/recipients
- [D23] Audiences: https://docs.knock.app/concepts/audiences

Novu docs:
- [D7] JavaScript SDK: https://docs.novu.co/platform/sdks/javascript
- [D8] Inbox production prep (HMAC): https://docs.novu.co/platform/inbox/prepare-for-production
- [D9] Push integrations: https://docs.novu.co/platform/integrations/push
- [D10] Email integrations: https://docs.novu.co/platform/integrations/email
- [D11] Topics: https://docs.novu.co/platform/concepts/topics

Other vendors:
- [D12] Courier Inbox authentication: https://www.courier.com/docs/platform/inbox/authentication
- [D17] Courier push overview: https://www.courier.com/docs/integrations/push/overview
- [D20] Courier preferences: https://www.courier.com/docs/platform/preferences/
- [D13] MagicBell web push channel: https://www.magicbell.com/docs/channels/web_push
- [D14] MagicBell User JWT: https://www.magicbell.com/docs/api/authentication/user
- [D15] MagicBell docs index, JS client and API reference: https://www.magicbell.com/docs, https://www.magicbell.com/docs/libraries/magicbell-js, https://www.magicbell.com/docs/api/reference
- [D18] SuprSend JavaScript SDK: https://docs.suprsend.com/docs/javascript-sdk
- [D19] SuprSend web push: https://docs.suprsend.com/docs/js-webpush
