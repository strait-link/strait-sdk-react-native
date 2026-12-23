# Changelog

## 0.11.9 (23 Dec 2026)

- SDK-25: `fromRNClipboard(Clipboard)` for `@react-native-clipboard/clipboard`. Its `hasWebURL` is iOS's
  `detectPatterns(.probableWebURL)`, which sees the Paste handoff link the tap page copies as plain text, with no
  prompt (falls back to `hasURL` before iOS 14). `fromExpoClipboard` is deprecated for Paste handoff: expo-clipboard's
  `hasUrlAsync` is iOS `hasURLs`, false for a link copied as text (iOS 26.5 simulator, 10 Dec 2026), so the paste step
  never found the link.
- S7.c: when this launch's `/v1/match` reply says Paste handoff is on (iPhone), `doctor()` adds a warning:
  `paste.no_adapter` (no `clipboard` passed) or `paste.adapter_blind` (`fromExpoClipboard`). Warnings never make
  `ok` false; the choice is still never stored.

## 0.11.8 (22 Dec 2026)

- `strait.screenShown(name)` (contract B29, shared-spec ADR 0013): call it on the screen your router opened for a
  link, within 30 s of the open. The SDK sends one note per link open (`POST /v1/open {kind: "screen", screen,
  openId}` of the last direct or matched deferred open, kept in memory only), saved and retried like an open
  report. Names: 1 to 64 of letters, digits and `_ . : / -`; anything else sends nothing. Nothing while switched
  off or waiting for consent (`waitForConsent`). Engines without it answer 400, which ends the note. The note never
  goes ahead of its open: it waits while the open is being sent, and queues behind it when the open is still queued
  offline (R1, shared-spec e14092e, b9ba8a2).
- "Please update the app" (J15, engine ADR 0240; contract B30, shared-spec ADR 0014): when a link answer
  (`/v1/resolve`, `/v1/lookup`, `/v1/match`, `/v1/referrer`) carries `appUpdate.<ios|android>.minVersion` and the
  app's `appVersion` is older, the link is not handed to `onLink`. The update prompt runs instead:
  `onUpdateRequired(info)` when set (for every held-back link), else the new `<StraitUpdateSheet />` when mounted,
  else an Alert with the same words (the built-in sheet at most once per launch). The link is kept on the device for
  a day (`strait.pendingUpdateLink`, newest wins): the next `start()` after the update, within 24 hours, hands it to
  `onLink` once, reported as a direct link open. Nothing is saved while off or waiting for consent;
  `setEnabled(false)` deletes it. Off unless the workspace sets a minimum app version: the engine sends no
  `appUpdate` otherwise. New exports `StraitUpdateSheet`, `compareAppVersions`, `updateSheetWords`,
  `reactNativeUpdatePrompt`, type `UpdateRequiredInfo`; in `core`: `pendingUpdateLinkDue`, `UPDATE_LINK_TTL_MS`.
- Conformance vectors v19 (`screenNote`, `pendingUpdateLinkDue`, `SCREEN_WINDOW_MS`, `UPDATE_LINK_TTL_MS`).

## 0.11.7 (22 Dec 2026)

- Docs: iPhone install matching is live (proven on a real iPhone 13, iOS 26.1, 22 Dec 2026) and stays off by
  default until the workspace owner switches it on. The README and AGENTS.md no longer call it opt-in or say the
  real-iPhone run is pending. No code change.
- Uninstall tracking (contract B33, shared-spec ADR 0017, engine ADR 0271; off until the workspace turns it on):
  `setPushToken(token)` sends the app's push token to `POST /v1/push-token` with the install tap, at most once a day
  or when it changes, never while opted out; `setEnabled(false)` asks the engine to forget it (`forget: true`).
  `isUninstallCheck(data)` / `UNINSTALL_CHECK_KEY` mark the daily silent push so the app shows nothing.
- `handlePushOpen(url, { launched })` (contract B32, shared-spec ADR 0016, engine ADR 0270): call it from your
  notification-tap handler with the push's link. It routes like any link and reports the open with `route: 'push'`
  (`/v1/resolve` for a short link, else `/v1/open`; queued and retried like every open), joined to the link's tap.
  `LinkEvent.route` gains `'push'`. Needs an engine with migration 0270 (an older engine records it as `app_link`).
