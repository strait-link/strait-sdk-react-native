/**
 * Pure, platform-free link logic. Every Strait SDK implements these exactly;
 * shared-spec/conformance-vectors.json is the cross-language contract
 * (see shared-spec/SDK-CONTRACT.md).
 */

/** How the app received a link. */
export type LinkRoute = 'app_link' | 'custom_scheme' | 'install_referrer' | 'fingerprint' | 'clipboard';
/** What the app was doing when the link arrived. */
export type AppStateAtLink = 'closed' | 'background' | 'foreground';

/**
 * Screen width as a browser reports it (`screen.width`). Chrome rounds
 * fractional logical widths UP (1080 px at 2.625 = 411.43 → 412). Matching
 * needs the app and the browser at the tap to agree.
 */
export function browserScreenWidth(logicalWidth: number): number {
  return Math.ceil(logicalWidth - 0.001);
}

/**
 * The `screenWidth` device field (contract B17): the screen's SHORTER side, as a
 * browser reports it. Safari's `screen.width` at the tap is the portrait width
 * whatever the orientation, so an app first launched in landscape (844×390)
 * still reports 390.
 */
export function portraitScreenWidth(logicalWidth: number, logicalHeight: number): number {
  return browserScreenWidth(Math.min(logicalWidth, logicalHeight));
}

/** What the app runs on, sent as `deviceClass` with open reports and the store sheet (contract B14). */
export type DeviceClass = 'phone' | 'tablet';

/**
 * `deviceClass` from the screen's shorter side in logical px / dp (contract B14):
 * Android's smallest-width rule, `tablet` from 600 (sw600dp), else `phone`;
 * undefined when the size is unknown (0, negative, not a number). iOS SDKs use
 * the device model instead (an iPad is a tablet whatever its window size).
 */
export function deviceClassForSize(shortestSide: number): DeviceClass | undefined {
  if (!Number.isFinite(shortestSide) || shortestSide <= 0) return undefined;
  return shortestSide >= 600 ? 'tablet' : 'phone';
}

export interface SplitUrl {
  scheme: string;
  host: string;
  path: string;
  params: Record<string, string>;
}

/**
 * Split a URL without relying on platform URL classes (React Native's global
 * URL doesn't implement host/pathname/searchParams). Scheme and host are
 * lower-cased; '+' and %-escapes in the query are decoded; fragment dropped.
 */
