import type { DeviceFields } from './adapter.js';
import {
  runStoreSheet,
  type StoreSheetOpener,
  type StoreSheetOptions,
  type StoreSheetResult,
} from './store-sheet.js';
import {
  AppStateTracker,
  classifyUrl,
  eventClickId,
  firstLaunchState,
  installTapValue,
  installTapClickId,
  pushTokenDue,
  pushTokenValue,
  returnNote,
  newEventId,
  screenNote,
  reportUrl,
  staleTap,
  newOpenId,
  normalizeLinkHosts,
  parseHandoffUrl,
  installReferrerField,
  parseStraitClick,
  parseStraitLink,
  pruneOpenQueue,
  versionFields,
  rememberTap,
  replyClickId,
  replyReferralCode,
  replyMatch,
  type MatchInfo,
  shouldRetryReport,
  retryDelayMs,
  splitUrl,
  userIdField,
  updateRequired,
  pendingUpdateLinkDue,
  keptUpdateLink,
  type DeviceClass,
  type UpdateRequiredInfo,
} from './core.js';
import { doctorFindings, doctorHost, type DoctorFinding, type DoctorReport } from './doctor.js';

export { browserScreenWidth, portraitScreenWidth, splitUrl, parseHandoffUrl, deviceClassForSize, type DeviceClass } from './core.js';

/** `{ deviceClass }` when the runtime knows it (contract B14), else nothing; never throws. */
const deviceClassOf = (r: StraitRuntime): { deviceClass?: DeviceClass } => {
  try {
    const dc = r.deviceClass?.();
    return dc === 'phone' || dc === 'tablet' ? { deviceClass: dc } : {};
  } catch {
    return {};
  }
};

/** B21: `{ referralCode }` for a matched deferred reply that carries a valid code, else nothing. */
const referral = (matched: boolean, code: unknown): { referralCode?: string } => {
  const c = matched ? replyReferralCode(code) : null;
  return c ? { referralCode: c } : {};
};
const matchOf = (matched: boolean, m: unknown): { match?: MatchInfo } => {
  const v = matched ? replyMatch(m) : null;
  return v ? { match: v } : {};
};

/**
 * The engine's IPv4-only match URL in an unmatched first-launch /v1/match reply (contract B24, engine
 * ADR 0101), or null. Only an https URL whose path is exactly /v1/match (no query, no credentials).
 */
export function ipv4MatchUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 200 || !value.startsWith('https://')) return null;
  try {
    const u = new URL(value);
    const plain = u.protocol === 'https:' && !!u.hostname && u.pathname === '/v1/match' && !u.search && !u.hash && !u.username && !u.password;
    return plain ? value : null;
  } catch {
    return null;
  }
}

/**
 * B19: does this /v1/match reply say the workspace turned the iPhone Paste
 * handoff on? Only an explicit `ios.pasteHandoff: true` counts (an older engine
 * without the field = off). Read per reply, never stored.
 */
export function pasteHandoffOn(reply: unknown): boolean {
  const ios = (reply as { ios?: { pasteHandoff?: unknown } } | null | undefined)?.ios;
  return ios?.pasteHandoff === true;
}

/**
 * Clipboard access for the iPhone clipboard boost (contract B19), supplied by
 * the app (e.g. expo-clipboard or @react-native-clipboard/clipboard). Strait
 * calls it only on the first-launch iPhone check, only when the engine's
 * /v1/match reply found no match and says the workspace turned Paste handoff
 * on (`ios.pasteHandoff`, Dashboard → Settings → iPhone installs).
 */
export interface ClipboardAccess {
  /**
   * Without any prompt: does the clipboard probably hold a web URL? On iOS use
   * UIPasteboard detectPatterns(.probableWebURL) (@react-native-clipboard `hasWebURL`, see fromRNClipboard).
   * Not hasURLs (expo-clipboard `hasUrlAsync`): it is false for a link copied as plain text, which is how
   * the tap page copies the handoff link (SDK-25).
   */
  hasProbableWebUrl(): Promise<boolean>;
  /** Read the clipboard text. On iOS this shows the system "Allow Paste" prompt. */
  readText(): Promise<string | null>;
  /** Write clipboard text (optional; only the store sheet's copyHandoffLink uses it). */
  writeText?(text: string): Promise<void>;
}

/**
 * Everything the SDK needs from the phone, behind one interface so the logic
 * runs (and is tested) in plain Node. `nativeRuntime` (native.ts) is the real one.
 */
export interface StraitRuntime {
  platform(): 'ios' | 'android' | 'other';
  collectDevice(): DeviceFields;
  /** Android Play Install Referrer string, or null. */
  getInstallReferrer(): Promise<string | null>;
  /** The URL that launched the app from closed, or null. */
  getInitialURL(): Promise<string | null>;
  /** URLs delivered while the app is running (background or on screen). */
  onURL(cb: (url: string) => void): () => void;
  onAppState(cb: (state: 'active' | 'background' | 'inactive') => void): () => void;
  now(): number;
  /** How the store sheet opens stores (optional; the React Native runtimes supply one). */
  storeSheet?: StoreSheetOpener;
  /**
   * What the app runs on, sent as `deviceClass` with /v1/resolve, /v1/open and
   * /v1/store-sheet (contract B14); undefined = not sent. iPadOS Safari sends a
   * Mac user agent, so only the app can tell the engine it is a tablet.
   */
  deviceClass?(): DeviceClass | undefined;
  /**
   * True on react-native-web (Expo web). A website has no install, so start()
   * never counts a first launch there: no deferred check, no install recorded.
   * A page URL is reported as an open only when it carries a Strait tap id
   * (strait_click); other page URLs reach the link callback, unreported. Left out = an app.
   */
  isWeb?(): boolean;
  /** J15: the default "please update the app" prompt (the React Native runtimes supply one). */
  updatePrompt?(info: UpdateRequiredInfo): void;
}

/** Persistent key/value storage, e.g. @react-native-async-storage/async-storage. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface LinkEvent {
  /** Unique per open; also the id Strait records this open under. */
  id: string;
  /** direct = the app was opened by a link; deferred = link tapped before install. */
  kind: 'direct' | 'deferred';
  /**
   * app_link: verified https link opened the app directly ·
   * custom_scheme: a browser handed off to the app (yourapp://…) ·
   * install_referrer / fingerprint / clipboard: how a deferred link was found
   * (clipboard = an exact match from the clipboard boost, B19) ·
   * push: the app opened from a push notification that carried the link (`handlePushOpen`, B32).
   */
  route: 'app_link' | 'custom_scheme' | 'install_referrer' | 'fingerprint' | 'clipboard' | 'push';
  /** What the app was doing when the link arrived. */
  appState: 'closed' | 'background' | 'foreground';
  matched: boolean;
  /** Why it didn't match: not_found, expired, password_protected, network, … */
  reason?: string;
  /** The URL the OS gave the app (direct links). */
  rawUrl?: string;
  /** The destination to navigate to. */
  url?: string;
  path?: string;
  params?: Record<string, string>;
  linkId?: string;
  /**
   * Deferred links only: the referral code the tap carried (the tap's
   * `?strait_ref=`, else the link's `referralCode`), when the engine sends one.
   * Who invited this install; reward them from your server (the
   * `referral.converted` webhook). Referrals are a preview (contract B21).
   */
  referralCode?: string;
  /**
   * Deferred links only: how the engine matched and how sure it is, e.g.
   * `{ method: 'fingerprint', confidence: 'probable' }`. Absent when not matched
   * or the engine doesn't send it (engine ADR 0081).
   */
  match?: MatchInfo;
  /** Time spent resolving, ms. */
  ms: number;
  at: number;
}