- `waitForConsent` (contract B31, shared-spec ADR 0015): `createStrait({ …, waitForConsent: true })` starts the SDK
  switched off until the app calls `setEnabled(true)` after the person agreed (DPDP / GDPR consent first). Until then no
  open reports, events, install matching or clipboard reads; links still route (short links through `/v1/lookup`,
  which records nothing) and the first-launch install check waits for the answer. The answer is kept in `storage`.
  Also on the legacy `resolveDeferredLink`. Default `false`: nothing changes for apps that don't set it.
- "Came back" notes (contract B28, shared-spec ADR 0012): the SDK keeps the tap id of the link that brought the
  install (`strait.installTap`, written once by the install's first open) and sends at most three notes per install,
  ever: on day 1, 7 and 30 after the install, the first time the app starts or comes to the front that day
  (`POST /v1/open {kind: "return", day, clickId, openId: "r<day>-<tap id>"}`, saved and retried like an open report).
  No new identifier. Nothing while switched off; `setEnabled(false)` also deletes the install tap. Never on the web.
  Feeds the dashboard's Came back D1 / D7 / D30 columns. Conformance vectors v17 (`returnNote`).
- `doctor()` fixes point where a developer can act, in the V13 dashboard's words (shared-spec ADR 0002 amendment,
  10 Dec 2026): app IDs and fingerprints → "step 2 of your developer page or Settings › Your app and website"; the
  publishable key and link domain → "step 1 of your developer page"; a secret key in the app → revoke it in "Developer ›
  Keys (sign in to Strait)". No retired screen names (Get started, Apps & stores, Secret keys). Same wording in every
  Strait SDK and the CLI; doctor vectors regenerated (byte-identical copies).
- README: the iPhone AppDelegate lines a bare React Native app needs (`RCTLinkingManager`, Swift for React Native
  0.77 and later, Objective-C `AppDelegate.mm` before), so links tapped while the app is open reach `onLink`.
  The React Native 0.89 template's `SceneDelegate.swift` already does it (checked 10 Dec 2026).
- Dev only: `vite` pinned to 8.3.7 (GHSA-p4f5-76q4-ffq7) in the test toolchain; nothing in the published package changes.

## 0.11.6 (10 Nov 2026)

- `setUserId` lower-cases an email the same way in every Strait SDK and the engine (contract B27 v16, shared-spec
  ADR 0011): letter by letter, with no language rules, `İ` → `i̇` (i + U+0307) and `Σ` → `σ` (never the word-final `ς`).
  Only an email with a capital `Σ` at the end of a word hashes differently (JavaScript gave `ς` there). ASCII emails keep their hash. Conformance vectors v16.

## 0.11.5 (10 Nov 2026)

- `setUserId` hashes more ways of writing a phone number, so none leaves the phone raw (contract B27 v15, shared-spec
  ADR 0010): `(+91) 98765 43210`, `00 91 …`, numbers copied from the contacts app (no-break spaces, invisible
  direction marks), Unicode dashes and the minus sign, `/`, `tel:` links, full-width digits and Indian / Arabic
  digits. An id with `＠` is hashed like one with `@`. **The hashed form of a phone now keeps its `+`:**
  `+91 98765 43210` and `0091 98765 43210` are sent as `sha256("+919876543210")` (E.164, as most apps store it);
  `98765 43210` stays `sha256("9876543210")`. Conformance vectors v15.

## 0.11.4 (10 Nov 2026)

- `setUserId(id)` (contract B27, shared-spec ADR 0009): call it after your sign-in and `setUserId(null)` on sign-out.
  Later `trackEvent` calls carry the id to your `app.event` webhook (`userId`, `userIdHashed`), so you can join Strait
  events to your own users and see which campaigns bring paying ones. Emails and phone numbers are hashed on the phone
  (SHA-256) and never leave it raw. Memory only, never logged, cleared and not sent while switched off. Conformance
  vectors v14 (`userId` group).

## 0.11.3 (9 Nov 2026)

