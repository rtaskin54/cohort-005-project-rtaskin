# Research: choosing a notification vendor for Cadence

Ticket: [#11 Choose a notification vendor](https://github.com/rtaskin54/cohort-005-project-rtaskin/issues/11) (child of map #10).
Researched 2026-12-04 against vendor pricing pages and docs. Prices and limits change often, so re-check them before you buy.

## Recommendation

- **Pick: Knock.** It is the only candidate that meets every criterion on its free tier. The free tier includes 10,000 messages/mo, unlimited feeds, and preferences. Knock has a real headless client (`@knocklabs/client` FeedClient) and a Node SDK (`@knocklabs/node`). It identifies recipients by our own user id, and signed user tokens are off by default, which suits the DevUI user switcher in dev. Its one gap is browser web push. Knock has no first-party web push channel, so web push goes through its FCM channel, which means a Firebase project (a second sign-up, but free).
- **Runner-up: Novu Cloud.** It has a comparable free tier (10K workflow runs, all channels) and a headless `@novu/js` client with read/seen/archive and preferences. Its Pro plan is much cheaper ($30/mo against Knock Starter's $250/mo). Downsides: the free plan caps us at **5 workflows**, keeps the activity feed for only 24 hours, and also needs FCM or another provider for browser push.
- **Why not the others:**
  - **SuprSend** has native web push (VAPID, no Firebase), but **preferences are not on Free or Essentials**. They first appear on Business ($250/mo), which fails criterion 6 in development.
  - **MagicBell** also has native VAPID web push, but its free tier is only **1,000 deliveries/mo**, counted per channel.
  - **Courier** has a 10K-send free tier, but every Inbox client needs a server-minted JWT even in dev, its pricing page doesn't confirm that Inbox or Preferences are on the free plan, and browser push again goes through FCM.

## Comparison

| Criterion | Knock | Novu Cloud | Courier | MagicBell | SuprSend |
|---|---|---|---|---|---|
| (1) Free tier usable in dev | Yes: 10,000 messages/mo, unlimited feeds and channels, no hard cap [P1] | Yes: 10K workflow runs/mo, but max 5 workflows, 2 envs, 24h activity retention [P2] | Yes: 10,000 sends/mo [P3] | Weak: 1,000 deliveries/mo [P4] | Yes: 10,000 notifications/mo, no card [P5] |
| (2) Headless client for our own feed UI | Yes: `@knocklabs/client` FeedClient (`fetch`, `markAsSeen/Read/Archived`, `markAll*`, `listenForUpdates`, store) [D2, D3] | Yes: `@novu/js` (`list`, `count`, `read/seen/archive/delete`, bulk ops, websocket events, preferences) [D7] | Partly verified: `@trycourier/courier-js` `CourierClient` can be built directly [D10] | "Browser/Node Client" (`magicbell-js`) listed; details not verified [D12] | Yes: `@suprsend/web-sdk` / `@suprsend/react-core` headless [D14] |
| (3a) In-app feed | Yes [P1] | Yes [P2] | Yes (Inbox) [D10] | Yes (core product) [D12] | Yes; Free shows SuprSend branding [P5] |
| (3b) Browser web push | Via FCM channel only, "no first-party web push channel"; needs Firebase SDK + service worker + VAPID key [D5] | Via FCM / OneSignal / Pusher Beams / Pushpad; not native [D8] | Via FCM; no browser-specific guide found [D11] | **Native** VAPID web push; tokens from `PushSubscription` [D13] | **Native** VAPID web push with SuprSend service worker [D14] |
| (3c) Email | Bring your own (Resend, Postmark, SES, SMTP, ...); "Knock (testing only)" provider for dev [D6] | 19 providers + demo email integration for testing [D9] | Yes (providers) | SES, Mailgun, SMTP, SendGrid, ... [D12] | Bring your own (SendGrid, Mailjet, ...) [P5] |
| (4) Our own user id | Yes; docs recommend your internal id; inline identify at trigger [D1] | `subscriberId` = our id [D7] | `user_id` "is yours, not Courier's" [D10] | `user_external_id` [D13b] | `distinct_id` [D14] |
| (4) Feed auth / signing | Public key + user id; **enhanced security off by default**, enable in prod: RS256 JWT with `sub` signed by our backend [D4] | `applicationIdentifier` + `subscriberId`; HMAC-SHA256 `subscriberHash` is an opt-in dashboard toggle [D7b] | Server must mint a JWT via `POST /auth/issue-token` with `user_id:` scope, **always** [D10] | HS256 User JWT signed with project secret [D13b] | ES256 JWT with `entity_id` = distinct_id; `refreshUserToken` callback [D14] |
| (5) Node server SDK | `@knocklabs/node`, `workflows.trigger(key, { recipients: [...] })` [D2b] | Yes (server SDK; not re-verified here) | Yes (not re-verified here) | "Browser/Node Client" [D12] | Yes (not re-verified here) |
| (6) Preferences | Yes, on Free [P1]: per channel type, channel, workflow, and category; API + `client.users.setPreferences` in Node [D15] | Yes: `preferences.list/update/bulkUpdate` in `@novu/js` [D7] | Not stated for Free on the pricing page [P3] | Not stated on the docs landing page [D12] | **Not on Free/Essentials**; Business+ only [P5] |
| (7) Production pricing | Starter $250/mo incl. 50K messages, then $0.005/msg; Enterprise custom [P1] | Pro from $30/mo (30K+ runs), Team from $250/mo (250K+), overage $1.20/1K [P2] | Business $0.005 per send, including the first 10K [P3] | Startup $249/mo incl. 50K deliveries, then $0.0025 [P4] | Essentials $100/mo (50K, $2/1K over); Business $250/mo (50K, $5/1K over) [P5] |

## Notes for Cadence

- **DevUI user switching:** With Knock we pass the current DevUI user's id to `authenticate({ id })` (or the feed client) using only the public key. No token is needed until enhanced security is turned on [D4]. Knock environments let us leave enhanced security off in Development and turn it on in Production [D4]. When real auth exists, a React Router loader can sign the RS256 user token server-side.
- **Recipient ids:** Use the Cadence `users.id` primary key as the Knock user id. Knock ids are immutable, max 256 chars, and can't contain `/` or `#` [D1].
- **Roles (Student / Instructor / Platform Admin / Team Admin):** Knock categories or per-workflow preferences can map role-specific notification types to opt-outs [D15]. Roles don't need to be modeled at the vendor; our server decides who the recipients are when it triggers.
- **Web push cost:** Choosing Knock means a free Firebase project for FCM web push [D5]. If the user wants to avoid Firebase entirely, SuprSend or MagicBell are the only candidates with native VAPID push, at the costs noted above.
- **Volume:** Knock counts *messages* (per channel delivery) [P1], and MagicBell counts deliveries across channels [P4]. A notification fanned out to feed + email + push uses about 3 units, so the 10K free tier is roughly 3.3K multi-channel notifications/mo. That is plenty for dev.

## Sources

Pricing pages:
- [P1] Knock pricing: https://knock.app/pricing
- [P2] Novu pricing: https://novu.co/pricing
- [P3] Courier pricing: https://www.courier.com/pricing
- [P4] MagicBell pricing: https://www.magicbell.com/pricing
- [P5] SuprSend pricing: https://www.suprsend.com/pricing

Docs:
- [D1] Knock users: https://docs.knock.app/concepts/users
- [D2] Knock JS client overview: https://docs.knock.app/in-app-ui/javascript/overview
- [D2b] Knock Node SDK (migration guide, `@knocklabs/node`): https://docs.knock.app/developer-tools/migration-guides/node
- [D3] Knock FeedClient reference: https://docs.knock.app/in-app-ui/javascript/sdk/feed-client
- [D4] Knock in-app security and authentication: https://docs.knock.app/in-app-ui/security-and-authentication
- [D5] Knock web push via FCM tutorial: https://docs.knock.app/tutorials/sending-web-push-notifications-with-fcm (also https://docs.knock.app/integrations/push/overview)
- [D6] Knock email overview: https://docs.knock.app/integrations/email/overview
- [D15] Knock preferences overview: https://docs.knock.app/preferences/overview
- [D7] Novu JavaScript SDK: https://docs.novu.co/platform/sdks/javascript
- [D7b] Novu Inbox production prep (HMAC): https://docs.novu.co/platform/inbox/prepare-for-production
- [D8] Novu push integrations: https://docs.novu.co/platform/integrations/push
- [D9] Novu email integrations: https://docs.novu.co/platform/integrations/email
- [D10] Courier Inbox authentication: https://www.courier.com/docs/platform/inbox/authentication
- [D11] Courier push overview: https://www.courier.com/docs/external-integrations/push/intro-to-push
- [D12] MagicBell docs index: https://www.magicbell.com/docs
- [D13] MagicBell web push channel: https://www.magicbell.com/docs/channels/web_push
- [D13b] MagicBell User JWT: https://www.magicbell.com/docs/api/authentication/user
- [D14] SuprSend JS SDK / web push / JWT auth: https://docs.suprsend.com/docs/javascript-sdk, https://docs.suprsend.com/docs/add-a-channel

Not verified in this pass, so treat as unconfirmed: the Novu, Courier, and SuprSend Node SDK details; Courier free-tier Inbox and Preferences coverage; MagicBell preferences.