/**
 * Fired the moment a link arrives, before it's resolved (resolving can take a
 * second or more on slow networks): show a "Opening link…" state until the
 * matching LinkEvent (same `id`) arrives.
 */
export interface LinkStart {
  id: string;
  kind: 'direct' | 'deferred';
  appState: LinkEvent['appState'];
  rawUrl?: string;
  at: number;
}

export interface CreateStraitConfig {
  /** Workspace publishable key (st_pub_live_…), Dashboard → Setup → Your keys. */
  publishableKey: string;
  /** Your Strait link host, e.g. https://<your-handle>.strait.link */
  endpoint: string;
  /** Extra hosts that serve your short links (custom domains, coming soon). */
  linkHosts?: string[];
  /** Persist "deferred check done" across launches (pass AsyncStorage). */
  storage?: KeyValueStore;
  /** Android: returns the Play Install Referrer. See `fromPlayInstallReferrer`. */
  installReferrer?: () => Promise<string | null>;
  /**
   * The app's install time in epoch ms (contract B6a), e.g. Expo
   * `(await Application.getInstallationTimeAsync()).getTime()` or
   * react-native-device-info `getFirstInstallTime()`. Storage restored from a backup of
   * another install (Android Auto Backup, a restored phone) then still gets its
   * deferred link and is counted. Left out = the once-per-install flag alone.
   */
  installTime?: () => Promise<number | null>;
  /**
   * Your app's version, e.g. Expo `Application.nativeApplicationVersion` or react-native-device-info
   * `getVersion()` (React Native itself doesn't expose it). Sent as `appVersion` with every call that records
   * an open or install, so support can see which build a person had. Trimmed, at most 64 printable ASCII
   * characters, else not sent. Left out = only the SDK's own version is sent.
   */
  appVersion?: string;
  /**
   * @deprecated Ignored. The workspace chooses the iPhone deferred-link method
   * in Dashboard → Settings → iPhone installs, and the SDK reads that choice
   * from the engine's /v1/match reply on the first launch (no app release
   * needed). Kept only so existing code still compiles.
   */
  clipboardBoost?: boolean;
  /**
   * Clipboard access for the iPhone paste handoff (contract B19, see
   * ClipboardAccess). Used only when the workspace turned Paste handoff on;
   * without it the SDK skips the clipboard step.
   */
  clipboard?: ClipboardAccess;
  /**
   * Consent first (contract B31, shared-spec ADR 0015): `true` = the SDK starts switched off until the app
   * calls `setEnabled(true)` after the person agreed (DPDP / GDPR). Until then nothing about the device or
   * the person is sent: no open reports, events, install matching or clipboard reads (short links still
   * route through /v1/lookup, which records nothing). The answer is kept in `storage`, so later launches
   * start with it; `setEnabled(false)` records a refusal or a withdrawal. Default `false` (on until
   * `setEnabled(false)`, as before).
   */
  waitForConsent?: boolean;
  /**
   * J15: the app is older than the minimum version the workspace set on the Dashboard Apps page for a link it
   * opened. The link is not handed to onLink (the old app would land on the wrong page); this runs instead, for
   * every such link. Left out = the SDK's own sheet, once per launch (mount `<StraitUpdateSheet />`, else an Alert).
   * The link is kept for a day and delivered on the first start() after the update (B30).
   * Needs `appVersion`: without it the app is never "too old".
   */
  onUpdateRequired?: (info: UpdateRequiredInfo) => void;
  /** Tests / custom platforms. */
  runtime?: StraitRuntime;
  fetch?: typeof fetch;
}

export interface Strait {
  /** Reads the launch link, listens for new ones, runs the deferred check once. */
  start(): Promise<void>;
  /** Every link event, including ones that happened before you subscribed. */
  onLink(cb: (event: LinkEvent) => void): () => void;
  /** A link just arrived and is being resolved (for a loading state). */
  onLinkStart(cb: (start: LinkStart) => void): () => void;
  /** Re-run the deferred check now (debugging); doesn't touch the once-per-install flag or the clipboard. */
  checkDeferred(): Promise<LinkEvent>;
  /**
   * Claim a clipboard-boost handoff link the app got itself, e.g. from Apple's
   * Paste button (no prompt; contract B19). Text that is not a Strait handoff
   * link gives `matched:false, reason:'not_handoff'` without a network call.
   */
  claimHandoff(text: string): Promise<LinkEvent>;
  /**
   * The person tapped a push notification that carries a link (contract B32): call this from your
   * notification-tap handler with that link (a Strait short link, or any link your app routes), instead of
   * handing it to the OS. It routes like any link (`onLink`) and Strait records the app open with
   * `route: 'push'`, joined to the link's tap, so push campaigns show up next to every other link.
   * `launched: true` when the tap launched the app (it was closed). Works with any push provider.
   */
  handlePushOpen(url: string, options?: { launched?: boolean }): Promise<LinkEvent>;
  /** Send this app's fingerprint to the engine (debug comparison with the browser). */
  reportFingerprint(): Promise<unknown>;
  /** Engine's comparison of the app and browser fingerprints on this network. */
  compareFingerprint(): Promise<unknown>;
  /**
   * Conversion / revenue event. Resolves true when accepted. Carries the tap
   * id of the last attributed link open (≤7 days, contract B15) unless you
   * pass `clickId` yourself. Pass your order id as `eventId`: the engine
   * stores each eventId once (else the SDK makes one). False = not accepted
   * now; when the network or the server was the reason, the event is kept
   * and sent later with the open reports (contract B13a).
   */
  trackEvent(name: string, extra?: TrackEventExtra): Promise<boolean>;
  /**
   * Store sheet (new): show the app store inside your app for
   * one of your short links and keep the deep link for the app being
   * installed. Never throws. See README "Store sheet".
   */
  openStoreSheet(url: string, options?: StoreSheetOptions): Promise<StoreSheetResult>;
  /** Open reports saved while offline, waiting to be sent (debugging). */
  pendingOpenReports(): Promise<number>;
  /** Send saved open reports now (also happens on start and on resume). */
  flushOpenReports(): Promise<void>;
  /**
   * Contract B29: call it on the screen your router opened for a link, within 30 s of the open, e.g.
   * `strait.screenShown('ProductScreen')`. One note per link open (the first call wins); a name is 1-64
   * of letters, digits and `_ . : / -`, anything else sends nothing. Nothing while switched off. Never throws.
   */
  screenShown(name: string): Promise<void>;
  /**
   * Setup check for debug builds (contract B23): the key, the endpoint, and whether your link
   * domain's assetlinks.json (Android) / apple-app-site-association (iOS) lists this app (Android:
   * also this build's signing certificate). React Native can't read the package or bundle ID
   * without a native module, so pass them; left out = `app.unknown`. One GET, never throws, logs
   * each finding with `[Strait doctor]` in __DEV__ only, returns the report.
   */
  doctor(options?: { androidPackage?: string; iosBundleId?: string; certSha256?: string[] }): Promise<DoctorReport>;
  /**
   * Opt-out switch for consent flows (default on, kept in `storage` across launches). Off: no open
   * reports, no events, no deferred or clipboard matching, nothing remembered; reports saved earlier
   * and the remembered tap are deleted. A link that carries its own destination still reaches
   * onLink; a short link is looked up through /v1/lookup, which records nothing (no tap, no open,
   * no tap id), so it still routes (`reason: 'disabled'` only if that lookup fails).
   * Back on: sending resumes, and a first-launch check skipped while off runs now.
   * With `waitForConsent`, `setEnabled(true)` is the consent call (B31).
   */
  setEnabled(enabled: boolean): Promise<void>;
  /** The opt-out switch's current value (see setEnabled). */
  isEnabled(): Promise<boolean>;
  /**
   * Your own user id, after your sign-in (contract B27): later trackEvent calls carry it to your app.event
   * webhook, so you can join Strait events to your users. An email or phone number is hashed here
   * (SHA-256, `userIdHashed: true`) and never leaves the device. Kept in memory only: call it again when
   * the app starts with a user already signed in, and `setUserId(null)` on sign-out. Ignored while opted
   * out (setEnabled(false) also clears it). Never logged.
   */
  setUserId(id: string | null): void;
  /**
   * Uninstall tracking (contract B33, off until your workspace turns it on): pass your app's push token, every
   * launch and whenever it changes. Android: the FCM registration token (`messaging().getToken()`); iPhone: the
   * APNs device token in hex (`messaging().getAPNSToken()`, or your native module's). Sent at most once a day or
   * when it changes, with the install's tap, never while opted out. Strait then sends one silent push a day; check
   * incoming messages with `isUninstallCheck(data)` and show nothing for it.
   */
  setPushToken(token: string): Promise<void>;
  stop(): void;
}