- The install now keeps its campaign. On Android's first launch the SDK sends the Google Play install referrer it
  already reads (`installReferrer`, contract B26, shared-spec ADR 0008) with the call that records the install
  (`createStrait` and the legacy `resolveDeferredLink`), so Strait can show which campaign brought it (`utm_source`,
  `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`) even when the ad never went through a Strait link. Strait
  keeps only those five tags; `gclid` and everything else is dropped on arrival and the raw string is never stored.
  Not sent on `checkDeferred()`, on iPhone, when longer than 4096 characters, or while switched off
  (`setEnabled(false)` sends nothing at all, as before).

## 0.11.2 (9 Nov 2026)

- The SDK now names itself when it reports an app open or install: `sdkVersion` is `react-native/0.11.2`, not a bare
  `0.11.2` (contract B25, shared-spec ADR 0007). The same number can belong to the Swift or Android SDK, so Strait
  couldn't tell which SDK an app runs; now the dashboard can say exactly when your app is on an older React Native
  SDK. `SDK_VERSION` is still the plain number. Nothing else changes.

## 0.11.1 (9 Nov 2026)

- iPhone install matching across IPv4 / IPv6 (contract B24, engine ADR 0101): when Safari tapped the link over IPv4
  and the app's first launch asks over IPv6, the engine's answer names its IPv4-only URL and the SDK asks once more
  there, with the same request (same openId, same fields, nothing new collected). A match there is `probable`
  (never `exact`). Nothing is sent while Strait is switched off, and the read-only `checkDeferred()` never asks twice.

## 0.11.0 (7 Nov 2026)

- `doctor()` (contract B23, shared-spec ADR 0002 amendment of 7 Nov): on a Strait link domain before Dashboard → Apps & stores is filled in (it answers 404 `{"error":"not configured"}`, the usual first-time state) the finding is now `app.none` with "Fill in Dashboard → Apps & stores (package name and SHA-256 fingerprint / Team ID and bundle ID), wait a minute, then check again", not `host.file_missing` ("use your Strait link domain as endpoint", which you already were). Every `app.none` fix now names those fields. 51 shared doctor vectors (was 43).
- README: starts with the 5-minute path, `npx @straitlink/cli init` (writes the integration file and prints the steps left), before the manual quick start.
- README: the iPhone badge says "iPhone links: live · install matching: opt-in", the same words as the website and platform status (was "iPhone: live").

- README: the Quick start install step renders as a code block again (the fence sat on the "1. Install."
  line and broke the npm page), and it installs the packages the setup in "Use" imports (AsyncStorage,
  Play Install Referrer, and `expo-application` or `react-native-device-info`); following the old README
  failed the first build with "Unable to resolve module".
- New: every call that records an app open or install (`/v1/open`, `/v1/resolve`, `/v1/referrer`,
  `/v1/match`, `/v1/handoff/claim`) now sends this SDK's version (`sdkVersion`) and, when you pass the new
  `appVersion` option to `createStrait` (or the legacy `resolveDeferredLink`), your app's version, so support
  can see which build a person had when links "stopped working". React Native has no built-in way to read the
  app version, so pass it yourself: Expo `Application.nativeApplicationVersion`, bare React Native
  react-native-device-info `getVersion()`. Trimmed and cut to 64 printable ASCII characters, else not sent.
  Opens saved offline keep the versions they were made with. `/v1/lookup` (opted out) and `/v1/event` send
  neither; an engine that doesn't know the fields ignores them.