export function splitUrl(u: string): SplitUrl | null {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?/i.exec(u.trim());
  if (!m) return null;
  const params: Record<string, string> = {};
  for (const pair of (m[4] ?? '').split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = i < 0 ? pair : pair.slice(0, i);
    const v = i < 0 ? '' : pair.slice(i + 1);
    params[decode(k)] = decode(v);
  }
  return { scheme: m[1]!.toLowerCase(), host: m[2]!.toLowerCase(), path: m[3] || '/', params };
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/**
 * The hosts that serve this app's short links: the endpoint's host plus any
 * configured link domains, given either as URLs ("https://go.hilltop.example") or
 * bare hosts ("go.hilltop.example"). Lower-cased, de-duplicated, order kept;
 * anything else (blank, paths, spaces) is ignored.
 */
export function normalizeLinkHosts(endpoint: string, linkHosts: string[] = []): string[] {
  const out: string[] = [];
  for (const h of [endpoint, ...linkHosts]) {
    const host = splitUrl(h)?.host ?? (/^[a-z0-9.-]+(:\d+)?$/i.test(h.trim()) ? h.trim().toLowerCase() : null);
    if (host && !out.includes(host)) out.push(host);
  }
  return out;
}

/** The strait_link id inside a Play Install Referrer string, or null. */
export function parseStraitLink(referrer: string | null | undefined): string | null {
  return referrerParam(referrer, 'strait_link');
}

/**
 * The tap id (strait_click) inside a Play Install Referrer string, or null.
 * Joins the install to the exact tap that sent the user to the store.
 */
export function parseStraitClick(referrer: string | null | undefined): string | null {
  const v = referrerParam(referrer, 'strait_click');
  return v && CLICK_ID.test(v) ? v : null;
}

function referrerParam(referrer: string | null | undefined, key: string): string | null {
  if (!referrer) return null;
  for (const pair of referrer.split('&')) {
    const i = pair.indexOf('=');
    if (i < 0 || pair.slice(0, i) !== key) continue;
    const v = decode(pair.slice(i + 1));
    return v || null;
  }
  return null;
}

/** A tap id as Strait issues it (uuid); anything else is ignored. */
const CLICK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Remove every `strait_click` parameter from a URL's query, keeping the rest
 * of the URL byte-for-byte (fragment included). Returns the cleaned URL and
 * the tap id (null when absent or malformed). The app never sees the tap id.
 */
export function takeClickId(raw: string): { url: string; clickId: string | null } {
  const s = raw.trim();
  const hash = s.indexOf('#');
  const beforeHash = hash < 0 ? s : s.slice(0, hash);
  const frag = hash < 0 ? '' : s.slice(hash);
  const q = beforeHash.indexOf('?');
  if (q < 0) return { url: s, clickId: null };
  let clickId: string | null = null;
  const kept = beforeHash
    .slice(q + 1)
    .split('&')
    .filter((pair) => {
      const i = pair.indexOf('=');
      if (decode(i < 0 ? pair : pair.slice(0, i)) !== 'strait_click') return true;
      const v = decode(i < 0 ? '' : pair.slice(i + 1));
      if (CLICK_ID.test(v)) clickId = v.toLowerCase();
      return false;
    });
  const query = kept.join('&');
  return { url: beforeHash.slice(0, q) + (query ? `?${query}` : '') + frag, clickId };
}

export type ClassifiedUrl =
  | { route: 'app_link'; needsResolve: true }
  | {
      route: 'app_link' | 'custom_scheme';
      needsResolve: false;
      url: string;
      path: string;
      params: Record<string, string>;
      /** Tap id from a Strait hand-off (removed from url/params), else null. */
      clickId: string | null;
    }
  | null;

/**
 * The deep link inside an old Firebase Dynamic Links long link (contract B22):
 * `https://<x>.page.link/?link=<url>&apn=…` → `<url>`. Only on a `*.page.link`
 * host, only at the root path, only when `link` is an absolute http(s) URL with
 * a host. Anything else → null (a page.link short link is resolved by the engine).
 */
export function pageLinkLongLink(p: SplitUrl): string | null {
  if (!p.host.endsWith('.page.link') || (p.path !== '/' && p.path !== '')) return null;
  const link = p.params['link'];
  if (!link) return null;
  const inner = splitUrl(link);
  if (!inner || (inner.scheme !== 'https' && inner.scheme !== 'http') || !inner.host) return null;
  return link.trim();
}

/**
 * What a URL handed to the app means:
 * - https on a Strait link host → a short link; ask /v1/resolve for the destination.
 *   Except an FDL long link on a `*.page.link` link host (B22): its `link=` value
 *   IS the destination, read on the device with no network call.
 * - other https (a verified link on the customer's own site) → it IS the destination.
 * - yourapp://host/path (browser hand-off) → destination https://host/path.
 * A `strait_click` tap id is removed from the destination and returned apart.
 * Returns null for anything that isn't a URL.
 */
export function classifyUrl(raw: string, linkHosts: string[]): ClassifiedUrl {
  const p0 = splitUrl(raw);
  if (!p0) return null;
  const isWeb = p0.scheme === 'https' || p0.scheme === 'http';
  if (isWeb && linkHosts.map((h) => h.toLowerCase()).includes(p0.host)) {
    const long = pageLinkLongLink(p0);
    if (long) {
      const inner = classifyUrl(long, []);
      if (inner && !inner.needsResolve) return { ...inner, route: 'app_link' };
    }
    return { route: 'app_link', needsResolve: true };
  }
  const { url: clean, clickId } = takeClickId(raw);
  const p = splitUrl(clean)!;
  const url = isWeb ? clean : clean.replace(/^[a-z][a-z0-9+.-]*:\/\//i, 'https://');
  return { route: isWeb ? 'app_link' : 'custom_scheme', needsResolve: false, url, path: p.path, params: p.params, clickId };
}

/** Open reports waiting to be sent are kept at most this long… */
export const OPEN_QUEUE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** …and at most this many (oldest dropped first). */
export const OPEN_QUEUE_MAX = 100;

/**
 * Prune a pending-report queue: drop reports older than OPEN_QUEUE_MAX_AGE_MS
 * (by their `at`), then keep the newest OPEN_QUEUE_MAX. Order is kept.
 */
export function pruneOpenQueue<T extends { at: number }>(queue: T[], now: number): T[] {
  return queue.filter((r) => now - r.at <= OPEN_QUEUE_MAX_AGE_MS).slice(-OPEN_QUEUE_MAX);
}

/**
 * Conversion events carry the tap id of the most recent attributed link open
 * for this long (contract B15).
 */
export const ATTRIBUTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Storage value for the remembered tap (key `strait.lastTap`): `{"clickId":…,"at":<epoch ms>}`. */
export function rememberTap(clickId: string, at: number): string {
  return JSON.stringify({ clickId: clickId.toLowerCase(), at });
}

/**
 * The `clickId` a conversion event sends (contract B15): an explicit non-empty
 * `explicit` wins; otherwise the remembered tap (`stored`, see `rememberTap`)
 * when it is a valid tap id opened at most ATTRIBUTION_WINDOW_MS before `now`
 * (and not after it). Anything unreadable means no tap.
 */
export function eventClickId(stored: string | null | undefined, now: number, explicit?: string | null): string | null {
  if (typeof explicit === 'string' && explicit !== '') return explicit;
  if (!stored) return null;
  let tap: unknown;
  try {
    tap = JSON.parse(stored);
  } catch {
    return null;
  }
  const { clickId, at } = (tap ?? {}) as { clickId?: unknown; at?: unknown };
  if (typeof clickId !== 'string' || !CLICK_ID.test(clickId)) return null;
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  const age = now - at;
  return age >= 0 && age <= ATTRIBUTION_WINDOW_MS ? clickId.toLowerCase() : null;
}

/** B28: the days after the install that send a "came back" note, and a day in ms. */
export const RETURN_DAYS = [1, 7, 30] as const;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Storage value for the install's tap (key `strait.installTap`, B28): `{"clickId":…,"at":<epoch ms>,"sent":[…]}`. */
export function installTapValue(clickId: string, at: number, sent: number[] = []): string {
  return JSON.stringify({ clickId: clickId.toLowerCase(), at, sent });
}

/**
 * The "came back" note due now (contract B28), or null: the install tap (`stored`, see
 * `installTapValue`) is readable, `day` = whole days since the install open is 1, 7 or 30, and
 * that day was not sent yet. At most three per install, ever.
 */
export function returnNote(stored: string | null | undefined, now: number): { day: number; clickId: string; openId: string } | null {
  if (!stored) return null;
  let tap: unknown;
  try {
    tap = JSON.parse(stored);
  } catch {
    return null;
  }
  const { clickId, at, sent } = (tap ?? {}) as { clickId?: unknown; at?: unknown; sent?: unknown };
  if (typeof clickId !== 'string' || !CLICK_ID.test(clickId)) return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || now < at) return null;
  const day = Math.floor((now - at) / DAY_MS);
  if (!(RETURN_DAYS as readonly number[]).includes(day)) return null;
  if (Array.isArray(sent) && sent.some((d) => d === day)) return null;
  const id = clickId.toLowerCase();
  return { day, clickId: id, openId: `r${day}-${id}` };
}

/** B29: how long after a link open the app can confirm the screen it opened. */
export const SCREEN_WINDOW_MS = 30_000;
const SCREEN_NAME = /^[A-Za-z0-9_.:/-]{1,64}$/;

/**
 * The screen note for the last link open (contract B29), or null: `name` matches the strict
 * pattern exactly (no trimming), `last` has a non-empty `openId` and a finite `at`, and
 * `now` is 0 to SCREEN_WINDOW_MS after it.
 */
export function screenNote(name: string, last: { openId: string; at: number } | null | undefined, now: number): { openId: string; screen: string } | null {
  if (typeof name !== 'string' || !SCREEN_NAME.test(name) || !last) return null;
  const { openId, at } = last as { openId?: unknown; at?: unknown };
  if (typeof openId !== 'string' || openId === '' || typeof at !== 'number' || !Number.isFinite(at)) return null;
  const age = now - at;
  return age >= 0 && age <= SCREEN_WINDOW_MS ? { openId, screen: name } : null;
}

/**
 * True when the remembered tap (`stored`, see `rememberTap`) is set but can no
 * longer be used: unreadable, malformed, or opened more than
 * ATTRIBUTION_WINDOW_MS before `now` (or after it). The SDK then deletes it
 * instead of keeping it on the device (contract B18).
 */
export function staleTap(stored: string | null | undefined, now: number): boolean {
  return !!stored && eventClickId(stored, now) === null;
}

/**
 * The URL an SDK reports to the engine (`/v1/open`, `/v1/resolve`) or saves in
 * the open queue (contract B18): the query string and fragment are removed,
 * except the first `utm_source` pair, kept byte for byte, because the engine
 * reads it for channel attribution. The engine keeps nothing else from the
 * query: it stores host + path only. Mirrors the engine's query reading: the
 * query is what sits before any '#', between the first and second '?'.
 */
export function reportUrl(url: string): string {
  const noFragment = url.split('#')[0]!;
  const q = noFragment.indexOf('?');
  if (q < 0) return noFragment;
  const base = noFragment.slice(0, q);
  for (const pair of noFragment.slice(q + 1).split('?')[0]!.split('&')) {
    const eq = pair.indexOf('=');
    if ((eq >= 0 ? pair.slice(0, eq) : pair) === 'utm_source') return `${base}?${pair}`;
  }
  return base;
}

/**
 * The tap id to remember after an attributed open the engine answered
 * (contract B16): the reply's `clickId` when it is a valid tap id
 * (lower-cased); else `fallback` when valid (a tap id the SDK already knew,
 * e.g. the Play referrer's — so an older engine that returns none keeps B15);
 * else null, which forgets the remembered tap (the newer touch wins).
 */
export function replyClickId(reply: unknown, fallback?: string | null): string | null {
  if (typeof reply === 'string' && CLICK_ID.test(reply)) return reply.toLowerCase();
  if (typeof fallback === 'string' && CLICK_ID.test(fallback)) return fallback.toLowerCase();
  return null;
}

/** A referral code as the engine accepts it: 1–64 letters, digits, - or _ (contract B21, proposal). */
const REFERRAL_CODE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The referral code in a matched deferred reply (`/v1/referrer`, `/v1/match`,
 * `/v1/handoff/claim`), or null (contract B21, proposal). Only a valid code
 * counts, kept exactly as sent (codes are case-sensitive); anything else, or
 * an engine that sends no `referralCode`, gives null.
 */
export function replyReferralCode(reply: unknown): string | null {
  return typeof reply === 'string' && REFERRAL_CODE.test(reply) ? reply : null;
}

/**
 * How the engine matched a deferred link and how sure it is (engine ADR 0081):
 * install_referrer and clipboard are exact; fingerprint is probable (high is
 * reserved for the scored iPhone matcher); test = test mode.
 */
export interface MatchInfo {
  /** New values may be added by the engine later. */
  method: 'install_referrer' | 'clipboard' | 'fingerprint' | 'test' | (string & {});
  confidence: 'exact' | 'high' | 'probable' | (string & {});
}

/** The reply's `match`, as sent, when it has a string method and confidence; else null. */
export function replyMatch(reply: unknown): MatchInfo | null {
  const m = reply as { method?: unknown; confidence?: unknown } | null | undefined;
  return m && typeof m.method === 'string' && typeof m.confidence === 'string'
    ? ({ method: m.method, confidence: m.confidence } as MatchInfo)
    : null;
}

/** A clipboard-boost handoff token as the tap page mints it: 128 random bits, base64url (contract B19). */
const HANDOFF_TOKEN = /^[A-Za-z0-9_-]{22}$/;

/**
 * The handoff token inside text read from the clipboard (contract B19), or
 * null. Only a Strait handoff link counts: `https://<link host>/h/<token>`,
 * where the host is one of this app's link hosts (`normalizeLinkHosts`), the
 * path is exactly `/h/<22 base64url chars>` (one trailing slash allowed), and
 * the whole text (trimmed) is that one URL. A query or fragment after it is
 * ignored. Anything else, including http, another host, a look-alike host or
 * user info, gives null, and the SDK then sends nothing about the clipboard.
 */
export function parseHandoffUrl(text: string | null | undefined, linkHosts: string[]): string | null {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (!s || s.length > 2048) return null;
  // Scheme and host compare case-insensitively; the path '/h/' and the token are case-sensitive.
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#\s]+)\/h\/([^/?#\s]*)\/?(?:[?#]\S*)?$/.exec(s);
  if (!m || m[1]!.toLowerCase() !== 'https') return null;
  const host = m[2]!.toLowerCase();
  if (!linkHosts.some((h) => h.toLowerCase() === host)) return null;
  return HANDOFF_TOKEN.test(m[3]!) ? m[3]! : null;
}

/** Whether a failed report should be kept for retry: no answer, 429 or 5xx. */
export function shouldRetryReport(status: number | null): boolean {
  return status === null || status === 429 || status >= 500;
}

/** C1 backoff: the first hold after a 429/5xx is 15-30 s; each one in a row doubles it, up to RETRY_MAX_MS. */
export const RETRY_BASE_MS = 30_000;
/** C1 backoff: never hold the queue longer than 1 hour (Retry-After included). */
export const RETRY_MAX_MS = 3_600_000;

/**
 * How long to hold the open/event queue after the `failures`-th 429/5xx answer in a row (contract B14, C1).
 * Exponential with equal jitter: step = min(RETRY_MAX_MS, RETRY_BASE_MS × 2^(failures−1)), wait
 * floor(step/2 + random × step/2), so phones that failed together spread out. A Retry-After in whole
 * seconds (1-9 ASCII digits, spaces trimmed; an HTTP date or anything else is ignored) is a floor. The
 * result never exceeds RETRY_MAX_MS. `random` is in [0, 1] (the platform's random number).
 */
export function retryDelayMs(failures: number, retryAfter: string | null | undefined, random: number): number {
  const n = Math.min(Math.max(Math.floor(failures) || 1, 1), 17);
  const half = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (n - 1)) / 2;
  const r = Math.min(Math.max(random || 0, 0), 1);
  const backoff = Math.floor(half + r * half);
  const m = typeof retryAfter === 'string' ? /^[0-9]{1,9}$/.exec(retryAfter.trim()) : null;
  const server = m ? Math.min(Number(m[0]), RETRY_MAX_MS / 1000) * 1000 : 0;
  return Math.min(RETRY_MAX_MS, Math.max(backoff, server));
}