export interface TrackEventExtra {
  value?: number;
  currency?: string;
  linkId?: string;
  clickId?: string;
  /** Your id for this conversion, e.g. the order id (1-64 of A-Z a-z 0-9 _ . : -). Stored once. */
  eventId?: string;
}

/** A conversion event saved for retry in the open-report queue (contract B13a). */
interface QueuedEvent {
  type: 'event';
  at: number;
  event: string;
  platform: string;
  eventId: string;
  value?: number;
  currency?: string;
  linkId?: string;
  clickId?: string;
  /** B27: the setUserId value when the app called trackEvent (hashed when it was an email or phone). */
  userId?: string;
  userIdHashed?: boolean;
}

/** One app open as reported to POST /v1/open (contract B14). */
/** B28: a "came back" note (day 1, 7 or 30 after the install), saved like an open report. */
interface ReturnReport {
  type: 'return';
  openId: string;
  kind: 'return';
  day: number;
  clickId: string;
  platform: string;
  at: number;
  appVersion?: string;
  sdkVersion?: string;
}

/** B29: the screen the app showed for a link open, saved like an open report. */
interface ScreenReport {
  type: 'screen';
  openId: string;
  kind: 'screen';
  screen: string;
  platform: string;
  at: number;
  appVersion?: string;
  sdkVersion?: string;
}

interface OpenReport {
  openId: string;
  kind: 'direct' | 'deferred';
  route: LinkEvent['route'];
  appState: LinkEvent['appState'];
  platform: string;
  url?: string;
  clickId?: string;
  linkId?: string;
  matched: boolean;
  reason?: string;
  firstLaunch: boolean;
  at: number;
  /** td2-23: kept with a saved report, so a retry after an app update still says which build opened. */
  appVersion?: string;
  sdkVersion?: string;
}

