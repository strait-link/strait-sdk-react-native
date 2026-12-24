<!-- Header: the same in every Strait SDK README (design system v5). -->
<p align="center">
  <a href="https://straitlink.in">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/strait-lockup-dark.svg">
      <img src=".github/assets/strait-lockup.svg" alt="Strait" width="160" height="53">
    </picture>
  </a>
</p>

<h1 align="center">Strait SDK for React Native</h1>

<p align="center"><strong>Straight to the screen. On the record.</strong><br>
A tap opens the exact screen, and every link open and install is recorded in your Strait dashboard.</p>

<p align="center">
  <a href="https://github.com/strait-link/strait-sdk-react-native/tags"><img alt="Latest version" src="https://img.shields.io/github/v/tag/strait-link/strait-sdk-react-native?sort=semver&label=version&style=flat-square&labelColor=0F0D0A&color=423B33"></a>
  <a href="https://straitlink.in/platform-status/"><img alt="SDK: Beta" src="https://img.shields.io/badge/SDK-beta-423B33?style=flat-square&labelColor=0F0D0A"></a>
  <a href="https://straitlink.in/iphone-status/"><img alt="iPhone links: live · install matching: live, off by default" src="https://img.shields.io/badge/iPhone%20links-live%20%C2%B7%20install%20matching%3A%20live%2C%20off%20by%20default-423B33?style=flat-square&labelColor=0F0D0A"></a>
  <a href="https://github.com/strait-link/strait-sdk-react-native/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/strait-link/strait-sdk-react-native/ci.yml?branch=main&label=CI&style=flat-square&labelColor=0F0D0A"></a>
  <a href="LICENSE"><img alt="Licence: MIT" src="https://img.shields.io/badge/licence-MIT-423B33?style=flat-square&labelColor=0F0D0A"></a>
</p>

<p align="center">
  <a href="https://straitlink.in/docs/sdks/react-native/">Docs</a> ·
  <a href="https://straitlink.in/platform-status/">Platform status</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="#docs-and-support">Talk to the Strait team</a>
</p>

`@straitlink/react-native`

Deferred deep linking for React Native: the user taps your link, installs the
app, and lands on the right screen. On iPhone your workspace chooses the
deferred-link method in the dashboard (device matching, paste handoff, both, or
neither; device matching is off by default for new workspaces); the SDK reads
that choice from Strait at runtime (contract B19).