- Fix (privacy, F7): switching the SDK off during the first-launch check no longer reads the iPhone clipboard
  (paste handoff, which shows iOS's paste prompt). The switch is checked before the prompt-free "is there a link?"
  check and again before the read; nothing is claimed.
- Security (example app only, no SDK change): `examples/expo` no longer locks build-tool packages with known
  advisories: node-forge 1.4.0 -> 1.4.3 (12 advisories), glob 13 -> 14.0.3 (with path-scurry 2 -> 3) and
  minimatch 10 -> 11.0.4 (adds `@isaacs/nonrecursive-glob-match`, same author) by `overrides`, uuid 7 -> 11.1.1
  for `xcode` only (it uses only `uuid.v4()`). Expo 57.0.32's config tools moved to glob 14; `@expo/fingerprint`
  still declares glob 13 / minimatch 10, so the overrides go past its ranges (its `isIgnoredPath`, `expo config`
  and `expo prebuild --clean` checked). The published package's dependencies are unchanged. zod 3.25.76 and
  deepmerge 4.3.1 stay until the example moves to Expo 57.0.32 (drops both; released 5 Nov, taken after a
  7-day wait), which also lets the uuid and glob overrides go.
- Fix (privacy): the legacy `resolveDeferredLink` ignored the opt-out switch and still called `/v1/match`
  (one install row per call). It now takes `storage` (pass the one you give `createStrait`); while
  `setEnabled(false)` is set there it sends nothing and returns no match. **Action required** if you call
  it and use the opt-out: pass `storage`, or it can't see the switch and still runs.
- Fix: switching the SDK off while a short link's `/v1/resolve` is still out no longer answers
  `reason: 'network'`; the link routes through `/v1/lookup` as an opted-out tap does, and nothing is queued.
  A reply that lands after the switch went off keeps no tap.
- New: `setEnabled(false)`, an opt-out switch for consent flows (DPDP, GDPR). While off the SDK sends
  no open reports or events and does no deferred or clipboard matching; reports saved on the device and
  the remembered tap are deleted. Kept across launches (`strait.enabled` in `storage`); `setEnabled(true)`
  resumes and runs a first-launch check that was skipped while off. `isEnabled()` reads it. Default on.
  Links that carry their own destination still reach `onLink`. A Strait short link still routes: while
  off the SDK asks the engine's `/v1/lookup` (key + host + path, no query), which records no tap, open or tap
  id, and queues no report; if that lookup fails (offline, or an engine without it) the link comes back
  `reason: 'disabled'`. ADR 0002; engine ADR 0083.
- New: a matched deferred `LinkEvent` has `match: { method, confidence }`, how the engine matched
  (`install_referrer`, `clipboard`, `fingerprint`, `test`) and how sure it is (`exact`, `high`, `probable`);
  absent when not matched or the engine doesn't send it (engine ADR 0081). New exported type `MatchInfo`.

- Fix: reinstalls from a link are no longer lost. Android Auto Backup and restored iPhones put back
  the "deferred check done" flag, so a reinstall skipped its deferred link and was never counted.
  New optional `installTime` (e.g. Expo `Application.getInstallationTimeAsync()`): the SDK stores
  the install time as `strait.installTime` and runs the check again when it changed; an app update,
  or an app updated from an older SDK, is never a new install (contract B6a, shared-spec ADR 0003).
- New: `trackEvent(name, { eventId })`, your order id; the engine stores each eventId once. Left out,
  the SDK makes one, so a retry never counts twice. Events that can't be sent (offline, 429, 5xx) are
  kept in the open-report queue and sent later; `pendingOpenReports()` counts them (contract B13a,
  ADR 0004). New exported type `TrackEventExtra`.
- Fix: when the server is busy (429 or 5xx) the saved queue no longer sends its whole backlog on
  every foreground. A flush stops at the first 429/5xx and the queue waits 15–30 s, doubling each
  time in a row up to 1 hour, and at least the server's `Retry-After` (contract B14 backoff, C1,
  shared-spec ADR 0005). New opens and events are still sent once when they happen.
- Conformance vectors v11 (`firstLaunchState`, `retryDelay`).

## 0.10.2 (26 Oct 2026)

- Fix (react-native-web / Expo web): web opens are counted only for landings from a Strait tap. Until
  now every page load with a URL was reported as a direct link open (`/v1/open`, `matched: true`), so
  web "opens" were page views. Now a page URL that carries a valid `strait_click` (the tap id the
  engine adds when it sends a tap to the web; needs an engine with web tap ids) sends one `/v1/open`
  with `platform: 'web'`, the tap's `clickId` and `openId` `web-<tap id>`, so a reload or a shared
  landing URL is de-duplicated by the engine; the tap attributes later events. Any other page URL
  still reaches the link callback (`matched: true`, for routing) but sends no `/v1/open` and no
  `/v1/resolve`. Apps (`isWeb()` false or left out) are unchanged. Same rule in `@straitlink/web`
  and `strait_sdk` (Flutter web).

## 0.10.1