const DEFERRED_FLAG = 'strait.deferredChecked';
const QUEUE_KEY = 'strait.pendingOpens';
const TAP_KEY = 'strait.lastTap';
const INSTALL_TIME_KEY = 'strait.installTime';
const ENABLED_KEY = 'strait.enabled';
const INSTALL_TAP_KEY = 'strait.installTap';
const PUSH_TOKEN_KEY = 'strait.pushToken';
/** F43-1 (B30): the link the update gate withheld, `{url, at, minVersion}`, delivered after the update (24 h). */
const UPDATE_LINK_KEY = 'strait.pendingUpdateLink';
/** Per request, like the Android SDK's 10 s connect/read timeouts. */
const HTTP_TIMEOUT_MS = 10_000;
export function createStrait(config: CreateStraitConfig): Strait {
  const doFetch = config.fetch ?? globalThis.fetch;
  const base = config.endpoint.replace(/\/+$/, '');
  const versions = versionFields(config.appVersion);
  const linkHosts = normalizeLinkHosts(base, config.linkHosts);
  const storage = config.storage ?? memoryStore();
  const events: LinkEvent[] = [];
  const listeners = new Set<(e: LinkEvent) => void>();
  const unsubs: Array<() => void> = [];
  let runtime: StraitRuntime | undefined = config.runtime;
  const tracker = new AppStateTracker();
  const startListeners = new Set<(s: LinkStart) => void>();
  let isFirstLaunch = false;
  /** A direct link arrived in this launch (B6: the first-launch check then stays quiet). */
  let directArrived = false;
  /**
   * Opt-out switch, read from storage once. Nothing stored (or unreadable storage) = the default: on, or off
   * until consent when `waitForConsent` (B31).
   */
  let enabled: boolean | undefined;
  /** This run's Paste handoff choice from /v1/match (in memory only, never stored); doctor()'s S7.c check reads it. */
  let pasteSeen = false;
  /** B29: the last link open reported (direct or deferred), in memory only; a screen note clears it. */
  let lastLinkOpen: { openId: string; at: number } | null = null;
  /** B27: in memory only, already hashed when it was an email or phone. */
  let userId: ReturnType<typeof userIdField> = null;
  const isEnabled = async (): Promise<boolean> => {
    if (enabled === undefined) {
      const v = await storage.getItem(ENABLED_KEY).catch(() => null);
      enabled ??= v == null ? !config.waitForConsent : v !== '0'; // a setEnabled() during the read wins
    }
    return enabled;
  };
  /** The first-launch check was skipped because the SDK was off: setEnabled(true) runs it. */
  let deferredDue = false;

  const rt = async (): Promise<StraitRuntime> =>
    (runtime ??= (await import('./native.js')).nativeRuntime({ installReferrer: config.installReferrer }));

  const newId = (at: number) => newOpenId(at);
  // App listeners are isolated: one that throws must not stop the others or
  // be mistaken for a failed resolve (which would emit a false 'network').
  const safely = <T,>(cb: (v: T) => void, v: T) => {
    try {
      cb(v);
    } catch (err) {
      console.error('[strait] link listener threw:', err);
    }
  };
  const announce = (s: LinkStart) => {
    for (const cb of startListeners) safely(cb, s);
  };
  let updatePrompted = false;
  /** F43-1: writes of `strait.pendingUpdateLink`, one at a time (the newest withheld link wins). */
  let updateLinkWrite: Promise<unknown> = Promise.resolve();
  const keepUpdateLink = (value: string) => {
    updateLinkWrite = updateLinkWrite
      .then(async () => {
        if (await isEnabled()) await storage.setItem(UPDATE_LINK_KEY, value);
      })
      .catch(() => undefined);
  };
  /**
   * `appUpdate` = the engine answer's field (J15): a matched link this app is too old for is not delivered; it is
   * kept for a day (F43-1) and the host's hook runs for every such link (L43-2), else the runtime's sheet, once per launch.
   */
  const emit = (id: string, e: Omit<LinkEvent, 'id'>, appUpdate?: unknown, r?: StraitRuntime) => {
    const event = { id, ...e };
    const update = e.matched && appUpdate && r ? updateRequired(appUpdate, r.platform(), config.appVersion, e.url) : null;
    if (update) {
      if (config.onUpdateRequired) safely(config.onUpdateRequired, update);
      else if (!updatePrompted && r?.updatePrompt) safely(r.updatePrompt.bind(r), update);
      updatePrompted = true;
      if (update.url) keepUpdateLink(JSON.stringify({ url: update.url, at: r!.now(), minVersion: update.minVersion }));
      return event;
    }
    events.push(event);
    for (const cb of listeners) safely(cb, event);
    return event;
  };

  // RN's Android fetch has no timeout of its own: a stalled reply would hang
  // start() and the open queue. Throws like an offline fetch ('network').
  const timed = async <T,>(run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { abort.abort(); reject(new Error('timeout')); }, HTTP_TIMEOUT_MS);
    });
    try {
      return await Promise.race([run(abort.signal), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
  // Every engine call goes through here: while opted out nothing leaves the device, except
  // `lookupOnly` (/v1/lookup: where a short link goes, recorded nowhere, ADR 0083 in the engine; and B33's
  // one `forget: true` that asks the engine to delete the push token as the person opts out).
  /** `path` on the endpoint, or an absolute URL (the engine's IPv4-only match URL, B24). */
  const call = (method: 'GET' | 'POST', path: string, body?: unknown, lookupOnly = false) =>
    timed(async (signal) => {
      if (!lookupOnly && !(await isEnabled())) throw new Error('disabled');
      const res = await doFetch(path.startsWith('https://') ? path : `${base}${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal,
      });
      const json = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, json: json as Record<string, any>, retryAfter: res.headers?.get?.('retry-after') ?? null };
    });

  // ── Remembered tap (B15/B16): the tap id of the last attributed link open,
  // sent with conversion events. Short links and deferred matches learn it
  // from the engine's reply (B16); an attributed open without a known tap id
  // forgets it: the newer touch wins. Writes are chained so a trackEvent right
  // after an open sees it; failures are ignored.
  let tapWrite: Promise<unknown> = Promise.resolve();
  const setTap = (value: string) => {
    tapWrite = tapWrite.then(() => storage.setItem(TAP_KEY, value)).catch(() => undefined);
  };
  // Checked inside the chain: a reply that lands after setEnabled(false) keeps no tap.
  // B28: `install` = this open is the install's own first open; its tap id is kept once as the install tap.
  const noteTap = (clickId: string | null | undefined, at: number, install = false) => {
    tapWrite = tapWrite
      .then(async () => {
        if (!(await isEnabled())) return;
        await storage.setItem(TAP_KEY, clickId ? rememberTap(clickId, at) : '');
        if (install && clickId && !(await storage.getItem(INSTALL_TAP_KEY))) await storage.setItem(INSTALL_TAP_KEY, installTapValue(clickId, at));
      })
      .catch(() => undefined);
  };
  /** B18: delete an expired remembered tap instead of only ignoring it. Re-read
   *  inside the write chain so a newer tap written meanwhile is never lost. */
  const dropStaleTap = (now: number) => {
    tapWrite = tapWrite
      .then(async () => {
        if (staleTap(await storage.getItem(TAP_KEY), now)) await storage.setItem(TAP_KEY, '');
      })
      .catch(() => undefined);
  };

  // ── Open reports (B14): every open is reported once; failures are saved and
  // retried. Queue operations run one at a time (storage is async).
  let queueOp: Promise<unknown> = Promise.resolve();
  const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
    const p = queueOp.then(fn, fn);
    queueOp = p.catch(() => undefined);
    return p;
  };
  type Queued = OpenReport | ReturnReport | ScreenReport | QueuedEvent;
  /** B29 R1: an open report (not a screen note or an event) for this openId. */
  const isOpenOf = (q: Queued, openId: string) => !('type' in q) && q.openId === openId;
  const readQueue = async (): Promise<Queued[]> => {
    try {
      const v = JSON.parse((await storage.getItem(QUEUE_KEY)) ?? '[]');
      // B18: reports saved by an older SDK may hold a full URL; strip it here
      // so the next write leaves no query or fragment on the device.
      return Array.isArray(v) ? v.map((rep) => (typeof rep?.url === 'string' ? { ...rep, url: reportUrl(rep.url) } : rep)) : [];
    } catch {
      return [];
    }
  };
  const writeQueue = (q: Queued[]) => storage.setItem(QUEUE_KEY, JSON.stringify(q)).catch(() => undefined);
  const enqueue = (report: Queued) =>
    serial(async () => {
      if (!(await isEnabled())) return;
      const r = await rt();
      await writeQueue(pruneOpenQueue([...(await readQueue()), report], r.now()));
    });
  // C1: after a 429/5xx the queue waits retryDelayMs (exponential, jittered, at least the
  // Retry-After) before it sends again; any other answer ends the wait. No answer adds none.
  let failures = 0;
  let holdUntil = 0;
  /** POST /v1/open (or /v1/event for a saved event); resolves the HTTP status, or null when there was no answer. */
  const sendReport = async (report: Queued): Promise<number | null> => {
    try {
      const r = await rt();
      let res;
      if ('type' in report && report.type === 'event') {
        const { type: _t, at: _a, ...event } = report;
        res = await call('POST', '/v1/event', { publishableKey: config.publishableKey, ...event });
      } else if ('type' in report && report.type === 'return') {
        const { type: _t, ...note } = report; // B28: no device class, nothing but the note
        res = await call('POST', '/v1/open', { publishableKey: config.publishableKey, ...note });
      } else if ('type' in report && report.type === 'screen') {
        const { type: _t, ...note } = report; // B29: no device class, nothing but the note
        res = await call('POST', '/v1/open', { publishableKey: config.publishableKey, ...note });
      } else {
        res = await call('POST', '/v1/open', { publishableKey: config.publishableKey, ...report, ...deviceClassOf(r) });
      }
      if (shouldRetryReport(res.status)) holdUntil = r.now() + retryDelayMs(++failures, res.retryAfter, Math.random());
      else failures = holdUntil = 0;
      return res.status;
    } catch {
      return null;
    }
  };
  /** B29 R1: an open being sent (until answered, or queued on failure); a screen note waits for it. */
  const inflight = new Map<string, Promise<unknown>>();
  const track = <T,>(openId: string, p: Promise<T>): Promise<T> => {
    inflight.set(openId, p);
    void p.catch(() => undefined).then(() => { if (inflight.get(openId) === p) inflight.delete(openId); });
    return p;
  };
  /** Report an open now; keep it for retry if it doesn't get through. */
  const report = async (rep: OpenReport | ReturnReport | ScreenReport) => {
    const status = await sendReport(rep);
    if (shouldRetryReport(status)) await enqueue(rep);
    else void flush(); // the network works: send anything saved earlier
  };
  let flushing: Promise<void> | null = null;
  const flush = (): Promise<void> =>
    (flushing ??= serial(async () => {
      const r = await rt();
      if (r.now() < holdUntil || !(await isEnabled())) return; // C1: the server asked us to wait
      const queue = pruneOpenQueue(await readQueue(), r.now());
      const keep: Queued[] = [];
      const gone = new Set<Queued>(); // sent or ended (4xx): no longer in the queue
      let stop = false;
      for (const rep of queue) {
        // Once one gets no answer, a 429 or a 5xx, keep the rest for later.
        // B29 R1: a screen note waits while its open is still in the queue (the engine drops a note ahead of it).
        const waits = 'type' in rep && rep.type === 'screen' && queue.some((q) => !gone.has(q) && isOpenOf(q, rep.openId));
        if (stop || waits) {
          keep.push(rep);
          continue;
        }
        stop = shouldRetryReport(await sendReport(rep));
        if (stop) keep.push(rep);
        else gone.add(rep);
      }
      await writeQueue(keep);
    }).finally(() => {
      flushing = null;
    }));

  async function handleUrl(raw: string, appState: LinkEvent['appState'], firstLaunch = false, push = false) {
    /** B32: an open from a push notification keeps the route 'push' wherever the OS route would go. */
    const linkRoute = push ? 'push' : 'app_link';
    directArrived = true;
    const r = await rt();
    const t0 = r.now();
    // Web: the page URL is the page itself (never a short link to resolve). It
    // counts as an open only when it carries a Strait tap id (strait_click, the
    // engine adds it when it sends a tap to the web), under openId web-<tap id>
    // so a reload or a shared landing URL is one open. Else it is a page view:
    // the link callback still fires for routing, nothing is reported.
    const web = r.isWeb?.() === true;
    const c = classifyUrl(raw, web ? [] : linkHosts);
    const webTap = web && c && !c.needsResolve ? c.clickId : null;
    const id = webTap ? `web-${webTap}` : newId(t0);
    const platform = web ? 'web' : r.platform();
    const on = await isEnabled();
    announce({ id, kind: 'direct', appState, rawUrl: raw, at: t0 });
    if (!c) {
      return emit(id, { kind: 'direct', route: linkRoute, appState, rawUrl: raw, matched: false, reason: 'invalid_url', ms: r.now() - t0, at: t0 });
    }
    // Opted out: ask only where the link goes (/v1/lookup records nothing). Key + host + path, no query;
    // no open report, no tap kept, no retry. An engine without it (404) or no network: 'disabled'.
    const lookupOnly = async () => {
      const json = await call('POST', '/v1/lookup', { publishableKey: config.publishableKey, url: reportUrl(raw).split('?')[0] }, true)
        .then((x) => (x.ok ? x.json : {}), () => ({} as Record<string, any>));
      const matched = json.matched === true;
      const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
      return emit(id, {
        kind: 'direct', route: linkRoute, appState, rawUrl: raw, matched, reason: matched ? undefined : str(json.reason) ?? 'disabled',
        ...destination(matched ? str(json.longUrl) : undefined), linkId: str(json.linkId), ms: r.now() - t0, at: t0,
      }, json.appUpdate, r);
    };
    if (c.needsResolve && !on) return lookupOnly();
    if (c.needsResolve) {
      // The lookup is also the open report (openId); the engine says whether
      // it recorded it, and anything short of that is retried via /v1/open.
      // B18: only host + path (+ utm_source) leave the device or reach storage.
      const base: OpenReport = { openId: id, kind: 'direct', route: linkRoute, appState, platform, url: reportUrl(raw), matched: false, firstLaunch, at: t0, ...versions };
      if (!web) lastLinkOpen = { openId: id, at: t0 };
      let answered!: () => void;
      void track(id, new Promise<void>((res) => (answered = res)));
      try {
        const { json } = await call('POST', '/v1/resolve', {
          publishableKey: config.publishableKey, url: base.url, platform, openId: id, appState, firstLaunch, at: t0,
          ...(push ? { route: 'push' } : {}), ...deviceClassOf(r), ...versions,
        });
        const matched = json.matched === true;
        const reason = matched ? undefined : json.reason ?? json.error;
        if (matched) noteTap(replyClickId(json.clickId), t0, firstLaunch);
        if (json.recorded !== true) void track(id, report({ ...base, matched, reason, linkId: json.linkId }));
        return emit(id, {
          kind: 'direct', route: linkRoute, appState, rawUrl: raw, matched, reason,
          ...destination(matched ? json.longUrl : undefined), linkId: json.linkId,
          ms: r.now() - t0, at: t0,
        }, json.appUpdate, r);
      } catch {
        // Switched off while the resolve was out (F4): route the way an opted-out tap does.
        if (!(await isEnabled())) return lookupOnly();
        void track(id, enqueue({ ...base, reason: 'network' }));
        return emit(id, { kind: 'direct', route: linkRoute, appState, rawUrl: raw, matched: false, reason: 'network', ms: r.now() - t0, at: t0 });
      } finally {
        answered(); // any report or queueing of this open is tracked by now
      }
    }
    if (c.clickId && on) noteTap(c.clickId, t0, firstLaunch);
    // Navigation never waits for the report.
    if (on && !web) lastLinkOpen = { openId: id, at: t0 };
    if (on && (!web || webTap)) void track(id, report({
      openId: id, kind: 'direct', route: push ? 'push' : c.route, appState, platform, url: reportUrl(c.url),
      clickId: c.clickId ?? undefined, matched: true, firstLaunch, at: t0, ...versions,
    }));
    return emit(id, {
      kind: 'direct', route: push ? 'push' : c.route, appState, rawUrl: raw, matched: true,
      url: c.url, path: c.path, params: c.params, ms: r.now() - t0, at: t0,
    });
  }

  /**
   * The deferred check. `record` (the once-per-install run) sends the openId so
   * the engine records this first open + install exactly once; the debug
   * re-check sends record:false instead, so the engine adds no install.
   */
  async function runDeferred(record: boolean): Promise<LinkEvent> {
    const r = await rt();
    const t0 = r.now();
    const id = newId(t0);
    if (!(await isEnabled())) {
      return { id, kind: 'deferred', route: 'fingerprint', appState: 'closed', matched: false, reason: 'disabled', ms: 0, at: t0 };
    }
    const tag = record ? { openId: id, at: t0 } : { record: false };
    // B6: a link that arrived before or while this once-per-install check ran is
    // what the person wants now. The check's answer (a match, no_match or
    // network) is returned but not delivered: it would pull the app off that
    // link's screen to a stale pre-install destination. The engine has still
    // counted (and attributed) the install. Nor is a start signal sent once a
    // link is here, since no event may follow it (a loading state would never end).
    const quiet = () => record && directArrived;
    if (!quiet()) announce({ id, kind: 'deferred', appState: 'closed', at: t0 });
    const done = (e: Omit<LinkEvent, 'id'>): LinkEvent => {
      if (quiet()) return { id, ...e };
      if (record && e.matched) lastLinkOpen = { openId: id, at: t0 }; // B29: the install's own link open
      return emit(id, e, appUpdate, r);
    };
    // No answer, 429 or 5xx = try again next launch (reported as 'network').
    const answered = async (path: string, body: unknown) => {
      const res = await call('POST', path, body);
      if (shouldRetryReport(res.status)) throw new Error(`HTTP ${res.status}`);
      return res;
    };
    // B19: the workspace's live Paste handoff switch, from this launch's
    // /v1/match reply only. Never stored: the next check asks the engine again.
    let pasteHandoff = false;
    /** J15: the matched answer's appUpdate (/v1/referrer or /v1/match). */
    let appUpdate: unknown;
    // Signal matching (B7 referrer / B8 match). Returns the event, not emitted.
    const signal = async (): Promise<Omit<LinkEvent, 'id'>> => {
      // B26: the raw Play referrer rides on the calls that record the install, so the install keeps its campaign.
      let install: { installReferrer?: string } = {};
      if (r.platform() === 'android') {
        const referrer = await r.getInstallReferrer().catch(() => null);
        if (record) install = { installReferrer: installReferrerField(referrer) ?? undefined };
        const linkId = parseStraitLink(referrer);
        if (linkId) {
          const clickId = parseStraitClick(referrer) ?? undefined;
          const { json } = await answered('/v1/referrer', {
            publishableKey: config.publishableKey, linkId, clickId, platform: 'android', ...tag, ...versions, ...install,
          });
          if (json.matched) {
            appUpdate = json.appUpdate;
            if (record) noteTap(replyClickId(json.clickId, clickId), t0, true);
            return {
              kind: 'deferred', route: 'install_referrer', appState: 'closed', matched: true,
              ...destination(json.longUrl), linkId: json.linkId ?? linkId, ...referral(true, json.referralCode), ...matchOf(true, json.match), ms: r.now() - t0, at: t0,
            };
          }
        }
      }
      const body = { publishableKey: config.publishableKey, platform: r.platform(), ...r.collectDevice(), ...tag, ...versions, ...install };
      const first = (await answered('/v1/match', body)).json;
      pasteHandoff = pasteHandoffOn(first);
      if (pasteHandoff) pasteSeen = true;
      // B24 (engine ADR 0101): asked over IPv6 and nothing found, the engine names its IPv4-only URL;
      // ask once more there (same openId, same fields). Only a match there replaces the first answer.
      const v4 = record && first.matched !== true ? ipv4MatchUrl(first.ipv4Match) : null;
      const again = v4 ? await answered(v4, body).then((res) => res.json, () => null) : null;
      const json = again?.matched === true ? again : first;
      if (record && json.matched === true) noteTap(replyClickId(json.clickId), t0, true);
      appUpdate = json.appUpdate;
      return {
        kind: 'deferred', route: 'fingerprint', appState: 'closed', matched: json.matched === true,
        reason: json.matched ? undefined : 'no_match', ...destination(json.matched ? json.longUrl : undefined),
        linkId: json.linkId, ...referral(json.matched === true, json.referralCode), ...matchOf(json.matched === true, json.match), ms: r.now() - t0, at: t0,
      };
    };
    let result: Omit<LinkEvent, 'id'>;
    try {
      result = await signal();
    } catch {
      result = { kind: 'deferred', route: 'fingerprint', appState: 'closed', matched: false, reason: 'network', ms: r.now() - t0, at: t0 };
    }
    // B19: device matching first; the clipboard only when the engine answered,
    // found nothing and says Paste handoff is on, and only on the
    // once-per-install iPhone check. Same openId, one event.
    const clip = config.clipboard;
    // Once a link is here the result won't be delivered: don't read the
    // clipboard (that shows iOS's paste prompt for nothing). Nor once the app
    // switched Strait off during the check (F7): no paste prompt for an opted-out person.
    if (result.matched || quiet() || !(record && pasteHandoff && clip && r.platform() === 'ios') || !(await isEnabled())) {
      return done(result);
    }
    const token = await handoffToken(clip, () => quiet() || enabled === false);
    if (!token) return done(result);
    try {
      const { json } = await answered('/v1/handoff/claim', {
        publishableKey: config.publishableKey, token, platform: 'ios', ...tag, ...versions,
      });
      if (json.matched !== true) return done(result); // not claimable: keep the match result
      noteTap(replyClickId(json.clickId), t0, true);
      return done({
        kind: 'deferred', route: 'clipboard', appState: 'closed', matched: true,
        ...destination(json.longUrl), linkId: json.linkId, ...referral(true, json.referralCode), ...matchOf(true, json.match), ms: r.now() - t0, at: t0,
      });
    } catch {
      return done({ kind: 'deferred', route: 'clipboard', appState: 'closed', matched: false, reason: 'network', ms: r.now() - t0, at: t0 });
    }
  }

  /** B19 steps 1–3: detect (no prompt) → read only if a URL is likely → parse. Never throws.
   *  `skip()` true after the detect (a link arrived meanwhile) = no read, no prompt. */
  async function handoffToken(clip: ClipboardAccess, skip: () => boolean): Promise<string | null> {
    try {
      if (!(await clip.hasProbableWebUrl()) || skip()) return null;
      return parseHandoffUrl(await clip.readText(), linkHosts);
    } catch {
      return null;
    }
  }

  async function claimHandoff(text: string): Promise<LinkEvent> {
    const r = await rt();
    const t0 = r.now();
    const id = newId(t0);
    const token = parseHandoffUrl(text, linkHosts);
    if (!token) {
      return emit(id, { kind: 'deferred', route: 'clipboard', appState: 'closed', matched: false, reason: 'not_handoff', ms: 0, at: t0 });
    }
    if (!(await isEnabled())) {
      return emit(id, { kind: 'deferred', route: 'clipboard', appState: 'closed', matched: false, reason: 'disabled', ms: 0, at: t0 });
    }
    announce({ id, kind: 'deferred', appState: 'closed', at: t0 });
    try {
      const res = await call('POST', '/v1/handoff/claim', {
        publishableKey: config.publishableKey, token, platform: r.platform(), openId: id, at: t0, firstLaunch: isFirstLaunch, ...versions,
      });
      if (shouldRetryReport(res.status)) throw new Error(`HTTP ${res.status}`);
      const json = res.json;
      const matched = json.matched === true;
      if (matched) noteTap(replyClickId(json.clickId), t0);
      return emit(id, {
        kind: 'deferred', route: 'clipboard', appState: 'closed', matched,
        reason: matched ? undefined : json.reason ?? json.error ?? 'no_match',
        ...destination(matched ? json.longUrl : undefined), linkId: json.linkId, ...referral(matched, json.referralCode), ...matchOf(matched, json.match), ms: r.now() - t0, at: t0,
      });
    } catch {
      return emit(id, { kind: 'deferred', route: 'clipboard', appState: 'closed', matched: false, reason: 'network', ms: r.now() - t0, at: t0 });
    }
  }

  // B28: the day 1 / 7 / 30 "came back" note. Marked sent before it goes (a failed write sends nothing),
  // one check at a time; then reported like an open (queued and retried on no answer, 429 or 5xx).
  let returnCheck: Promise<void> | null = null;
  const checkReturn = (): Promise<void> =>
    (returnCheck ??= (async () => {
      const r = await rt();
      if (r.isWeb?.() === true || !(await isEnabled())) return;
      await tapWrite;
      const stored = await storage.getItem(INSTALL_TAP_KEY);
      const now = r.now();
      const note = returnNote(stored, now);
      if (!note) return;
      const tap = JSON.parse(stored!) as { at: number; sent?: unknown };
      const sent = Array.isArray(tap.sent) ? tap.sent.filter((d): d is number => typeof d === 'number') : [];
      await storage.setItem(INSTALL_TAP_KEY, installTapValue(note.clickId, tap.at, [...sent, note.day]));
      if (!(await isEnabled())) return; // switched off meanwhile
      await report({ type: 'return', openId: note.openId, kind: 'return', day: note.day, clickId: note.clickId, platform: r.platform(), at: now, ...versions });
    })().catch(() => undefined).finally(() => {
      returnCheck = null;
    }));

  const markChecked = () => storage.setItem(DEFERRED_FLAG, '1').catch(() => undefined);
  /** The once-per-install check; marked done only once the engine answered (offline → next launch;
   *  switched off meanwhile → when back on). */
  const firstCheck = async () => {
    const e = await runDeferred(true);
    if (e.reason === 'disabled') deferredDue = true;
    else if (e.reason !== 'network') await markChecked();
  };

  return {
    async openStoreSheet(url: string, options: StoreSheetOptions = {}): Promise<StoreSheetResult> {
      try {
        const r = await rt();
        const base = options.opener ?? r.storeSheet ?? {};
        const clip = config.clipboard?.writeText ? (t: string) => config.clipboard!.writeText!(t) : undefined;
        const opener: StoreSheetOpener = { ...base, ...(base.writeClipboard || !clip ? {} : { writeClipboard: clip }) };
        return await runStoreSheet(
          { call, publishableKey: config.publishableKey, platform: r.platform(), device: () => ({ ...r.collectDevice() }), ...deviceClassOf(r) },
          url,
          options,
          opener,
        );
      } catch {
        return { opened: false, method: 'none', reason: 'error' };
      }
    },
    async start() {
      const r = await rt();
      dropStaleTap(r.now());
      unsubs.push(
        r.onAppState((s) => {
          tracker.onState(s, r.now());
          if (s === 'active') {
            void flush();
            void checkReturn();
          }
        }),
        r.onURL((u) => void handleUrl(u, tracker.classify(r.now()))),
      );
      const initial = await r.getInitialURL().catch(() => null);
      // Unreadable storage counts as "already checked": never risk a stale
      // deferred jump on every launch. Write failures are ignored (never throw).
      // B6a: the install time stored with the flag tells a restored backup of another
      // install from this one (then the check runs again).
      let firstLaunch = false;
      if (r.isWeb?.() !== true) {
        const flag = await storage.getItem(DEFERRED_FLAG).catch(() => '1');
        const stored = await storage.getItem(INSTALL_TIME_KEY).catch(() => null);
        const installed = config.installTime ? await config.installTime().catch(() => null) : null;
        const s = firstLaunchState(flag, stored, installed);
        if (s.clearFlag) await storage.setItem(DEFERRED_FLAG, '').catch(() => undefined);
        if (s.storeInstallTime !== null) await storage.setItem(INSTALL_TIME_KEY, s.storeInstallTime).catch(() => undefined);
        firstLaunch = s.firstLaunch;
        // B28: a new install (or a restored backup of another one) starts without an install tap.
        if (firstLaunch) await storage.setItem(INSTALL_TAP_KEY, '').catch(() => undefined);
      }
      isFirstLaunch = firstLaunch;
      // F43-1 (B30): the link the update gate kept, once the app is new enough (within 24 h). Cleared first: one delivery ever.
      if (await isEnabled()) {
        const stored = await storage.getItem(UPDATE_LINK_KEY).catch(() => null);
        const due = pendingUpdateLinkDue(stored, config.appVersion, r.now());
        if (due || (stored && !keptUpdateLink(stored, r.now()))) {
          const cleared = await storage.setItem(UPDATE_LINK_KEY, '').then(() => true, () => false);
          if (due && cleared) await handleUrl(due, 'closed');
        }
      }
      if (initial) {
        // Opened by a link on first launch = the user's intent right now: no
        // deferred check, but this open still counts as the install's first.
        if (firstLaunch) await markChecked();
        await handleUrl(initial, 'closed', firstLaunch);
      } else if (firstLaunch) {
        if (await isEnabled()) await firstCheck();
        else deferredDue = true; // opted out: not marked done, runs when switched back on
      }
      void checkReturn();
      void flush();
    },
    onLink(cb) {
      for (const e of events) safely(cb, e);
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    onLinkStart(cb) {
      startListeners.add(cb);
      return () => startListeners.delete(cb);
    },
    checkDeferred: () => runDeferred(false),
    claimHandoff,
    async reportFingerprint() {
      const r = await rt();
      return (await call('POST', '/v1/debug/fingerprint', {
        publishableKey: config.publishableKey, origin: 'app', ...r.collectDevice(),
      })).json;
    },
    async handlePushOpen(url, options = {}) {
      const r = await rt();
      return handleUrl(url, options.launched ? 'closed' : tracker.classify(r.now()), false, true);
    },
    async compareFingerprint() {
      return (await call('GET', `/v1/debug/fingerprint?publishableKey=${encodeURIComponent(config.publishableKey)}`)).json;
    },
    async trackEvent(name, extra = {}) {
      // B27: the id as it is now, before any await (a setUserId right after this call must not change this event).
      const user = userId;
      const r = await rt();
      if (!(await isEnabled())) return false;
      try {
        await tapWrite;
        const stored = await storage.getItem(TAP_KEY).catch(() => null);
        if (staleTap(stored, r.now())) dropStaleTap(r.now());
        const at = r.now();
        const clickId = eventClickId(stored, at, extra.clickId) ?? undefined;
        // B13a: built once (tap id chosen now), with an eventId so a retry is stored once.
        const event: QueuedEvent = {
          // String(): plain-JS apps pass number order ids; the engine only takes strings.
          type: 'event', at, event: name, platform: r.platform(),
          eventId: extra.eventId != null && extra.eventId !== '' ? String(extra.eventId) : newEventId(at),
          ...(extra.value !== undefined ? { value: extra.value } : {}),
          ...(extra.currency !== undefined ? { currency: extra.currency } : {}),
          ...(extra.linkId !== undefined ? { linkId: extra.linkId } : {}),
          ...(clickId ? { clickId } : {}),
          ...(user ?? {}),
        };
        const status = await sendReport(event);
        if (shouldRetryReport(status)) await enqueue(event);
        else void flush(); // the network works: send anything saved earlier
        return status !== null && status >= 200 && status < 300;
      } catch {
        return false;
      }
    },
    async pendingOpenReports() {
      return serial(async () => (await readQueue()).length);
    },
    flushOpenReports: () => flush(),
    async doctor(options = {}) {
      let platform: 'ios' | 'android' | 'other' = 'other';
      try {
        platform = (await rt()).platform();
      } catch {
        // no phone runtime: key and endpoint checks only
      }
      let file: { status?: number; body?: string } | undefined;
      if (platform !== 'other' && doctorHost(config.endpoint ?? '')) {
        const path = platform === 'android' ? 'assetlinks.json' : 'apple-app-site-association';
        file = await timed(async (signal) => {
          const res = await doFetch(`${base}/.well-known/${path}`, { method: 'GET', signal });
          return { status: res.status, body: await res.text() };
        }).catch(() => ({}));
      }
      const shared = doctorFindings({
        publishableKey: config.publishableKey,
        endpoint: config.endpoint,
        platform: platform === 'ios' ? 'ios' : 'android',
        appId: platform === 'ios' ? options.iosBundleId : options.androidPackage,
        certSha256: options.certSha256,
        file,
      });
      // S7.c (outside the shared vectors: only the React Native and Flutter SDKs take a clipboard from the app).
      // The choice is never stored (founder rule, 10 Oct): doctor knows it only after this launch's first-launch check,
      // i.e. on a fresh install, which is when a developer runs it.
      const paste = platform === 'ios' && pasteSeen ? pasteFinding(config.clipboard) : null;
      const report = paste ? { ok: shared.ok, findings: [...shared.findings, paste] } : shared;
      if ((globalThis as { __DEV__?: boolean }).__DEV__ === true) {
        for (const f of report.findings) console.log(`[Strait doctor] ${f.severity} ${f.id}: ${f.title}${f.fix ? `. Fix: ${f.fix}` : ''}`);
      }
      return report;
    },
    async setEnabled(on) {
      // B33: before going quiet, ask the engine to forget this phone's push token (once, best effort).
      const pushed = !on && enabled !== false ? await storage.getItem(PUSH_TOKEN_KEY).catch(() => null) : null;
      enabled = on;
      if (!on) userId = lastLinkOpen = null;
      if (pushed) {
        const token = (() => { try { return (JSON.parse(pushed) as { token?: unknown }).token; } catch { return undefined; } })();
        const platform = typeof token === 'string' && token ? (await rt()).platform() : 'other';
        if (platform !== 'other') {
          await call('POST', '/v1/push-token', { publishableKey: config.publishableKey, platform, token, forget: true }, true).catch(() => undefined);
        }
        await storage.setItem(PUSH_TOKEN_KEY, '').catch(() => undefined);
      }
      await storage.setItem(ENABLED_KEY, on ? '1' : '0').catch(() => undefined);
      if (!on) {
        // Opting out also deletes what was saved to send later.
        await serial(() => writeQueue([]));
        setTap('');
        // B28: an install that opted out never sends a "came back" note again.
        tapWrite = tapWrite.then(() => storage.setItem(INSTALL_TAP_KEY, '')).catch(() => undefined);
        updateLinkWrite = updateLinkWrite.then(() => storage.setItem(UPDATE_LINK_KEY, '')).catch(() => undefined);
        await Promise.all([tapWrite, updateLinkWrite]);
        return;
      }
      if (deferredDue) {
        deferredDue = false;
        await firstCheck();
      }
      void flush();
    },
    isEnabled,
    async screenShown(name) {
      try {
        const r = await rt();
        if (r.isWeb?.() === true || !(await isEnabled())) return;
        const now = r.now();
        const note = screenNote(name, lastLinkOpen, now);
        if (!note) return;
        lastLinkOpen = null; // one note per open
        // R1 (ADR 0013): its open still being sent: wait for the answer (or for it to be queued).
        for (let p; (p = inflight.get(note.openId)); ) await p.catch(() => undefined);
        if (!(await isEnabled())) return;
        const rep: ScreenReport = { type: 'screen', openId: note.openId, kind: 'screen', screen: note.screen, platform: r.platform(), at: now, ...versions };
        // R1: its open still queued (offline): queue the note behind it instead of sending it ahead.
        const queued = await serial(async () => {
          const q = await readQueue();
          if (!q.some((x) => isOpenOf(x, rep.openId))) return false;
          if (await isEnabled()) await writeQueue(pruneOpenQueue([...q, rep], now));
          return true;
        });
        if (!queued) await report(rep);
      } catch {
        // never throws
      }
    },
    setUserId(id) {
      const field = enabled === false ? null : userIdField(id);
      userId = field;
      // The switch not read yet (setUserId before start): drop it if the stored switch says off.
      if (field && enabled === undefined) void isEnabled().then((on) => { if (!on && userId === field) userId = null; });
    },
    async setPushToken(token) {
      if (typeof token !== 'string' || !token.trim() || !(await isEnabled())) return;
      token = token.trim();
      const r = await rt();
      const platform = r.platform();
      if (platform === 'other') return;
      const now = r.now();
      const due = pushTokenDue(await storage.getItem(PUSH_TOKEN_KEY).catch(() => null), token, now);
      if (!due.send) return;
      const clickId = installTapClickId(await storage.getItem(INSTALL_TAP_KEY).catch(() => null));
      const res = await call('POST', '/v1/push-token', {
        publishableKey: config.publishableKey, platform, token, ...(due.previousToken ? { previousToken: due.previousToken } : {}),
        ...(clickId ? { clickId } : {}), ...versions,
      }).catch(() => null);
      // Kept only after the engine took it (and only while still opted in); a failure retries at the next call.
      if (res?.ok && enabled !== false) await storage.setItem(PUSH_TOKEN_KEY, pushTokenValue(token, now)).catch(() => undefined);
    },
    stop() {
      for (const u of unsubs.splice(0)) u();
    },
  };
}

/**
 * Wrap `react-native-play-install-referrer` for `installReferrer`:
 *   import { PlayInstallReferrer } from 'react-native-play-install-referrer';
 *   createStrait({ …, installReferrer: fromPlayInstallReferrer(PlayInstallReferrer) })
 */
export function fromPlayInstallReferrer(mod: {
  // 2.x types installReferrer as string | null, 1.x as string.
  getInstallReferrerInfo(cb: (info: { installReferrer?: string | null } | null, error: unknown) => void): void;
}): () => Promise<string | null> {
  return () =>
    new Promise((resolve) => {
      try {
        mod.getInstallReferrerInfo((info, error) => resolve(error ? null : info?.installReferrer ?? null));
      } catch {
        resolve(null);
      }
    });
}

/** Adapters that only see public.url items (fromExpoClipboard), for doctor()'s S7.c warning. */
const BLIND = new WeakSet<ClipboardAccess>();

/** S7.c: what doctor() says about the clipboard when the workspace turned Paste handoff on. */
function pasteFinding(clip: ClipboardAccess | undefined): DoctorFinding | null {
  if (!clip) {
    return {
      id: 'paste.no_adapter', severity: 'warn', title: 'Paste handoff is on, but this app passes no clipboard',
      fix: "Add clipboard: fromRNClipboard(Clipboard) to createStrait (import Clipboard from '@react-native-clipboard/clipboard'). Without it, iPhone installs skip the paste step.",
    };
  }
  if (BLIND.has(clip)) {
    return {
      id: 'paste.adapter_blind', severity: 'warn', title: "This clipboard can't see a link copied as text",
      fix: "expo-clipboard's hasUrlAsync is false for the handoff link the tap page copies. Use fromRNClipboard(Clipboard) from '@react-native-clipboard/clipboard' (works in Expo development builds).",
    };
  }
  return null;
}

/**
 * Wrap `@react-native-clipboard/clipboard` for `clipboard` (contract B19; the one to use, SDK-25):
 *   import Clipboard from '@react-native-clipboard/clipboard';
 *   createStrait({ …, clipboard: fromRNClipboard(Clipboard) })
 * `hasWebURL` is iOS's detectPatterns(.probableWebURL): it sees a link copied as plain text (what the tap page
 * copies), with no paste prompt. Before iOS 14 it answers nothing, and `hasURL` (hasURLs) is the fallback.
 */
export function fromRNClipboard(mod: {
  hasWebURL?(): Promise<boolean> | undefined;
  hasURL?(): Promise<boolean> | undefined;
  getString(): Promise<string>;
  setString?(text: string): void;
}): ClipboardAccess {
  return {
    hasProbableWebUrl: async () => {
      const web = mod.hasWebURL ? await mod.hasWebURL() : undefined;
      if (typeof web === 'boolean') return web;
      return (mod.hasURL ? await mod.hasURL() : undefined) === true;
    },
    readText: async () => (await mod.getString()) || null,
    ...(mod.setString ? { writeText: async (t: string) => void mod.setString!(t) } : {}),
  };
}

/**
 * @deprecated for Paste handoff: expo-clipboard's `hasUrlAsync` is iOS's hasURLs, which is false for a link
 * copied as plain text, and the tap page copies the handoff link as text, so the paste step never finds it
 * (measured on the iOS 26.5 simulator, 10 Dec 2026). Use fromRNClipboard. doctor() warns (paste.adapter_blind).
 *
 * Wrap `expo-clipboard` for `clipboard` (contract B19):
 *   import * as Clipboard from 'expo-clipboard';
 *   createStrait({ …, clipboard: fromExpoClipboard(Clipboard) })
 * `hasUrlAsync` uses iOS's hasURLs (no prompt); `getStringAsync` shows the paste prompt.
 */
export function fromExpoClipboard(mod: {
  hasUrlAsync(): Promise<boolean>;
  getStringAsync(): Promise<string>;
  setStringAsync?(text: string): Promise<unknown>;
}): ClipboardAccess {
  const clip: ClipboardAccess = {
    hasProbableWebUrl: () => mod.hasUrlAsync(),
    readText: async () => (await mod.getStringAsync()) || null,
    ...(mod.setStringAsync ? { writeText: async (t: string) => void (await mod.setStringAsync!(t)) } : {}),
  };
  BLIND.add(clip);
  return clip;
}

function destination(url: string | undefined): Pick<LinkEvent, 'url' | 'path' | 'params'> {
  if (!url) return {};
  const p = splitUrl(url);
  return p ? { url, path: p.path, params: p.params } : { url };
}

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) };
}