/** A unique id for one link open (the engine de-duplicates retries by it). */
export function newOpenId(now: number, random: () => number = Math.random): string {
  let r = '';
  for (let i = 0; i < 12; i++) r += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(random() * 36)];
  return `o_${now.toString(36)}_${r}`;
}

/**
 * A unique id for one conversion event when the app gives none (contract B13a): the engine
 * stores an eventId once, so a retried send is never counted twice. Same shape as newOpenId.
 */
export function newEventId(now: number, random: () => number = Math.random): string {
  return `e${newOpenId(now, random).slice(1)}`;
}

/** What start() does with the once-per-install flag (contract B6a, shared-spec ADR 0003). */
export interface FirstLaunchState {
  /** Run the once-per-install deferred check / count this launch as the install's first. */
  firstLaunch: boolean;
  /** Set `strait.deferredChecked` to '' first: the storage came back from another install. */
  clearFlag: boolean;
  /** Then write this to `strait.installTime` (null = leave it). */
  storeInstallTime: string | null;
}

/**
 * B6a: storage restored from a backup of another install (Android Auto Backup, a restored
 * phone) brings back `strait.deferredChecked`. The app's install time, stored next to it,
 * tells: a different stored time = a new install, so the check runs again. No stored time
 * (an app updated from an older SDK) = adopt it, never a new install. Unknown install time
 * (null, 0, negative, not finite) = the B6 rule alone.
 */