- Fix (react-native-web / Expo web): a website has no install, so `start()` no longer counts a first
  launch there. 0.10.0 and earlier reported the first page load of every new browser as the install's
  first open (`/v1/open` with `firstLaunch: true`, which the engine records as an install), and ran the
  deferred check (`/v1/match`) when the page URL was empty. Links in the page URL still open, are
  reported and attribute events. Same rule as `strait_sdk` 0.9.6 (Flutter web). New optional
  `StraitRuntime.isWeb()`; the built-in runtime sets it from `Platform.OS === 'web'`.
- `examples/expo` builds for the web too (`react-native-web` 0.21.2, `react-dom` 19.2.3), in CI.

## 0.10.0

- New: an Expo config plugin. `"plugins": [["@straitlink/react-native", { "domains": ["acme.strait.link"], "scheme": "acme" }]]`
  and `npx expo prebuild` writes the iOS Associated Domains entitlement, an Android App Links intent
  filter with `android:autoVerify="true"` (https, BROWSABLE + DEFAULT) and the URL scheme on both
  platforms. It fills Expo's own `ios.associatedDomains`, `android.intentFilters` and `scheme`, keeps
  what app.json already has, adds nothing twice and refuses bad values (paths, `http`, wildcards,
  `http`/`https` as a scheme) with a clear message. No new dependency (ADR 0001).
- New Architecture: checked on React Native 0.86 (bridgeless, Fabric) on Android and iOS with the
  example app, including `react-native-play-install-referrer` 2.0.1. Nothing needed changing; CI now
  builds the example natively on both platforms (`native.yml`).
- No change to the JS API.

## 0.9.3

- New: `strait.doctor({ androidPackage?, iosBundleId?, certSha256? })`, a setup check for debug builds
  (contract B23, shared-spec ADR 0002). One GET of your link domain's `/.well-known/assetlinks.json`
  (Android) or `/.well-known/apple-app-site-association` (iOS), then checks the key (secret key in the
  app?), the endpoint, whether the file lists your app and (Android, when you pass it) this build's
  signing certificate. Never throws; logs each finding with `[Strait doctor]` in `__DEV__` only; returns
  `{ ok, findings }`. The same finding ids and wording as every Strait SDK. Also exported: the pure
  `doctorFindings(...)` and the `DoctorFinding` / `DoctorReport` types. React Native can't read the
  package or bundle ID without a native module, so they are options (left out: `app.unknown`).
  No other behaviour change.

## 0.9.2

- `/v1/resolve`, `/v1/open` (queued retries too) and `/v1/store-sheet` now send `deviceClass`
  (`"phone"` | `"tablet"`, contract B14, engine ADR 0039): iOS by `Platform.isPad`, Android by the
  screen's shorter side (>= 600 dp = tablet). Left out when unknown; older engines ignore it.
  New: `deviceClassForSize(shortestSide)`, optional `StraitRuntime.deviceClass()`.
  Conformance vectors v9.
- Docs: iPhone links are live, iPhone install matching is opt-in (off until you choose it) and the
  store sheet is new, in the README and the `openStoreSheet` doc comment (no "beta" for iPhone).
  No behaviour change.

## 0.9.1

- Fix: a link that opens the app while the first-launch deferred check is still running is no
  longer followed by that check's *match* either (0.9.0 held back only its "no link" event). The
  app stayed on the screen the person just tapped instead of jumping to a stale pre-install
  destination. The engine still counts the install and records and attributes the match as before,
  the check is still marked done, and the match is not replayed to late `onLink` subscribers.
  `checkDeferred()` still returns (and delivers) its answer (contract B6).
- iPhone paste handoff: once a link has opened the app in this launch, the first-launch check no
  longer reads the clipboard, so iOS shows no "Allow Paste" prompt for an answer that won't be
  delivered. Checked again right after the prompt-free URL detect; a clipboard already read is
  claimed as before (contract B6/B19).
- Known gap (no API change): if the check had already sent its `onLinkStart` when the link arrived,
  no `onLink` event with that start's `id` follows. The documented pattern (loading on at any
  `onLinkStart`, off at any `onLink`) stays correct because the link's own start and event come
  after it; an app that tracks loading per `id` should also clear pending deferred ids when a
  `direct` event arrives.