Part of [Strait](https://straitlink.in). The match signature stays in lockstep with the server and
the other app SDKs via shared golden vectors (run in CI here).

## Set it up with one command

The 5-minute path. In your app's folder (Expo or bare React Native; Node 18.17 or newer, nothing to install first), with the publishable key from **your developer page → Keys**:

```sh
npx @straitlink/cli init --key st_pub_live_… --host <your-handle>.strait.link --dry-run   # show what it will write
npx @straitlink/cli init --key st_pub_live_… --host <your-handle>.strait.link             # write it
```

It finds your app from its files, writes `links.ts` or `links.js` (plus `app/+native-intent.tsx` with Expo Router, or `src/links.ts` and `src/app/+native-intent.tsx` when your routes live in `src/app`) with your key, link address and an `onLink` handler, and prints what's left for you: the install command, the Android intent filters (or the Expo `app.json` block), the iPhone Associated Domains entry and what to fill in under **step 2 of your developer page**. It never edits your existing files. Then check that your link domain lists your app:

```sh
npx @straitlink/cli doctor --host <your-handle>.strait.link --android <your.package> --ios <your.bundle.id>
```

Rather do it by hand? Follow the quick start below.

## Quick start (60 seconds)

**1. Install** the SDK and the three packages the setup in [Use](#use) imports. Expo:

```sh
npx expo install @straitlink/react-native @react-native-async-storage/async-storage react-native-play-install-referrer expo-application
```

Bare React Native (then swap `expo-application` for `react-native-device-info`, see [Use](#use)):

```sh
npm install @straitlink/react-native @react-native-async-storage/async-storage@^2 react-native-play-install-referrer react-native-device-info
```

**2. Check your key and a link.** In **Dashboard → Links**, make a link with the path `summer` and the destination `https://shop.example.com/product/42`. Then ask Strait about it the way this SDK will:

```sh
curl -s https://<your-handle>.strait.link/v1/resolve -H 'Content-Type: application/json' \
  -d '{"publishableKey":"st_pub_live_…","url":"https://<your-handle>.strait.link/summer","platform":"android"}'
```

**You should see:** `{"matched":true,"longUrl":"https://shop.example.com/product/42",…}`. The key comes from **your developer page → Keys** and is safe in apps. `"reason":"not_found"` means the key is from another workspace or the path is wrong. The check counts as one tap in **Dashboard → Analytics**.

**3. Wire it.** Paste the `createStrait` block from [Use](#use) into your app's entry file, with your key and link address, and log every link: `strait.onLink((e) => console.log('Strait link:', e.matched, e.path, e.params));`. Rebuild, because the SDK adds native code.

**You should see:** on the first start, `Strait link: false undefined undefined`: the SDK checked once for a link and found none. To make a tap open the app, follow the [quickstart](https://straitlink.in/docs/quick-start/).

## Platform features

| Feature | Status | Notes |
|---|---|---|
| Android: direct links and deferred links | ● Live | Exact match through the Play Install Referrer native module. |
| iPhone links (Universal Links) | ● Live | The links themselves (Apple's Universal Links plus our association file) were proven on a real iPhone with the Swift reference app on 21 Oct 2026. This SDK's iOS glue is covered by unit tests and hasn't run on a real iPhone. |
| iPhone: install matching (deferred links) | ● Live, off by default | The match itself was proven on a real iPhone (iPhone 13, iOS 26.1) with the Swift reference app on 22 Dec 2026, and on iPhone simulators; this SDK's iOS glue is covered by unit tests. Off until the workspace owner switches it on in your developer page → Health: device matching, paste handoff, both or neither, read from Strait at runtime. iPhone matches are labelled Estimated. Where it stands: [iPhone status](https://straitlink.in/iphone-status/). |
| Store sheet: the store inside your app | New | Keeps the deep link through the install. On iPhone it needs your app's App Store ID. |
| Expo config plugin | New | Writes Associated Domains, the App Links filter (`autoVerify`) and the scheme from `app.json`. |
| New Architecture (bridgeless, Fabric) | ● Live | Built and run on Android and iOS in the example app. |
| Web (react-native-web, Expo web) | New | Web opens are counted only for landings from a Strait tap (the URL carries `strait_click`); needs an engine with web tap ids. Such a landing sends one open joined to the tap (`openId` `web-<tap id>`, so a reload counts once) and attributes later events. Any other page URL still reaches your link callback for routing but is not reported (a page view, not an open). A website has no install, so no deferred check runs and no visit counts as an install. The example app is built for the web in CI. |
| Published on npm | ● Live | `npm install @straitlink/react-native` |

● Live · ◐ Beta · ○ Planned · – Not yet · New: released, still young. The same words as the [platform status](https://straitlink.in/platform-status/) page.

## Install

<!-- brand:install -->
```sh
npm install @straitlink/react-native
```
<!-- /brand:install -->

The setup in [Use](#use) also needs these (it imports them; without them the app fails with
"Unable to resolve module"):

```sh
# Expo
npx expo install @react-native-async-storage/async-storage react-native-play-install-referrer expo-application
# Bare React Native
npm install @react-native-async-storage/async-storage@^2 react-native-play-install-referrer react-native-device-info   # 3.x does not build on React Native 0.89 yet
```

AsyncStorage keeps the once-per-install flag and unsent reports; the Play Install Referrer gives Android
its exact deferred match; `expo-application` / `react-native-device-info` give the install time and app version.

### Expo: the config plugin

Add the plugin with your link domain (on your developer page) and, if you use one, your custom scheme:

```json
{
  "expo": {
    "plugins": [["@straitlink/react-native", { "domains": ["<your-handle>.strait.link"], "scheme": "yourapp" }]]
  }
}
```

`npx expo prebuild` (or `npx expo run:android` / `run:ios`, or an EAS build) then writes the iOS Associated
Domains entitlement (`applinks:<your-handle>.strait.link`), an Android App Links intent filter with
`android:autoVerify="true"` and the URL scheme on both platforms. It fills Expo's own `ios.associatedDomains`,
`android.intentFilters` and `scheme` fields, keeps what you already have there and adds nothing twice.
Several domains (a custom domain too) go in the same list. Expo Go can't open your links: use a development build.

**You should see:** after `npx expo prebuild`, `android/app/src/main/AndroidManifest.xml` has
`<intent-filter android:autoVerify="true">` with `android:host="<your-handle>.strait.link"`, and
`ios/<App>/<App>.entitlements` lists `applinks:<your-handle>.strait.link`.

### Bare React Native on iPhone: pass links to React Native (AppDelegate)

Expo writes this for you, and so does the React Native 0.89 template: its `ios/<App>/SceneDelegate.swift`
already calls `RCTLinkingManager.scene(…)`, so there is nothing to add (`strait init` checks and says so). An app
with a `SceneDelegate.swift` that lacks those two calls needs them there, not in the AppDelegate (a scene app never
calls the AppDelegate's open-URL methods). Otherwise, in a bare app, iOS hands a tapped link to your AppDelegate, and
React Native only sees it if the AppDelegate passes it on to `RCTLinkingManager`. Without these lines a link tapped while the app
is open, or any https link (Universal Link), never reaches `onLink`. Add the Associated Domains entry
(`applinks:<your-handle>.strait.link`) and your scheme under Info → URL Types in Xcode too.

React Native 0.77 and later (`ios/<App>/AppDelegate.swift`), inside `class AppDelegate`:

```swift
// at the top: import React
func application(_ app: UIApplication, open url: URL,
                 options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
  return RCTLinkingManager.application(app, open: url, options: options)
}

func application(_ application: UIApplication, continue userActivity: NSUserActivity,
                 restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
  return RCTLinkingManager.application(application, continue: userActivity, restorationHandler: restorationHandler)
}
```

Before 0.77 (`ios/<App>/AppDelegate.mm`): add `#import <React/RCTLinkingManager.h>` at the top, then inside
`@implementation AppDelegate`:

```objc
- (BOOL)application:(UIApplication *)application
            openURL:(NSURL *)url
            options:(NSDictionary<UIApplicationOpenURLOptionsKey, id> *)options
{
  return [RCTLinkingManager application:application openURL:url options:options];
}

- (BOOL)application:(UIApplication *)application
    continueUserActivity:(nonnull NSUserActivity *)userActivity
      restorationHandler:(nonnull void (^)(NSArray<id<UIUserActivityRestoring>> * _Nullable))restorationHandler
{
  return [RCTLinkingManager application:application
                   continueUserActivity:userActivity
                     restorationHandler:restorationHandler];
}
```

`npx @straitlink/cli init` prints the right version for your React Native.

### New Architecture

Works on React Native's New Architecture (TurboModules, Fabric, bridgeless) and on the old one. React Native
0.82 and later only have the New Architecture; the example app (React Native 0.86, Expo 57) is built for
Android and iOS on every change and opens Strait links on the Android emulator and the iOS Simulator.

## Use

Create one client when the app starts. `start()` runs the deferred check once per install
(the first launch after an install) and then handles every link that opens the app, in every
app state, with open reporting included:

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PlayInstallReferrer } from 'react-native-play-install-referrer';
import * as Application from 'expo-application';
import { createStrait, fromPlayInstallReferrer } from '@straitlink/react-native';

const strait = createStrait({
  publishableKey: 'st_pub_live_…',                         // your developer page → Keys (safe in apps; never the secret key)
  endpoint: 'https://<your-handle>.strait.link',           // your workspace's link domain
  storage: AsyncStorage,                                   // required for reliable analytics
  installReferrer: fromPlayInstallReferrer(PlayInstallReferrer),
  // Reinstalls from a link (see "Reinstalls and backups"). Expo: expo-application;
  // bare React Native: react-native-device-info's getFirstInstallTime().
  installTime: async () => (await Application.getInstallationTimeAsync()).getTime(),
  // Which build opened a link, for support. Bare React Native: react-native-device-info's getVersion().
  appVersion: Application.nativeApplicationVersion ?? undefined,
});
strait.onLinkStart(() => showLoading());
strait.onLink((e) => e.matched && e.path && navigate(e.path, e.params));
strait.start();
```

Bare React Native (no Expo): import `react-native-device-info` instead of `expo-application` and use
`installTime: () => DeviceInfo.getFirstInstallTime()` and `appVersion: DeviceInfo.getVersion()`
(`import DeviceInfo from 'react-native-device-info';`).

### Reinstalls and backups (`installTime`, contract B6a)

Android backs up app storage (Auto Backup, on by default) and puts it back when the app is installed
again; restored iPhones bring it back too. Without `installTime` the restored "deferred check done"
flag makes a reinstall from a link skip its deferred link and go uncounted. With it, the SDK stores
the install time next to the flag and runs the check again when the install time changed. An app
update keeps its install time, so it never counts as a new install, and an app updated from an older
SDK adopts the time without a new check. Optional extra on Android: exclude AsyncStorage from backup
in your `dataExtractionRules` / `fullBackupContent`.

For a settings or debug screen, `strait.checkDeferred()` asks again without touching the
once-per-install flag, and the engine adds no install for it.

> **Legacy:** `resolveDeferredLink({ publishableKey, endpoint })` is the older one-call API.
> It has no once-per-install guard and no open reporting, so every call counts as a first
> launch (an install row and an `install.matched` webhook). Use `createStrait` in new code.

### Old Firebase page.link links (contract B22)

Moving off Firebase Dynamic Links? Google shuts Firebase Dynamic Links down on 11 January 2027
([Google's FAQ](https://firebase.google.com/support/dynamic-links-faq)), so export your links with Google Takeout
before then. People who already have your app may keep opening it from old `<x>.page.link` links for as long as
Google serves page.link's app-link files (nobody but Google controls page.link, and it promises nothing after
that date):

1. Keep `applinks:<x>.page.link` (iOS) and the page.link intent filter (Android) in your next app build.
2. Add the host: `createStrait({ …, linkHosts: ['<x>.page.link'] })`.
3. Import your old links in the dashboard (Import → Firebase); each keeps its old host and code.

A page.link short link (`https://<x>.page.link/aBcD`) is then looked up like any Strait short link; a long link
(`https://<x>.page.link/?link=https://…`) opens its `link=` destination on the device, with no network call.
People without your app still land on whatever Google serves. Tested in unit tests only, not yet on a real
iPhone.

### What Strait records automatically (no extra code)

Every time a link opens the app, the SDK reports it once (contract B14):

| How the app opened | Reported via | Joined to |
|---|---|---|
| Verified link tapped in WhatsApp, Gmail, Messages… | `/v1/resolve` (the lookup is the report) | the link; also counted as a tap |
| Browser handed off to the app (`yourapp://…`) | `/v1/open` | the exact tap (`strait_click`, removed from the event's `url`, `path` and `params`; `rawUrl` is the URL as the OS gave it) |
| First open after a Play install | `/v1/referrer` | the exact tap that sent the user to the store |
| First open after an App Store install | `/v1/match` | the matched tap |
| Your own https links | `/v1/open` | the URL's host + path (and `utm_source`, for the channel) |

Reports that can't be sent (offline, server busy) are saved in `storage` and
retried on the next start and whenever the app returns to the foreground, for
up to 7 days (max 100). When the server is busy (429 or 5xx) the SDK waits before
sending the saved ones again: 15–30 s, doubling each time in a row up to 1 hour, and at
least as long as the server's `Retry-After`. Reports and the saved queue never contain the query string
or fragment of the opened URL, only host + path and `utm_source` (contract B18). The engine de-duplicates by open id, so nothing is
counted twice. Navigation never waits for a report. The first launch of an
install is marked as such, so dashboards can tell **new users** (installed and
opened) from **existing users** (already had the app). The deferred check is
only marked done once the server answered, so an offline first launch is
retried on the next launch.

Each of these reports also carries your app's version (`appVersion`, when you pass it) and this SDK's
(`sdkVersion`), so support can see which build opened a link; `/v1/lookup` and `/v1/event` carry neither.

Open reports and the store sheet also say whether the app runs on a phone or a
tablet (`deviceClass`, contract B14): on iOS from `Platform.isPad`, on Android
from the screen's shorter side (600 dp or more = tablet). iPad Safari sends a Mac
user agent, so this is the only way Strait can count iPad opens. A custom
`runtime` can supply `deviceClass()` itself (`deviceClassForSize` is exported).

### Confirm the screen a link opened

Strait can see that your app received a link, but not which screen your router then showed. Tell it, on the
screen you opened for the link, within 30 seconds of the open:

```ts
strait.onLink((e) => {
  if (e.path?.startsWith('/p/')) navigation.navigate('ProductScreen', { slug: e.path.slice(3) });
});

// in ProductScreen
useEffect(() => { void strait.screenShown('ProductScreen'); }, []);
```

The SDK attaches the name to the last link open it reported (a direct link or a matched install) and sends it
once (contract B29): a second call for the same open, a call more than 30 s later, or a call with no link open
sends nothing. A name is 1 to 64 characters of letters, digits and `_ . : / -` (no spaces, nothing else, not
trimmed); any other name sends nothing. Offline or busy, it is saved and retried like an open report, and it
waits behind its open when that open is still queued offline, and also waits while its open is still being
sent, so it never reaches the engine first. Nothing
while Strait is switched off or waiting for consent. Never throws. The dashboard then shows the open reached
that screen, not only the app.

### When the app is too old for a link

Some links open pages your older app versions don't have. On the Dashboard **Apps** page, your developer sets the
lowest app version that can open your links, for iPhone and Android apart. When a link opens an app older than
that, the SDK does not hand the link to `onLink` (the old app would land on the wrong page). It asks the person to
update instead (the SDK's sheet at most once per app launch). Pass `appVersion` to `createStrait`: without it the app is never
"too old".

Mount the SDK's sheet once at your app's root. It slides up over your app with "Update the app to see this", one
line why, a button to the App Store or Google Play, and "Not now":

```tsx
import { StraitUpdateSheet } from '@straitlink/react-native';

export default function App() {
  return (
    <>
      <Navigation />
      <StraitUpdateSheet appName="Hilltop Shoes" color="#0a7d4f" icon={require('./assets/icon.png')} />
    </>
  );
}
```

All three props are optional. Without the sheet mounted the SDK shows an Alert with the same words and buttons.
To draw your own, set the hook; the SDK then draws nothing and calls the hook for every link the app is too old for:

```ts
const strait = createStrait({
  publishableKey: 'st_pub_live_…',
  endpoint: 'https://<your-handle>.strait.link',
  appVersion: Application.nativeApplicationVersion ?? undefined,
  onUpdateRequired: ({ appVersion, minVersion, storeUrl, url }) => {
    // appVersion < minVersion; storeUrl opens your app's store page (when the Apps page knows it); url is where the link goes
  },
});
```

Versions are compared by their leading numbers, part by part (3.9 is older than 3.10, 4 equals 4.0.0). A version
that doesn't start with a number is never "too old". The store button needs your App Store ID (iPhone) or package
name (Android) on the Apps page; without it the SDK logs one line and shows nothing.

**Strait keeps the link for a day.** The SDK saves the link it held back on the device (the newest one wins). When
the person updates and opens the app within 24 hours, `start()` hands that link to `onLink` once, like any link
open, so the app opens right on the page they tapped. A link older than 24 hours is dropped; if the app is still too
old, the link waits. Nothing is saved while Strait is switched off or waiting for consent, and `setEnabled(false)`
deletes it (contract B30).

### Conversion events (revenue on the exact tap)

```ts
await strait.trackEvent('purchase', { value: 49.99, currency: 'USD', eventId: order.id });
```

`eventId` is your id for the conversion (your order id; 1-64 of `A-Z a-z 0-9 _ . : -`): Strait
stores each one once, so a retry or a second report of the same order never counts twice. Left out,
the SDK makes one. An event that can't be sent (offline, server busy) is kept with the saved open
reports and sent later, for up to 7 days; `trackEvent` then resolves `false` (contract B13a).
Refunds are not supported yet. Revenue you must trust (billing, payouts) belongs on your server with the secret key: the app's publishable key is public, so anyone who can guess an order id could send it first.

The event carries the tap id of the last attributed link open for 7 days, so
the dashboard can place the revenue on that tap's channel and A/B variant
(contracts B15/B16). Every attributed open supplies one: a browser hand-off,
a Play install, or (B16) the engine's reply to a verified short link or a
deferred match. A newer open replaces the older tap. Pass `clickId` to set it
yourself.

### Your user on events (`setUserId`)

```ts
strait.setUserId(user.id);   // after your sign-in, and when the app starts with a user already signed in
strait.setUserId(null);      // on sign-out
```

Later `trackEvent` calls carry this id to your `app.event` webhook (`userId`, `userIdHashed`), so you can
join Strait's tap, link and campaign to your own users and see which campaigns bring paying ones
(contract B27). It is kept in memory only (an event saved offline keeps its id on the phone until it is sent, up to 7 days), never logged, ignored while `setEnabled(false)` (which also
clears it), and not sent with app opens or installs.

Emails and phone numbers never leave the phone: an id with `@` is sent as the SHA-256 hex of its
lower-cased form (letter by letter: `İ` → `i̇`, `Σ` → `σ`; ADR 0011), a phone number (8-15 digits with any spaces, dashes, dots, brackets
or slashes, an optional `+`, `00` or `tel:`; Indian, Arabic and full-width digits too) as the SHA-256 hex of `+` and
its digits when written with `+` or `00`, else of its digits, with `userIdHashed: true` (shared-spec ADR 0010). To
join, hash your own value the same way (`sha256("priya@example.com")`, `sha256("+919876543210")` for a number
stored in E.164). A plain numeric id of 8-15 digits is hashed
too; prefix it (`u_12345678`) to keep it readable. Ids longer than 128 characters or holding control
characters are not sent (and clear the previous one). Anyone with your publishable key can send any
`userId`, so treat it as a claim, like revenue sent from the app.

### Opens from push notifications (`handlePushOpen`, contract B32)

Put a Strait link in your push (for example `https://<your-handle>.strait.link/cart?utm_source=push`) and, when the
person taps the notification, hand that link to Strait instead of opening it yourself:

```ts
// @react-native-firebase/messaging shown; any push library works the same way.
messaging().onNotificationOpenedApp((m) => m.data?.link && strait.handlePushOpen(String(m.data.link)));
messaging().getInitialNotification().then((m) => m?.data?.link && strait.handlePushOpen(String(m.data.link), { launched: true }));
```

It routes like any link (your `onLink` callback gets it, with `route: 'push'`), and Strait records the app open as
a push open joined to the link's tap, so push campaigns show up in your dashboard next to every other link, and
later `trackEvent` revenue joins that tap. `launched: true` says the tap launched the app (it was closed). Call it
for the notification's link only, not `Linking.openURL` as well, or the open counts twice. Nothing is sent while
switched off (the link still routes).

### Referral codes (preview, contract B21)

When a deferred link's tap carried a referral code (the link's `referralCode`, or
`?strait_ref=` on the tap), the deferred `LinkEvent` has it as `referralCode`:

```ts
strait.onLink((e) => {
  if (e.kind === 'deferred' && e.referralCode) saveInviter(e.referralCode);
});
```

It is absent when there is no code, no match, or the engine doesn't send one.
Referrals are a preview and are not switched on yet; grant rewards from your server
(the `referral.converted` webhook), not in the app.

## User consent / opt-out

If your app asks for consent first (for example under India's DPDP Act or a GDPR consent flow in the EU), create the client with `waitForConsent: true` and call `await strait.setEnabled(true)` when the person agrees (contract B31):

```ts
const strait = createStrait({ publishableKey, endpoint, storage: AsyncStorage, waitForConsent: true });
await strait.start();                                   // nothing about the device is sent yet
onConsentAnswer((agreed) => strait.setEnabled(agreed)); // your consent screen; kept across launches
```

Until the answer, the SDK behaves exactly as switched off (below), and the first-launch install check waits: `setEnabled(true)` runs it then, so a person who agrees on the first screen still gets the deferred link. The answer is stored, so later launches start with it, and `setEnabled(false)` records a refusal or a withdrawal. Without `waitForConsent` the SDK starts on, and you can call `await strait.setEnabled(false)` yourself; while off Strait sends no open reports or events, does no install matching, and deletes reports waiting on the device (and the install tap behind the day 1 / 7 / 30 "came back" notes, which then never resume). The choice is kept across launches; `setEnabled(true)` turns it back on (default: on) and `isEnabled()` reads it.
Links that carry their own destination still open your screens. A Strait short link is looked up through the engine's `/v1/lookup`, which records nothing (no tap, no open, no tap id), so it still opens the right screen; only if that lookup fails (offline) does it come back `matched: false, reason: 'disabled'`. The legacy `resolveDeferredLink` honours the same switch when you pass it the same `storage`: while off it sends nothing (no install) and returns no match. Whether you need consent, and for what, is a question for your own legal advice.

## Uninstall tracking (off by default)

Strait can tell you which installs were removed, per link and campaign, through the `app.uninstalled` webhook. It is off until a workspace owner or admin turns it on with your own push keys (`PUT /v1/uninstall-tracking`: the Firebase service account for Android, the APNs `.p8` key for iPhone). Then pass the app's push token every launch and whenever it changes:

```ts
import messaging from '@react-native-firebase/messaging';
import { isUninstallCheck } from '@straitlink/react-native';

await strait.setPushToken(await messaging().getToken());            // Android: FCM token. iPhone: the APNs token in hex
messaging().onTokenRefresh((token) => strait.setPushToken(token));
messaging().onMessage(async (m) => { if (isUninstallCheck(m.data)) return; /* your own messages */ });
```

The SDK sends the token at most once a day (or when it changes) with the install's tap, never while opted out; `setEnabled(false)` asks Strait to forget it. Strait then sends one silent push a day (data key `strait_uninstall_check`, nothing shown); when Google or Apple answer that the app is gone, the webhook goes out. Expect a delay of one to several days: a phone that stays offline is only found when it comes back.

## Check your setup (doctor)

Most "the link opens the browser, not the app" reports are setup: the app isn't listed for your link
domain, or a secret key is in the app. `doctor()` checks the key, the endpoint and your link domain's
`assetlinks.json` (Android) / `apple-app-site-association` (iOS) in one request (contract B23). Call it
in debug builds; it never throws. React Native can't read your package or bundle ID without a native
module, so pass them (left out, doctor lists what your domain has instead):

```ts
if (__DEV__) {
  links.doctor({ androidPackage: 'com.example.app', iosBundleId: 'com.example.app' });
}
```

**You should see** (Metro log, Android):

```
[Strait doctor] ok key.ok: Publishable key is set
[Strait doctor] ok app.listed: hilltop.strait.link lists com.example.app
```

An `error` line ends with what to do, e.g. `error app.missing: hilltop.strait.link doesn't list
com.example.app. Fix: Add com.example.app in step 2 of your developer page or Settings › Your app and website (listed now: …)`. It returns
`{ ok, findings: [{ id, severity, title, fix }] }`; `ok` is false when any finding is an `error`. On
Android, pass `certSha256: ['AB:CD:…']` (from `./gradlew signingReport`) to also check this build's
signing certificate. The free web checker and the docs cover what the app can't see (intent filters,
Associated Domains).

## How it matches

| Platform | Method | Precision |
|----------|--------|-----------|
| Android  | Play Install Referrer (`strait_link`) | deterministic (`install_referrer`) |
| Android (no referrer) / iOS with Device matching on | server-side device fingerprint | probabilistic (`exact_ext` → `exact_core`; on iOS also `scored` when the workspace uses scored matching) |
| iOS with Paste handoff on | one-time handoff link copied by the tap page | exact (`clipboard`) |

Every matched deferred `LinkEvent` also has `match`, e.g. `{ method: 'fingerprint', confidence: 'probable' }`
(`exact` for `install_referrer` and `clipboard`): why this install was attributed. Absent when not matched.

The SDK collects only coarse device fields (screen width, pixel ratio, the
device's language tag such as `en-US`, timezone); the server uses only the first
two letters of the language. The **server** adds the IP it observes and
computes the signature — the client never sends an IP, and the signature is
never a cross-app identity.

On Android's first launch the SDK also sends the Play install referrer string as read (`installReferrer`, contract B26) with the call that records the install, so the install keeps its campaign. Strait keeps only `utm_source`, `utm_medium`, `utm_campaign`, `utm_term` and `utm_content`; `gclid` and any other parameter in it are dropped on arrival, never stored or logged. Not sent on the debug re-check, on iPhone, or while switched off.

**"Came back" notes (contract B28).** So the dashboard can show whether the people a campaign brought came back
(D1 / D7 / D30), the SDK sends at most three tiny notes per install, ever: the first time the app starts or comes to
the front on day 1, day 7 and day 30 after the install. Each note carries only the install's tap id (Strait's own
random id for the tap that brought the install, which the SDK already keeps), the day number, the platform and the
app / SDK version. No device id, no user id, no URL. Installs that no Strait link brought send nothing. Nothing is
sent while switched off, and `setEnabled(false)` deletes the stored install tap, so that install never sends a note again.

How iPhone install matching works, what is kept (IP only as a keyed hash, for 1 hour)
and the App Store privacy label to use: https://straitlink.in/docs/iphone-install-matching/ .

### iPhone: you choose the deferred-link method (contract B19)

You make the choice in **your developer page → Health**, with two switches.
It applies at runtime: the SDK reads both switches from Strait's `/v1/match` reply
(`ios: {deviceMatching, pasteHandoff}`) on the first launch of each install. Nothing
is built into your app, so changing it needs **no app release**, and the SDK never
stores it.

- **Device matching**: the link page records a few coarse device signals when
  "Get the app" is tapped, and the first launch matches on them. Apple's guidelines
  forbid fingerprinting whatever the user's tracking choice, so decide whether this
  fits your app's App Store review. **Off by default for new workspaces**
  (existing workspaces keep their setting).
- **Paste handoff**: "Get the app" copies a one-time link
  (`https://<your-handle>.strait.link/h/<token>`, single use, 24 h). On the first
  launch the SDK checks the clipboard and claims it for an exact match. Reading the
  clipboard shows iOS's "Allow Paste" prompt. Off by default.

| Device matching | Paste handoff | What happens on the first launch |
|---|---|---|
| off | off | No deferred link on iPhone: the app opens its home screen (the install is still counted). |
| on | off | Device matching only; the clipboard is never touched. |
| off | on | Paste handoff only: the SDK reads the clipboard and claims the link. |
| on | on | Device matching first; the clipboard is read only when it finds no match. |

For Paste handoff, pass a clipboard adapter (without one the SDK skips that step, and `doctor()` warns
`paste.no_adapter`). Use `@react-native-clipboard/clipboard` (works in bare apps and Expo development builds):

```ts
import Clipboard from '@react-native-clipboard/clipboard';
import { createStrait, fromRNClipboard } from '@straitlink/react-native';

const strait = createStrait({
  // …
  clipboard: fromRNClipboard(Clipboard),
});
```

Its `hasWebURL` is iOS's `detectPatterns(.probableWebURL)`, which sees the handoff link the tap page copies as plain
text, with no prompt. `fromExpoClipboard` (expo-clipboard's `hasUrlAsync`, iOS `hasURLs`) does not: `hasURLs` is
false for a link copied as text (measured on the iOS 26.5 simulator, 10 Dec 2026), so the paste step never finds the
link; `doctor()` warns `paste.adapter_blind`.

On the first launch only (iOS only), the SDK always calls `/v1/match` first (that
counts the install, and the reply carries your choice). If it matched, the clipboard
is never touched and no prompt shows. The SDK goes on to the clipboard only when
the reply arrived, found no match and says `pasteHandoff: true`. If `/v1/match` gets
no answer (or 429 / 5xx), the choice is unknown, so the clipboard is not touched
and the check runs again next launch (`reason: 'network'`). For the clipboard, the SDK first asks the adapter whether the clipboard
probably holds a URL (`hasWebURL`, iOS `detectPatterns(.probableWebURL)`: **no prompt**). Only if it does
does it read the text, and **iOS then shows its "Allow Paste" prompt**. If the text is
a Strait handoff link, the SDK sends just its token to `POST /v1/handoff/claim` for an
exact match (`route: 'clipboard'`); anything else never leaves the phone, and the SDK
keeps the device match result. Both attempts share one `openId` (one install, one event). To avoid the prompt, show Apple's Paste button
(`UIPasteControl` / SwiftUI `PasteButton`, e.g. through a small native view) and pass
what it pastes to `strait.claimHandoff(text)`.

`clipboardBoost` is **deprecated and ignored**: the dashboard decides. You can leave it
in your code; it does nothing.

### Android: enabling the deterministic path

With `createStrait`, pass `installReferrer: fromPlayInstallReferrer(PlayInstallReferrer)`
(from `react-native-play-install-referrer`), as in "Use" above. The
standalone `resolveDeferredLink` doesn't take that option: it looks for a native
module named `StraitInstallReferrer` exposing `getInstallReferrer(): Promise<string>`
(a thin wrapper over Google's `InstallReferrerClient`) that you provide. With either,
Android installs resolve exactly; without one, Android falls back to the fingerprint
path automatically.

## Store sheet (new)

When a user taps **Install** for one of your other apps (a sibling, partner or
"lite" app), show the app store *inside your app* and keep the deep link for the
app being installed.

```ts
const result = await strait.openStoreSheet('https://<handle>.strait.link/promo', {
  callerId: 'com.yourcompany.app', // Android: your own package, needed for the inline sheet
  style: 'product_page',           // iPhone: or 'overlay'
});
// result.method: inline_install | market | web | product_page | overlay | app_store | none
```

- **Android:** Google Play inline install (a half-sheet over your app; Google
  labels it a test feature), then the Play app, then the Play web page. Each
  carries `referrer=strait_link=<id>&strait_click=<tap>`, which the installed
  app's Play Install Referrer match reads exactly.
- **iPhone:** saves this device's match fields for the tap (unless the workspace
  turned iPhone install matching off), copies the clipboard-boost handoff link
  when you pass `copyHandoffLink: true`, then shows the App Store with the link's
  campaign as the `ct` token.

The in-app sheet needs a small native module named `StraitStoreSheet` in your app:

| Method | Platform | Does |
|---|---|---|
| `openIntent(intent)` → `Promise<boolean>` | Android | `Intent(intent.action, Uri.parse(intent.data))`, `setPackage(intent.packageName)` when set, put `intent.extras`, `startActivity`; resolve false on `ActivityNotFoundException`. sdk-android's README section 5 has the Kotlin. |
| `presentProduct(product, style)` → `Promise<boolean>` | iPhone | Show `SKStoreProductViewController` or `SKOverlay` (sdk-swift's `SystemStoreSheetPresenter` does this). |

Without the module the SDK uses `Linking.openURL`: the Play app (`market://`,
deep link still kept) or the App Store app (`itms-apps://`, match still saved),
so the user leaves your app. The tap is recorded with `sent_to = store_sheet`
and is not billed while the store sheet is new. It works only where your app is the host: a
link tapped inside another company's app can't open a store sheet there.

## Testing in non-RN contexts

Inject a fake runtime, storage and fetch (`StraitRuntime` and `KeyValueStore` are exported types):

```ts
const strait = createStrait({
  publishableKey, endpoint,
  runtime: {
    platform: () => 'ios', collectDevice: () => ({...}), getInstallReferrer: async () => null,
    getInitialURL: async () => null, onURL: () => () => {}, onAppState: () => () => {}, now: () => Date.now(),
  },
  storage: myMemoryStore,
  fetch: myFetchStub,
});
```

## Size and speed

Measured 25 Oct 2026 on 0.9.3. 0.10.0 adds the Expo config plugin (3.1 KB, `app.plugin.cjs`): it runs at prebuild and is not in your JS bundle.

| What | Size or time | How it was measured |
|---|---|---|
| npm package | 36.5 KB download, 115 KB unpacked, no dependencies (`react-native` is a peer) | `npm pack --dry-run` |
| In your JS bundle | 23.3 KB minified, 8.7 KB gzip | esbuild 0.25 `--bundle --minify` of the whole entry (Metro doesn't tree-shake) |
| Start-up | 2.1 ms to load the module + 0.26 ms for `createStrait(...)` | fresh Node 26 process on an M-series Mac with an injected runtime, median of 25. No network: the first-launch check runs after `start()` |

## Example app

[`examples/expo`](examples/expo) opens a deep link on the right screen, shows the deferred link and logs a `purchase` event, built against this repo's source with the config plugin. CI type-checks it, runs `expo export`, checks the plugin's prebuild output and builds it for Android and iOS on every PR.

1. `npm ci` here, then `cd examples/expo && npm ci`; `cp .env.example .env` and set your publishable key (`st_pub_…`).
2. `npx expo run:android` (or `run:ios`).
3. `npx uri-scheme open "straitexample://product/42" --android` and watch the log on screen.

## Docs and support

- **Docs:** [straitlink.in/docs/sdks/react-native/](https://straitlink.in/docs/sdks/react-native/) · [platform status](https://straitlink.in/platform-status/) · [troubleshooting](https://straitlink.in/docs/troubleshooting/)
- **Talk to the Strait team:** [support@straitlink.in](mailto:support@straitlink.in) (replies within 1 working day, IST) or call +91 81218 61890.
- **Bugs and feature requests:** [open an issue](https://github.com/strait-link/strait-sdk-react-native/issues) on this repo.
- **Security:** never in a public issue. Write to security@straitlink.in (see [SECURITY.md](SECURITY.md)).