export function firstLaunchState(flag: string | null | undefined, storedInstallTime: string | null | undefined, installTime: number | null | undefined): FirstLaunchState {
  const t = typeof installTime === 'number' && Number.isFinite(installTime) && installTime >= 1 ? String(Math.trunc(installTime)) : null;
  const stored = storedInstallTime || null;
  if (flag !== '1') return { firstLaunch: true, clearFlag: false, storeInstallTime: t !== null && t !== stored ? t : null };
  if (t === null || t === stored) return { firstLaunch: false, clearFlag: false, storeInstallTime: null };
  if (stored === null) return { firstLaunch: false, clearFlag: false, storeInstallTime: t };
  return { firstLaunch: true, clearFlag: true, storeInstallTime: t };
}

/** A link arriving this soon after the app came back to the front came "from background". */
export const RESUME_WINDOW_MS = 2000;
/** Pauses shorter than this are Android delivering the link, not the user leaving. */
export const TRANSIENT_PAUSE_MS = 1000;

/**
 * Tracks app lifecycle to label a link delivered while the app is running.
 * Android wraps link delivery in a brief pause/resume, and the link can arrive
 * before or after the resume: a pause under TRANSIENT_PAUSE_MS is that
 * delivery (app was on screen); a longer one means the user had left.
 */