## 0.9.0

- Smaller public API (SDK-23, decision record: shared-spec `docs/adr/0001-sdk-public-api-surface.md`).
  No longer exported, because they were never in the docs: the contract helpers from `src/core.ts`
  (`AppStateTracker`, `classifyUrl`, `normalizeLinkHosts`, `browserScreenWidth`, `portraitScreenWidth`,
  `parseStraitClick`, `parseHandoffUrl`, `takeClickId`, `newOpenId`, `pruneOpenQueue`,
  `shouldRetryReport`, `eventClickId`, `rememberTap`, `replyClickId`, `replyReferralCode`, the queue
  and window constants, `ClassifiedUrl`), `parseStraitLink`, `pasteHandoffOn` and
  `createReactNativeRuntime`. `splitUrl` stays (the docs use it). Nothing to change if you use
  `createStrait`, `resolveDeferredLink`, `fromPlayInstallReferrer`, `fromExpoClipboard` or `openStoreSheet`.
- One phone runtime instead of three (P2-4): `createStrait` and the legacy `resolveDeferredLink` both
  use `nativeRuntime`. `resolveDeferredLink` used its own adapter, which took the language from iOS
  `SettingsManager.AppleLocale` (`en_IN`); it now sends BCP-47 from `Intl` (`en-IN`), like every
  other Strait SDK, so its device match uses the same language as the engine expects. Its Android
  referrer still comes from your `StraitInstallReferrer` native module. Under Metro (`index.native`)
  both get the runtime through a static import, with no dynamic `import()`.
- Fix: a link that opens the app while the first-launch deferred check is still running is no
  longer followed by that check's "no link" event (`matched:false`, `no_match` or `network`).
  Seen on Android (13 Oct quick-start run): the app started without a link and went to the
  background, where React Native pauses timers, so `/v1/match` waited; the tapped link was
  delivered (`true /product/42`) and the check's `false` came 4 ms later, so an app that routes
  home on `!matched` left the right screen. The check still runs and counts the install, and is
  marked done (or retried next launch) as before; only its no-link event is not delivered, and
  it sends no `onLinkStart` once a link is here (a loading state would never end).
  A deferred match is still delivered; `checkDeferred()` is unchanged (contract B6).
- Fix: `fromPlayInstallReferrer(PlayInstallReferrer)` typechecks against
  react-native-play-install-referrer 2.x, which types `installReferrer` as `string | null`
  (1.x keeps working). The quick-start `links.ts` showed a TypeScript error; the build still ran.

## 0.8.3

- `checkDeferred()` (the debug / settings re-check) now sends `"record": false` on `/v1/match` and `/v1/referrer`, so the
  engine answers the match without adding an install, an open or an `install.matched` webhook
  (contract B6: it never adds an install). The once-per-install check is unchanged. Takes effect
  once the engine with `record` support is live; an older engine ignores the field.
