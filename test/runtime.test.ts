import { afterEach, describe, expect, it, vi } from 'vitest';
import { SDK_VERSION } from '../src/core.js';

// Mutable per test: the platform and the app's own StraitInstallReferrer module.
const rn = vi.hoisted(() => ({
  Platform: { OS: 'ios', isPad: false } as { OS: string; isPad?: boolean },
  screen: { width: 844, height: 390 },
  NativeModules: {
    // The old adapter read this (en_IN, not BCP-47); the runtime must not.
    SettingsManager: { settings: { AppleLocale: 'en_IN' } },
  } as Record<string, unknown>,
}));

// index.native.js also exports <StraitUpdateSheet /> (J15), which imports React.
vi.mock('react', () => ({ createElement: () => null, useEffect() {}, useState: (v: unknown) => [v, () => {}] }));

// A phone held in landscape on first launch: Dimensions reports 844×390.
vi.mock('react-native', () => {
  const sub = { remove() {} };
  return {
    Alert: { alert() {} },
    AppState: { addEventListener: () => sub },
    Dimensions: { get: () => ({ ...rn.screen, scale: 3, fontScale: 1 }) },
    Linking: { getInitialURL: async () => null, addEventListener: () => sub },
    NativeModules: rn.NativeModules,
    PixelRatio: { get: () => 3 },
    Platform: rn.Platform,
  };
});

describe('device fields report the portrait screen width (B17)', () => {
  it('nativeRuntime (the one phone runtime, Metro / index.native)', async () => {
    const { nativeRuntime } = await import('../src/native.js');
    expect(nativeRuntime().collectDevice().screenWidth).toBe(390);
  });
});

describe('deviceClass (contract B14): iPad idiom on iOS, smallest width >= 600 dp on Android', () => {
  afterEach(() => {
    rn.Platform.OS = 'ios';
    rn.Platform.isPad = false;
    rn.screen = { width: 844, height: 390 };
  });
  it('iOS: Platform.isPad', async () => {
    const { nativeRuntime } = await import('../src/native.js');
    expect(nativeRuntime().deviceClass!()).toBe('phone');
    rn.Platform.isPad = true;
    expect(nativeRuntime().deviceClass!()).toBe('tablet');
  });
  it('Android: the shorter screen side, in either orientation', async () => {
    rn.Platform.OS = 'android';
    const { nativeRuntime } = await import('../src/native.js');
    expect(nativeRuntime().deviceClass!()).toBe('phone'); // 844×390
    rn.screen = { width: 1280, height: 800 };
    expect(nativeRuntime().deviceClass!()).toBe('tablet');
    rn.screen = { width: 600, height: 960 };
    expect(nativeRuntime().deviceClass!()).toBe('tablet');
    rn.screen = { width: 599, height: 960 };
    expect(nativeRuntime().deviceClass!()).toBe('phone');
  });
  it('other platforms: not sent', async () => {
    rn.Platform.OS = 'web';
    const { nativeRuntime } = await import('../src/native.js');
    expect(nativeRuntime().deviceClass!()).toBeUndefined();
  });
});

describe('language is BCP-47 from Intl (shared-spec), never the iOS AppleLocale', () => {
  afterEach(() => vi.restoreAllMocks());
  const intl = () =>
    vi.spyOn(Intl, 'DateTimeFormat').mockReturnValue({
      resolvedOptions: () => ({ locale: 'en-IN', timeZone: 'Asia/Kolkata' }),
    } as Intl.DateTimeFormat);

  it('nativeRuntime', async () => {
    intl();
    const { nativeRuntime } = await import('../src/native.js');
    expect(nativeRuntime().collectDevice()).toMatchObject({ language: 'en-IN', timezone: 'Asia/Kolkata' });
  });

  it('legacy resolveDeferredLink without an adapter uses the same runtime', async () => {
    intl();
    const { resolveDeferredLink } = await import('../src/index.js');
    let body: Record<string, unknown> = {};
    const fetch = vi.fn(async (_u: string, init: { body: string }) => {
      body = JSON.parse(init.body);
      return { ok: true, json: async () => ({ matched: false, matchMethod: 'none' }) };
    });
    await resolveDeferredLink({ publishableKey: 'st_pub_live_x', endpoint: 'https://x.strait.link', fetch: fetch as never });
    expect(fetch).toHaveBeenCalledOnce();
    expect(body).toMatchObject({ platform: 'ios', screenWidth: 390, language: 'en-IN', timezone: 'Asia/Kolkata' });
  });
});

describe('legacy resolveDeferredLink on Android reads the StraitInstallReferrer module', () => {
  afterEach(() => {
    rn.Platform.OS = 'ios';
    delete rn.NativeModules.StraitInstallReferrer;
  });

  for (const entry of ['../src/index.native.js', '../src/index.js']) {
    it(`${entry}: referrer → /v1/referrer, exact match`, async () => {
      rn.Platform.OS = 'android';
      rn.NativeModules.StraitInstallReferrer = { getInstallReferrer: async () => 'strait_link=lnk_42&utm_source=x' };
      const { resolveDeferredLink } = await import(entry);
      const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
      const fetch = vi.fn(async (url: string, init: { body: string }) => {
        calls.push({ url, body: JSON.parse(init.body) });
        return { ok: true, json: async () => ({ matched: true, linkId: 'lnk_42', matchMethod: 'install_referrer' }) };
      });
      const r = await resolveDeferredLink({ publishableKey: 'st_pub_live_x', endpoint: 'https://x.strait.link', fetch });
      expect(r).toMatchObject({ matched: true, matchMethod: 'install_referrer' });
      expect(calls).toEqual([
        { url: 'https://x.strait.link/v1/referrer', body: { publishableKey: 'st_pub_live_x', linkId: 'lnk_42', platform: 'android', sdkVersion: `react-native/${SDK_VERSION}`, installReferrer: 'strait_link=lnk_42&utm_source=x' } },
      ]);
    });
  }
});