export class AppStateTracker {
  private state: 'active' | 'background' | 'inactive' = 'active';
  private backgroundAt = Number.NEGATIVE_INFINITY;
  private resumeAt = Number.NEGATIVE_INFINITY;
  private backgroundFor = 0;

  onState(s: 'active' | 'background' | 'inactive', now: number): void {
    if (s !== 'active' && this.state === 'active') this.backgroundAt = now;
    if (s === 'active' && this.state !== 'active') {
      this.resumeAt = now;
      this.backgroundFor = now - this.backgroundAt;
    }
    this.state = s;
  }

  /** Label for a link delivered (while running) at `now`. */
  classify(now: number): 'background' | 'foreground' {
    let away: number | null = null;
    if (this.state !== 'active') away = now - this.backgroundAt;
    else if (now - this.resumeAt <= RESUME_WINDOW_MS) away = this.backgroundFor;
    return away !== null && away >= TRANSIENT_PAUSE_MS ? 'background' : 'foreground';
  }
}

/** This SDK's version, sent as `sdkVersion` = `react-native/<it>` (td2-23, B25). Equals package.json (test/app-version.test.ts). */
export const SDK_VERSION = '0.11.8';

/** A version string as the engine keeps it: trimmed, at most 64 printable ASCII characters; else undefined (not sent). */
export function cleanVersion(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().slice(0, 64).trim();
  return /^[\x20-\x7e]+$/.test(s) ? s : undefined;
}

