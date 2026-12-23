/**
 * SDK-25 (10 Dec 2026): the tap page copies the handoff link as plain text (navigator.clipboard.writeText).
 * iOS's UIPasteboard.hasURLs is false for that (it only sees a public.url item); detectPatterns(.probableWebURL)
 * is true. Measured on the iOS 26.5 simulator: ops/run-v13/proof/sdk-25/probe-simulator.txt (strait-ops).
 * expo-clipboard's hasUrlAsync is hasURLs, so fromExpoClipboard never finds the link. fromRNClipboard uses
 * @react-native-clipboard/clipboard's hasWebURL (detectPatterns). S7.c: doctor() says when Paste handoff is on
 * but the app passes no clipboard, or one that can't see a link copied as text.
 */
import { describe, expect, it, vi } from 'vitest';
import { createStrait, fromExpoClipboard, fromRNClipboard, type KeyValueStore, type StraitRuntime } from '../src/index.js';

const PK = 'st_pub_test_appowner01';
const ENDPOINT = 'https://hilltop.strait.link';
const HANDOFF = 'https://hilltop.strait.link/h/AbCdEfGhIjKlMnOpQrStUv';

describe('fromRNClipboard (@react-native-clipboard/clipboard)', () => {
  it('asks hasWebURL (detectPatterns, no prompt), reads with getString, writes with setString', async () => {
    const mod = {
      hasWebURL: vi.fn(async () => true),
      hasURL: vi.fn(async () => false),
      getString: vi.fn(async () => HANDOFF),
      setString: vi.fn(),
    };
    const clip = fromRNClipboard(mod);
    expect(await clip.hasProbableWebUrl()).toBe(true);
    expect(mod.hasURL).not.toHaveBeenCalled();
    expect(await clip.readText()).toBe(HANDOFF);
    await clip.writeText!('x');
    expect(mod.setString).toHaveBeenCalledWith('x');
  });
  it('hasWebURL answers undefined (not iOS 14+) or is missing: falls back to hasURL; empty text is null', async () => {
    const old = fromRNClipboard({ hasWebURL: async () => undefined, hasURL: async () => true, getString: async () => '' });
    expect(await old.hasProbableWebUrl()).toBe(true);
    expect(await old.readText()).toBeNull();
    const none = fromRNClipboard({ getString: async () => 'x' });
    expect(await none.hasProbableWebUrl()).toBe(false);
  });
});

function runtime(platform: 'ios' | 'android'): StraitRuntime {
  return {
    platform: () => platform,
    collectDevice: () => ({ screenWidth: 390, pixelRatio: 3, language: 'en', timezone: 'Asia/Kolkata' }),
    getInstallReferrer: async () => null,
    getInitialURL: async () => null,
    onURL: () => () => undefined,
    onAppState: () => () => undefined,
    now: () => 1_800_000_000_000,
  };
}
const store = (): KeyValueStore => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v) };
};
const aasa = JSON.stringify({ applinks: { details: [{ appIDs: ['TEAM123456.in.hilltopshoes.app'], components: [{ '/': '/*' }] }] } });
function engine(pasteHandoff: boolean | undefined) {
  return vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    if (path === '/v1/match') {
      const body = { matched: false, matchMethod: 'none', ...(pasteHandoff === undefined ? {} : { ios: { deviceMatching: true, pasteHandoff } }) };
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as Response;
    }
    if (path.endsWith('apple-app-site-association')) return { ok: true, status: 200, text: async () => aasa } as Response;
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' } as Response;
  }) as unknown as typeof fetch;
}
async function doctorAfterFirstLaunch(pasteHandoff: boolean | undefined, clipboard?: Parameters<typeof createStrait>[0]['clipboard'], platform: 'ios' | 'android' = 'ios') {
  const storage = store();
  const s = createStrait({ publishableKey: PK, endpoint: ENDPOINT, runtime: runtime(platform), fetch: engine(pasteHandoff), storage, clipboard });
  await s.start();
  await new Promise((r) => setTimeout(r, 0));
  // doctor right after the first-launch check, as a fresh debug install runs it (the choice is never stored)
  return (await s.doctor({ iosBundleId: 'in.hilltopshoes.app' })).findings;
}

describe('S7.c: doctor() names a missing or blind clipboard adapter when Paste handoff is on', () => {
  it('Paste handoff on, no clipboard: a warning that says what to add', async () => {
    const f = await doctorAfterFirstLaunch(true);
    const w = f.find((x) => x.id === 'paste.no_adapter');
    expect(w).toMatchObject({ severity: 'warn' });
    expect(w!.fix).toMatch(/fromRNClipboard/);
  });
  it('Paste handoff on, fromExpoClipboard: a warning that it can\'t see a link copied as text', async () => {
    const expo = fromExpoClipboard({ hasUrlAsync: async () => false, getStringAsync: async () => '' });
    const f = await doctorAfterFirstLaunch(true, expo);
    expect(f.find((x) => x.id === 'paste.adapter_blind')).toMatchObject({ severity: 'warn' });
    expect(f.find((x) => x.id === 'paste.no_adapter')).toBeUndefined();
  });
  it('Paste handoff on, fromRNClipboard: no paste warning, and the report stays ok', async () => {
    const rn = fromRNClipboard({ hasWebURL: async () => false, getString: async () => '' });
    const f = await doctorAfterFirstLaunch(true, rn);
    expect(f.some((x) => x.id.startsWith('paste.'))).toBe(false);
  });
  it('Paste handoff off, or never answered (older engine), or Android: no paste warning', async () => {
    for (const [on, platform] of [[false, 'ios'], [undefined, 'ios'], [true, 'android']] as const) {
      const f = await doctorAfterFirstLaunch(on, undefined, platform);
      expect(f.some((x) => x.id.startsWith('paste.'))).toBe(false);
    }
  });
  it('a paste warning never turns report.ok false', async () => {
    const storage = store();
    const s = createStrait({ publishableKey: PK, endpoint: ENDPOINT, runtime: runtime('ios'), fetch: engine(true), storage });
    await s.start();
    await new Promise((r) => setTimeout(r, 0));
    const r = await s.doctor({ iosBundleId: 'in.hilltopshoes.app' });
    expect(r.findings.some((x) => x.id === 'paste.no_adapter')).toBe(true);
    expect(r.ok).toBe(true);
  });
});