- Every request to the engine now gives up after 10 s (like the Android SDK's timeouts) and takes
  the existing `network` path: the deferred check is retried next launch and open reports stay
  queued. Before, a reply that never came hung `start()` and the open-report queue.
- README: install from npm (`@straitlink/react-native` is published); "Use" leads with
  `createStrait`, and the older `resolveDeferredLink` is a legacy note.

## 0.8.2

- README: the common Strait SDK header (logo, the promise "Straight to the screen. On the record.",
  badges, links to docs, platform status and the changelog), a platform features table in the
  availability words (Live / Beta / Planned / Not yet) with the iPhone beta truth (the method is
  the customer's choice, device matching off by default), and a "Docs and support" section
  (Talk to the Strait team). The same structure in all seven SDK READMEs (design system v5).
- iPhone deferred-link method is the workspace's choice, read at runtime (founder decision
  10 Oct 2026, B19). The first-launch check reads the clipboard only when the `/v1/match`
  reply arrived, found no match and carries `ios.pasteHandoff: true` (Dashboard → Settings
  → iPhone installs). An older engine without the field = off; no answer / 429 / 5xx = the
  clipboard is untouched (`reason: 'network'`, retried next launch). The choice is never
  stored, so a dashboard change applies without an app release. `clipboardBoost` is
  deprecated and ignored. New export `pasteHandoffOn(reply)`. Tests cover all four
  combinations (off/off, device only, paste only, both).
- Clipboard boost order (B19): the first-launch iPhone check now runs device matching
  (`/v1/match`) first and reads the clipboard / claims the handoff only when it returns no
  match or fails. A device match no longer shows iOS's "Allow Paste" prompt. Same `openId`
  across both attempts; one event. `claimHandoff` is unchanged.
- Store sheet (beta): `strait.openStoreSheet(url, options)` calls `POST /v1/store-sheet`, then on
  Android tries Google Play inline install, `market://` and the Play web page (referrer carries
  `strait_link` + `strait_click`); on iPhone saves the device match (`/v1/match-save`), optionally
  copies the handoff link, and shows the App Store. Uses an optional `StraitStoreSheet` native
  module, else `Linking.openURL`. `ClipboardAccess.writeText` (optional) and `fromExpoClipboard`
  maps `setStringAsync`. New exports in `src/store-sheet.ts`.
- Docs and tests only, no code change. Demo names: the placeholder company is now "Hilltop Shoes" on reserved
  hosts (`hilltop.links.test`, `go.hilltop.example`, `hilltop.strait.link`); conformance vectors synced from
  shared-spec (same cases, renamed hosts). README: GitHub install first, a Support section. AGENTS.md: a
  "Stop and ask the human" list and a phone-free verify loop (`/v1/tools/app-links`, `/v1/simulate`).
- Old Firebase Dynamic Links (shared-spec/SDK-CONTRACT.md B22, conformance vectors v8). Add your
  `<x>.page.link` host to `linkHosts` (and keep `applinks:<x>.page.link` / the page.link intent filter in
  your app build): a page.link **short** link is looked up through `/v1/resolve` like any short link (the
  engine matches the old host + code of links you imported), and a page.link **long** link
  (`https://<x>.page.link/?link=<url>&…`) opens its `link=` destination straight away, on the device, with no
  lookup. Only `*.page.link` hosts at the root path, only an http(s) `link`. Not yet tested on a real iPhone.

## 0.8.1

- **Package renamed** to `@straitlink/react-native` (npm scope `@straitlink`; it was `@strait/sdk-react-native`, never
  published to npm). Update imports: `from '@straitlink/react-native'`. The GitHub repo name is unchanged.
  The code is otherwise identical to 0.8.0. Tag v0.8.0 (cut before the rename) still carries the old
  name `@strait/sdk-react-native` in its package.json, so install v0.8.1 or later for the new import path.

## 0.8.0

- Referral codes (preview; shared-spec/proposals/referral-code.md, B21): a matched
  deferred `LinkEvent` (Play referrer, iPhone match, clipboard claim, `claimHandoff`)
  carries `referralCode` when the engine's reply has a valid one. `resolveDeferredLink`'s
  `MatchResult` type documents the same field. New core export `replyReferralCode`.
- Optional iPhone clipboard boost (shared-spec/SDK-CONTRACT.md B19). New config
  `clipboardBoost` (default **false**) and `clipboard` (an adapter; `fromExpoClipboard`
  wraps expo-clipboard). With it on, the first iPhone launch checks without a prompt
  whether the clipboard probably holds a URL, reads it only then (iOS shows its paste
  prompt), and claims a Strait handoff token via `POST /v1/handoff/claim` for an exact
  match (`LinkEvent.route: 'clipboard'`); otherwise it falls back to normal matching
  with the same open id. The clipboard is never touched when the option is off, on
  Android, after the first launch, or by the debug `checkDeferred()`.
- New `strait.claimHandoff(text)` for apps that use Apple's Paste button.
- New core export: `parseHandoffUrl(text, linkHosts)` (conformance vectors v7).

## 0.7.3

- Privacy hardening (shared-spec/SDK-CONTRACT.md B18): the URL sent with open reports
  (`/v1/open`, `/v1/resolve`) and saved in the offline queue (`strait.pendingOpens`)
  no longer carries the query string or fragment. Only the first `utm_source` pair is
  kept, because the engine uses it for channel attribution; the engine already stored
  host + path only, so analytics are unchanged. Reports queued by an older version are
  stripped the next time the queue is read. Your app's `LinkEvent` (`rawUrl`, `url`,
  `params`) is unchanged.