/**
 * The fields every call that records an open or install carries (td2-23, engine ADR 0086): the app's version
 * when the app passed one, and this SDK's. Never on /v1/lookup or /v1/event.
 */
export function versionFields(appVersion: unknown): { appVersion?: string; sdkVersion: string } {
  const app = cleanVersion(appVersion);
  // B25 (shared-spec ADR 0007): the SDK names itself, so the engine can tell it from Swift/Android with the same number.
  const sdkVersion = `react-native/${SDK_VERSION}`;
  return app ? { appVersion: app, sdkVersion } : { sdkVersion };
}

/** The longest Play install referrer the engine reads (engine ADR 0106); a longer one is not sent. */
export const INSTALL_REFERRER_MAX = 4096;

/**
 * B26: the raw Google Play install referrer as sent in `installReferrer` on the calls that record the install
 * (`/v1/referrer`, `/v1/match`): the string itself when 1..4096 characters, else null (not sent). The engine keeps
 * only its utm_source / medium / campaign / term / content; gclid and the rest are dropped there.
 */
export function installReferrerField(referrer: unknown): string | null {
  return typeof referrer === 'string' && referrer.length > 0 && referrer.length <= INSTALL_REFERRER_MAX ? referrer : null;
}

/** The longest user id the SDK sends (after trimming); a longer one is not sent (engine ADR 0110). */
export const USER_ID_MAX = 128;

/**
 * B27 v16 (shared-spec ADR 0011): lower case per code point, no context, no language, so every runtime agrees:
 * `İ` → `i̇` (i + U+0307) and `Σ` → `σ` first (runtimes disagree on both: final sigma, one-char case APIs).
 */
function lowerEmail(s: string): string {
  return s.replace(/\u0130/g, 'i\u0307').replace(/\u03a3/g, '\u03c3').toLowerCase();
}

/**
 * B27 (shared-spec ADR 0009, ADR 0010): what `setUserId(id)` sends with later events, or null (nothing sent).
 * Trimmed; empty, longer than USER_ID_MAX or holding a control character = null. An email (any `@`, `＠` or `﹫`)
 * is sent as the SHA-256 hex of `lowerEmail` of it, a phone number (`phoneNumberForm`) as the SHA-256 hex of its
 * canonical form: `userIdHashed: true`, the raw value never leaves the device.
 */
export function userIdField(id: unknown): { userId: string; userIdHashed: boolean } | null {
  if (typeof id !== 'string') return null;
  const t = id.trim();
  if (!t || t.length > USER_ID_MAX) return null;
  if (/[@\uff20\ufe6b]/.test(t)) return { userId: sha256Hex(lowerEmail(t)), userIdHashed: true };
  const phone = phoneNumberForm(t);
  if (phone) return { userId: sha256Hex(phone), userIdHashed: true };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(t)) return null;
  return { userId: t, userIdHashed: false };
}

/** The zero of each run of ten decimal digits B27 reads: ASCII, Arabic-Indic, Eastern Arabic-Indic, Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, full-width. */
const DIGIT_ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xff10];

