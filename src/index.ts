import type { NativeAdapter } from './adapter.js';
import { installReferrerField, parseStraitLink, versionFields } from './core.js';
import type { KeyValueStore } from './strait.js';

export type { DeviceFields, NativeAdapter } from './adapter.js';
export { computeSignature, h32 } from './signature.js';
export type { MatchInfo } from './core.js';

export interface StraitConfig {
  /**
   * Your workspace's publishable key (`st_pub_live_…`), from Dashboard →
   * Setup → Your keys. Safe to ship in apps/websites — never use the secret key here.
   */
  publishableKey: string;
  /** The Strait link host, e.g. https://<your-handle>.strait.link. */
  endpoint: string;
  /** Override the native adapter (tests / custom platforms). */
  adapter?: NativeAdapter;
  /** Override fetch (tests). */
  fetch?: typeof fetch;
  /**
   * The storage you pass to `createStrait` (e.g. AsyncStorage), so its opt-out switch
   * (`setEnabled(false)`, kept as `strait.enabled`) is honoured here too: while off this
   * sends nothing and returns no match. Left out, the switch can't be read and the check runs.
   */
  storage?: KeyValueStore;
  /** Your app's version, sent as `appVersion` with the install check (see `CreateStraitConfig.appVersion`). */
  appVersion?: string;
  /** The same as `CreateStraitConfig.waitForConsent`: no answer stored yet = nothing is sent (B31). */
  waitForConsent?: boolean;
}

export interface MatchResult {
  matched: boolean;
  /** The deferred deep link to route to, when matched. */
  longUrl?: string;
  linkId?: string;
  matchMethod: 'install_referrer' | 'exact_ext' | 'exact_core' | 'none';
  /** When matched and the tap carried a referral code (preview, contract B21). */
  referralCode?: string;
}

const NONE: MatchResult = { matched: false, matchMethod: 'none' };

/**
 * Call once on first launch. Resolves the deferred deep link this device
 * clicked before installing:
 *   • Android → Play Install Referrer (deterministic, exact) when present;
 *   • otherwise → fingerprint match via /v1/match (probabilistic).
 * Never throws — returns a no-match result on any error.
 */
export async function resolveDeferredLink(config: StraitConfig): Promise<MatchResult> {
  // Opted out (ADR 0002): no referrer or match call, so no install is recorded. Unreadable = the default, as in
  // createStrait: on, or off until consent with waitForConsent (B31).
  let enabled: string | null | undefined = null;
  try {
    enabled = await config.storage?.getItem('strait.enabled');
  } catch {
    // unreadable = on
  }
  if (enabled === '0' || (enabled == null && config.waitForConsent)) return NONE;
  const doFetch = config.fetch ?? globalThis.fetch;
  let adapter: NativeAdapter;
  try {
    // The same phone runtime as createStrait (one copy, see native.ts). The Android referrer comes
    // from the app's own `StraitInstallReferrer` native module, as the README describes.
    adapter =
      config.adapter ??
      (await import('./native.js').then((n) => n.nativeRuntime({ installReferrer: n.moduleInstallReferrer })));
  } catch {
    return NONE;
  }

  const platform = adapter.platform();
  const base = config.endpoint.replace(/\/+$/, '');
  const versions = versionFields(config.appVersion);

  const post = async (path: string, body: unknown): Promise<MatchResult> => {
    try {
      const res = await doFetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) return NONE;
      return (await res.json()) as MatchResult;
    } catch {
      return NONE;
    }
  };

  // 1. Android deterministic path — exact, no fingerprint needed.
  // B26: the raw Play referrer rides on both calls (each records the install), so the install keeps its campaign.
  let install: { installReferrer?: string } = {};
  if (platform === 'android') {
    let referrer: string | null = null;
    try {
      referrer = await adapter.getInstallReferrer();
    } catch {
      referrer = null;
    }
    install = { installReferrer: installReferrerField(referrer) ?? undefined };
    const linkId = parseStraitLink(referrer);
    if (linkId) {
      const r = await post('/v1/referrer', { publishableKey: config.publishableKey, linkId, platform, ...versions, ...install });
      if (r.matched) return r;
      // else fall through to the probabilistic path
    }
  }

  // 2. Probabilistic fingerprint path (iOS, and Android fallback).
  let device;
  try {
    device = adapter.collectDevice();
  } catch {
    return NONE;
  }
  return post('/v1/match', { publishableKey: config.publishableKey, platform, ...device, ...versions, ...install });
}

export {
  createStrait,
  fromPlayInstallReferrer,
  fromExpoClipboard,
  fromRNClipboard,
  type ClipboardAccess,
  type Strait,
  type StraitRuntime,
  type CreateStraitConfig,
  type KeyValueStore,
  type LinkEvent,
  type TrackEventExtra,
  type LinkStart,
} from './strait.js';
export {
  androidStorePlan,
  appStoreAppUrl,
  inlineInstallIntent,
  iosStoreProduct,
  marketIntent,
  playWebIntent,
  reactNativeStoreSheetOpener,
  runStoreSheet,
  type StoreIntent,
  type StoreProduct,
  type StoreSheetOpener,
  type StoreSheetOptions,
  type StoreSheetResult,
  type StoreSheetStyle,
} from './store-sheet.js';
export { splitUrl, deviceClassForSize, isUninstallCheck, UNINSTALL_CHECK_KEY, compareAppVersions, updateSheetWords, type DeviceClass, type UpdateRequiredInfo } from './core.js';
export { reactNativeUpdatePrompt, StraitUpdateSheet, type StraitUpdateSheetProps } from './update-prompt.js';
export { doctorFindings, type DoctorFinding, type DoctorReport } from './doctor.js';