- An expired remembered tap id (`strait.lastTap`, older than 7 days) is now deleted at
  `start()` and by `trackEvent`, instead of only being ignored.
- New core exports: `reportUrl`, `staleTap` (conformance vectors v6).

## 0.7.2

- Installable straight from GitHub: `npm install github:bazingga08/strait-sdk-react-native#v0.7.2`.
  The build now runs as a `prepare` script (was `prepack`), so npm compiles `dist/`
  when it installs from a git URL. No code changes.

## 0.7.1

- Report the portrait screen width so a first launch in landscape still matches the tap
  (shared-spec/SDK-CONTRACT.md B17): `screenWidth` is now the shorter side of
  `Dimensions.get('screen')`, like Safari's `screen.width` at the tap.
- New core export: `portraitScreenWidth(width, height)` (conformance vectors v5).

## 0.7.0

- Every attributed open now supplies the tap id (shared-spec/SDK-CONTRACT.md B16):
  when `/v1/resolve` (verified short link), `/v1/match` (fingerprint) or
  `/v1/referrer` (Play install) returns `clickId`, it is remembered as
  `strait.lastTap` and sent with conversion events. A reply without one (older
  engine) keeps the 0.6.0 behaviour (short link / fingerprint forget the tap; the
  referrer keeps its parsed tap id).
- New core export: `replyClickId` (conformance vectors v4).

## 0.6.0

- Conversion events carry the tap id (shared-spec/SDK-CONTRACT.md B15): the tap id
  of the last attributed link open (browser hand-off `strait_click`, or the Play
  referrer on a deferred install) is remembered under `strait.lastTap` and sent as
  `clickId` with `trackEvent` for 7 days. A newer short-link or fingerprint open
  forgets it. `trackEvent(name, { clickId })` overrides it.
- New core exports: `eventClickId`, `rememberTap`, `ATTRIBUTION_WINDOW_MS`
  (conformance vectors v3).

## 0.5.0

Renamed to Strait (breaking; clean break, no aliases).

- Package is now `@strait/sdk-react-native`; repo `bazingga08/strait-sdk-react-native`,
  homepage https://usestrait.com.
- API (new names): `createStrait`, `Strait`, `StraitRuntime`, `CreateStraitConfig`,
  `StraitConfig`, `parseStraitLink`, `parseStraitClick`.
- Wire params: only `strait_click` (tap id) and `strait_link` (Play referrer) are read.
- Storage keys: `strait.deferredChecked`, `strait.pendingOpens` (old values are ignored,
  so the deferred check runs once more after upgrading).
- Android native module is now `StraitInstallReferrer`.

## 0.4.0

- Every link open is reported exactly once (shared-spec/SDK-CONTRACT.md B14):
  `LinkEvent.id` is the open id; failed reports are kept under
  `strait.pendingOpens` and retried (≤7 days, ≤100). New
  `pendingOpenReports()` and `flushOpenReports()`.
- A `strait_click` tap id is removed from the destination and returned as
  `clickId`.
- The deferred check is marked done only once the engine answered; unreadable
  storage counts as "already checked" and flag write failures never throw.

### Packaging

- Publish-ready: complete package metadata (repository, homepage, bugs, keywords),
  `exports` map with types, `sideEffects: false`, MIT `LICENSE`. Only `dist/`,
  README, LICENSE and this changelog ship (no tests, fixtures or source maps).
- The package name, npm scope and URLs come from `brand.json` (applied by
  `scripts/brand.mjs`), so the brand switch is one command.
- Tag `vX.Y.Z` → GitHub Actions runs the tests and publishes to npm with
  provenance (see PUBLISHING.md). Nothing publishes until `NPM_TOKEN` is set and
  the brand is marked final.

## 0.3.0

- Pure core shared with every SDK (the SDK contract), `onLinkStart` loading
  signal, `normalizeLinkHosts`; app-link listeners isolated per client.

## 0.2.0

- `createStrait` + `onLink`: one event for every way a link opens the app.
- Breaking: `appId` → `publishableKey`.

## 0.1.0

- Deferred match: Android Play Install Referrer + iOS fingerprint.