/** Characters a written phone number may hold between its digits (B27 v15): spaces, dashes (incl. Japanese ー), dots, brackets, slashes, invisible marks. */
function isPhoneSeparator(c: number): boolean {
  return c === 0x20 || c === 0x28 || c === 0x29 || c === 0x2d || c === 0x2e || c === 0x2f || c === 0xa0 ||
    (c >= 0x2000 && c <= 0x2015) || (c >= 0x202a && c <= 0x202f) || c === 0x205f || c === 0x2060 || (c >= 0x2066 && c <= 0x2069) ||
    c === 0xad || c === 0x61c || c === 0x30fc || c === 0xff70 || c === 0x2212 || c === 0x3000 || c === 0xfeff || c === 0xff08 || c === 0xff09 || (c >= 0xff0d && c <= 0xff0f);
}

/**
 * B27 v15 (shared-spec ADR 0010): the canonical form of a phone number, or null when `t` is not one. After an
 * optional `tel:` (any ASCII case), `t` may hold only decimal digits (any `DIGIT_ZEROS` run), separators and one
 * `+` / `＋` before the first digit, with 8-15 digits (8-17 when they start with the international `00` and there
 * is no `+`). Form: `+` and the digits when written with `+`; `+` and the digits after `00`; else the digits (ASCII).
 */
export function phoneNumberForm(t: string): string | null {
  const s = /^tel:/i.test(t) ? t.slice(4) : t;
  let plus = false;
  let digits = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const zero = DIGIT_ZEROS.find((z) => c >= z && c <= z + 9);
    if (zero !== undefined) digits += String(c - zero);
    else if ((c === 0x2b || c === 0xff0b) && !plus && !digits) plus = true;
    else if (!isPhoneSeparator(c)) return null;
  }
  const zeroZero = !plus && digits.startsWith('00');
  if (digits.length < 8 || digits.length > (zeroZero ? 17 : 15)) return null;
  return plus ? `+${digits}` : zeroZero ? `+${digits.slice(2)}` : digits;
}

/** SHA-256 of the UTF-8 bytes of `s`, lower-case hex (FIPS 180-4; no crypto API in Hermes). */
export function sha256Hex(s: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    } else if (c >= 0xd800 && c < 0xe000) c = 0xfffd; // lone surrogate: U+FFFD, as TextEncoder does
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 255);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array<number>(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < bytes.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (bytes[o + 4 * i]! << 24) | (bytes[o + 4 * i + 1]! << 16) | (bytes[o + 4 * i + 2]! << 8) | bytes[o + 4 * i + 3]!;
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, k] = h as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => (h[i] = (h[i]! + v) | 0));
  }
  return h.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

/** B33: storage value of the last push token sent (key `strait.pushToken`). */
export function pushTokenValue(token: string, at: number): string {
  return JSON.stringify({ token, at });
}

/**
 * B33: whether `token` should be sent now, and the token it replaces. Sent when it differs from the last one
 * sent, or that send is 24 hours old or more (at most one request a day keeps the engine's "last seen" fresh).
 */
export function pushTokenDue(stored: string | null | undefined, token: string, now: number): { send: boolean; previousToken?: string } {
  let last: { token?: unknown; at?: unknown } | null = null;
  try {
    last = stored ? (JSON.parse(stored) as { token?: unknown; at?: unknown }) : null;
  } catch {
    last = null;
  }
  const lastToken = typeof last?.token === 'string' && last.token ? last.token : undefined;
  const at = typeof last?.at === 'number' && Number.isFinite(last.at) ? last.at : undefined;
  if (lastToken !== token) return { send: true, ...(lastToken ? { previousToken: lastToken } : {}) };
  return { send: at === undefined || now < at || now - at >= DAY_MS };
}

/** B33: the data key of the engine's daily silent push (uninstall tracking). */
export const UNINSTALL_CHECK_KEY = 'strait_uninstall_check';

/** B33: true for the daily uninstall-check silent message: the app shows nothing for it. */
export function isUninstallCheck(data: Record<string, unknown> | null | undefined): boolean {
  return !!data && typeof data === 'object' && Object.prototype.hasOwnProperty.call(data, UNINSTALL_CHECK_KEY);
}

/** B33: the install tap's id from `strait.installTap` (B28), or undefined. */
export function installTapClickId(stored: string | null | undefined): string | undefined {
  try {
    const id = stored ? (JSON.parse(stored) as { clickId?: unknown }).clickId : undefined;
    return typeof id === 'string' && CLICK_ID.test(id) ? id.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

// ── J15: "please update the app" (engine ADR 0240) ─────────────────────────

/** The leading numeric part of a version (`3.10.1-beta` → [3, 10, 1]), or null. */
function versionParts(v: unknown): number[] | null {
  const m = typeof v === 'string' ? /^\d+(\.\d+)*/.exec(v.trim()) : null;
  return m ? m[0].split('.').map(Number) : null;
}

/**
 * Compares two app versions by their leading numeric part, segment by segment as integers, a missing segment = 0
 * ("3.9" < "3.10", "4" == "4.0.0", "3.10.1-beta" == "3.10.1"). Negative, 0 or positive; null when either has no
 * numeric start (an unknown version is never "too old").
 */
export function compareAppVersions(a: unknown, b: unknown): number | null {
  const x = versionParts(a);
  const y = versionParts(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** What the SDK hands `onUpdateRequired`: this app is older than the workspace's minimum for this OS. */
export interface UpdateRequiredInfo {
  /** The running app's version (config.appVersion). */
  appVersion: string;
  /** The oldest version the workspace accepts (Dashboard, Apps page). */
  minVersion: string;
  /** Where to update (App Store / Google Play), when the engine knows it. */
  storeUrl?: string;
  /** Where the link goes (not delivered to onLink). */
  url?: string;
}

/** `appUpdate.<os>` of a link answer (/v1/resolve, /v1/lookup, /v1/match, /v1/referrer), or null. https store URLs only. */
export function replyAppUpdate(appUpdate: unknown, os: string): { minVersion: string; storeUrl?: string } | null {
  const e = appUpdate && typeof appUpdate === 'object' ? (appUpdate as Record<string, any>)[os] : null;
  if (!e || typeof e !== 'object' || versionParts(e.minVersion) === null) return null;
  const storeUrl = typeof e.storeUrl === 'string' && e.storeUrl.startsWith('https://') ? e.storeUrl : undefined;
  return storeUrl ? { minVersion: e.minVersion, storeUrl } : { minVersion: e.minVersion };
}

/** The update info when this app (`appVersion`) is older than the answer's minimum for `os`; else null. */
export function updateRequired(appUpdate: unknown, os: string, appVersion: unknown, url: string | undefined): UpdateRequiredInfo | null {
  const min = replyAppUpdate(appUpdate, os);
  const app = cleanVersion(appVersion);
  const cmp = min && app ? compareAppVersions(app, min.minVersion) : null;
  if (cmp === null || cmp >= 0) return null;
  return { appVersion: app!, ...min!, ...(url ? { url } : {}) };
}

/** F43-1 (contract B30): a link withheld by the update gate is kept this long (`strait.pendingUpdateLink`). */
export const UPDATE_LINK_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The kept link to deliver on this start, or null. `stored` = `{"url","at","minVersion"}` as saved by the gate: due
 * when it parses, `url` is a non-empty string, `at` is a finite number, `0 <= now - at < UPDATE_LINK_TTL_MS`, and
 * `appVersion` is at least `minVersion` by the gate's own compare (`compareAppVersions`).
 */
export function pendingUpdateLinkDue(stored: string | null | undefined, appVersion: unknown, now: number): string | null {
  const v = keptUpdateLink(stored, now);
  const cmp = v ? compareAppVersions(cleanVersion(appVersion), v.minVersion) : null;
  return v && cmp !== null && cmp >= 0 ? v.url : null;
}

/** The kept link when it is valid and inside its day (still too old or not); else null (clear it). */
export function keptUpdateLink(stored: string | null | undefined, now: number): { url: string; minVersion: unknown } | null {
  let v: any;
  try {
    v = JSON.parse(stored ?? '');
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || typeof v.url !== 'string' || v.url === '' || typeof v.at !== 'number' || !Number.isFinite(v.at)) return null;
  const age = now - v.at;
  return age >= 0 && age < UPDATE_LINK_TTL_MS ? { url: v.url, minVersion: v.minVersion } : null;
}

/** The words of the default update sheet (book frame J15). */
export function updateSheetWords(os: string, appName?: string): { title: string; message: string; update: string; notNow: string } {
  const name = appName?.trim();
  return {
    title: 'Update the app to see this',
    message: name
      ? `This page needs a newer ${name} app. It takes about a minute.`
      : 'This page needs a newer version of this app. It takes about a minute.',
    update: os === 'ios' ? 'Update in the App Store' : 'Update on Google Play',
    notNow: 'Not now',
  };
}
