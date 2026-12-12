import { describe, expect, it } from 'vitest';
import { createStrait, resolveDeferredLink, type StraitRuntime, type KeyValueStore } from '../src/index.js';

// Opt-out (td2-27): setEnabled(false) = no reports, no events, no install matching, kept across
// launches; a link that carries its own destination still reaches onLink (the app's own navigation).

const t = 1_800_000_000_000;
function runtime(initial: string | null = null): { runtime: StraitRuntime; open: (u: string) => void } {
  let urlCb: ((u: string) => void) | null = null;
  return {
    runtime: {
      platform: () => 'android',
      collectDevice: () => ({ screenWidth: 411, pixelRatio: 2.625, language: 'en', timezone: 'Asia/Kolkata' }),
      getInstallReferrer: async () => null,
      getInitialURL: async () => initial,
      onURL: (cb) => ((urlCb = cb), () => (urlCb = null)),
      onAppState: () => () => undefined,
      now: () => t,
    },
    open: (u) => urlCb?.(u),
  };
}
/** Empty storage = a first launch (the deferred check is due). */
function store(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}
function engine(reply: (path: string) => { status: number; json: object } = () => ({ status: 202, json: { matched: false } })) {
  const calls: string[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const fetch = (async (url: string, init?: { body?: string }) => {
    const path = new URL(url).pathname;
    calls.push(path);
    bodies.push(init?.body ? JSON.parse(init.body) : {});
    const r = reply(path);
    return { ok: r.status < 300, status: r.status, json: async () => r.json, headers: { get: () => null } } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetch, calls, bodies };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const make = (e: ReturnType<typeof engine>, s: KeyValueStore, rt = runtime()) =>
  ({ strait: createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: rt.runtime, fetch: e.fetch, storage: s }), rt });

describe('setEnabled (opt-out)', () => {
  it('disabled: sends nothing (no deferred check, no open report, no event, no flush), links still route', async () => {
    const e = engine();
    const s = store();
    s.data.set('strait.pendingOpens', JSON.stringify([{ openId: 'o_1', kind: 'direct', route: 'app_link', appState: 'closed', platform: 'android', matched: true, firstLaunch: false, at: t }]));
    const { strait, rt } = make(e, s);
    const links: Array<{ matched: boolean; url?: string; reason?: string }> = [];
    strait.onLink((l) => links.push(l));
    await strait.setEnabled(false);
    await strait.start();
    rt.open('acme://product/42');
    expect(await strait.trackEvent('purchase', { value: 5, eventId: 'ord_1' })).toBe(false);
    await strait.flushOpenReports();
    expect(await strait.checkDeferred()).toMatchObject({ matched: false, reason: 'disabled' });
    await settle();
    expect(e.calls).toEqual([]);
    expect(links).toContainEqual(expect.objectContaining({ matched: true, rawUrl: 'acme://product/42' }));
    expect(await strait.pendingOpenReports()).toBe(0); // reports saved before the opt-out are deleted
    expect(s.data.get('strait.deferredChecked') ?? '').toBe(''); // the check is still due
  });

  it('disabled: a short link still routes through /v1/lookup (records nothing), and nothing else is sent', async () => {
    const e = engine((p) => p === '/v1/lookup'
      ? { status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42?color=red', linkId: 'lnk_42', slug: 'sale' } }
      : { status: 202, json: {} });
    const s = store();
    const { strait, rt } = make(e, s);
    const links: Array<{ matched: boolean; path?: string; params?: Record<string, string>; reason?: string; clickId?: string }> = [];
    strait.onLink((l) => links.push(l));
    await strait.setEnabled(false);
    await strait.start();
    rt.open('https://acme.strait.link/sale?utm_source=sms&secret=1');
    await settle();
    await strait.flushOpenReports();
    await settle();
    expect(e.calls).toEqual(['/v1/lookup']);
    // Only the key and host + path leave the device: no query, openId, platform, device or app state.
    expect(e.bodies[0]).toEqual({ publishableKey: 'st_pub_test_x', url: 'https://acme.strait.link/sale' });
    expect(links).toContainEqual(expect.objectContaining({ matched: true, path: '/p/42', params: { color: 'red' } }));
    expect(links[0]).not.toHaveProperty('clickId');
    expect(await strait.pendingOpenReports()).toBe(0);
    expect(s.data.get('strait.lastTap') ?? '').toBe(''); // no tap remembered
  });

  it('disabled: an engine without /v1/lookup (404) or no network: reason disabled, nothing queued; a 200 miss keeps its reason', async () => {
    const cases: Array<[(p: string) => { status: number; json: object }, string]> = [
      [() => ({ status: 404, json: { error: 'not found' } }), 'disabled'],
      [() => { throw new TypeError('Network request failed'); }, 'disabled'],
      [() => ({ status: 200, json: { matched: false, reason: 'expired' } }), 'expired'],
    ];
    for (const [reply, reason] of cases) {
      const s = store();
      const { strait, rt } = make(engine(reply), s);
      const links: Array<{ matched: boolean; reason?: string }> = [];
      strait.onLink((l) => links.push(l));
      await strait.setEnabled(false);
      await strait.start();
      rt.open('https://acme.strait.link/sale');
      await settle();
      expect(links).toEqual([expect.objectContaining({ matched: false, reason })]);
      expect(await strait.pendingOpenReports()).toBe(0);
    }
  });

  // F4: the switch goes off while /v1/resolve is out.
  const inFlight = (resolve: (off: () => Promise<void>) => Promise<{ status: number; json: object }>) => {
    const calls: string[] = [];
    let off = async () => undefined as void;
    const fetch = (async (url: string) => {
      const path = new URL(url).pathname;
      calls.push(path);
      const r = path === '/v1/resolve' ? await resolve(off) : { status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42', linkId: 'lnk_42' } };
      return { ok: r.status < 300, status: r.status, json: async () => r.json, headers: { get: () => null } } as unknown as Response;
    }) as unknown as typeof globalThis.fetch;
    const s = store();
    const rt = runtime();
    const strait = createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: rt.runtime, fetch, storage: s });
    off = () => strait.setEnabled(false);
    return { strait, rt, s, calls };
  };

  it('switched off while /v1/resolve is out and it fails: routes via /v1/lookup, not network, nothing queued', async () => {
    const { strait, rt, s, calls } = inFlight(async (off) => { await off(); throw new Error('offline'); });
    const links: Array<{ matched: boolean; path?: string; reason?: string }> = [];
    strait.onLink((l) => links.push(l));
    await strait.start();
    await settle();
    calls.length = 0;
    rt.open('https://acme.strait.link/sale');
    await settle();
    expect(calls).toEqual(['/v1/resolve', '/v1/lookup']);
    expect(links.at(-1)).toMatchObject({ matched: true, path: '/p/42' });
    expect(links.at(-1)?.reason).toBeUndefined();
    expect(await strait.pendingOpenReports()).toBe(0);
    expect(s.data.get('strait.lastTap') ?? '').toBe('');
  });

  it('switched off while /v1/resolve is out and it answers: the link routes, no tap kept, nothing queued', async () => {
    const { strait, rt, s, calls } = inFlight(async (off) => {
      await off();
      return { status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42', linkId: 'lnk_42', clickId: '3f2a9c1e-7b4d-4e8a-9f10-2c3d4e5f6a7b' } };
    });
    const links: Array<{ matched: boolean }> = [];
    strait.onLink((l) => links.push(l));
    await strait.start();
    await settle();
    calls.length = 0;
    rt.open('https://acme.strait.link/sale');
    await settle();
    expect(links.at(-1)).toMatchObject({ matched: true });
    expect(calls).toEqual(['/v1/resolve']);
    expect(await strait.pendingOpenReports()).toBe(0);
    expect(s.data.get('strait.lastTap') ?? '').toBe('');
  });

  // F5: the legacy one-call API honours the same switch, read from the storage the app passes.
  describe('legacy resolveDeferredLink', () => {
    const adapter = (platform: 'android' | 'ios') => ({
      platform: () => platform,
      collectDevice: () => ({ screenWidth: 411, pixelRatio: 2.625, language: 'en', timezone: 'Asia/Kolkata' }),
      getInstallReferrer: async () => 'strait_link=lnk_42',
    });
    for (const platform of ['android', 'ios'] as const) {
      it(`${platform}: switched off through createStrait (same storage): no /v1/referrer, no /v1/match, no match`, async () => {
        const s = store();
        await make(engine(), s).strait.setEnabled(false);
        const e = engine(() => ({ status: 200, json: { matched: true, linkId: 'lnk_42', matchMethod: 'install_referrer' } }));
        const r = await resolveDeferredLink({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', adapter: adapter(platform), fetch: e.fetch, storage: s });
        expect(r).toMatchObject({ matched: false, matchMethod: 'none' });
        expect(e.calls).toEqual([]);
      });
    }

    it('unreadable storage (throws, or answers without a promise) counts as on and never throws', async () => {
      const bad = [
        { getItem: () => { throw new Error('locked'); }, setItem: async () => undefined },
        { getItem: () => '1' as unknown as Promise<string>, setItem: async () => undefined },
      ];
      for (const storage of bad) {
        const e = engine(() => ({ status: 200, json: { matched: false, matchMethod: 'none' } }));
        await expect(resolveDeferredLink({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', adapter: adapter('ios'), fetch: e.fetch, storage })).resolves.toMatchObject({ matched: false });
        expect(e.calls).toEqual(['/v1/match']);
      }
    });

    it('on (or no storage given): asks the engine as before', async () => {
      for (const storage of [store(), undefined]) {
        const e = engine(() => ({ status: 200, json: { matched: false, matchMethod: 'none' } }));
        await resolveDeferredLink({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', adapter: adapter('ios'), fetch: e.fetch, storage });
        expect(e.calls).toEqual(['/v1/match']);
      }
    });
  });

  // F7: switched off during the first-launch check: no clipboard read (iOS shows a paste prompt).
  describe('iPhone clipboard (paste handoff) after switching off mid-check', () => {
    const iosRuntime = (): StraitRuntime => ({ ...runtime().runtime, platform: () => 'ios' });
    const handoff = 'https://acme.strait.link/h/AbCdEfGhIjKlMnOpQrStUv';
    const pasteOnReply = { status: 200, json: { matched: false, matchMethod: 'none', ios: { deviceMatching: true, pasteHandoff: true } } };
    const setup = (offDuringMatch: boolean) => {
      const used: string[] = [];
      const calls: string[] = [];
      let strait!: ReturnType<typeof createStrait>;
      const fetch = (async (url: string) => {
        const path = new URL(url).pathname;
        calls.push(path);
        if (path === '/v1/match' && offDuringMatch) await strait.setEnabled(false);
        const r = path === '/v1/match' ? pasteOnReply : { status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42', linkId: 'lnk_42' } };
        return { ok: true, status: r.status, json: async () => r.json, headers: { get: () => null } } as unknown as Response;
      }) as unknown as typeof globalThis.fetch;
      strait = createStrait({
        publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: iosRuntime(), fetch, storage: store(),
        clipboard: {
          hasProbableWebUrl: async () => {
            used.push('detect');
            if (!offDuringMatch) await strait.setEnabled(false); // off between the no-prompt detect and the read
            return true;
          },
          readText: async () => { used.push('read'); return handoff; },
        },
      });
      return { strait: () => strait, used, calls };
    };

    it('switched off while /v1/match is out: the clipboard is not touched, nothing is claimed', async () => {
      const { strait, used, calls } = setup(true);
      await strait().start();
      await settle();
      expect(used).toEqual([]);
      expect(calls).toEqual(['/v1/match']);
    });

    it('switched off between the detect (no prompt) and the read: no read, nothing is claimed', async () => {
      const { strait, used, calls } = setup(false);
      await strait().start();
      await settle();
      expect(used).toEqual(['detect']);
      expect(calls).toEqual(['/v1/match']);
    });
  });

  it('persists across launches', async () => {
    const s = store();
    await make(engine(), s).strait.setEnabled(false);
    const e = engine();
    const { strait } = make(e, s); // next launch, same storage
    expect(await strait.isEnabled()).toBe(false);
    await strait.start();
    await strait.trackEvent('signup');
    await settle();
    expect(e.calls).toEqual([]);
  });

  it('setEnabled(true) resumes: the skipped first-launch check runs and events are sent', async () => {
    const e = engine();
    const s = store();
    const { strait } = make(e, s);
    await strait.setEnabled(false);
    await strait.start();
    await settle();
    expect(e.calls).toEqual([]);
    await strait.setEnabled(true);
    await settle();
    expect(await strait.isEnabled()).toBe(true);
    expect(e.calls).toContain('/v1/match');
    expect(s.data.get('strait.deferredChecked')).toBe('1');
    expect(await strait.trackEvent('purchase', { eventId: 'ord_2' })).toBe(true);
    expect(e.calls).toContain('/v1/event');
  });
});

// GAP-9 (ADR 0002 amendment, 12 Dec 2026): `waitForConsent: true` = off until the app stores an answer.
describe('waitForConsent (ask first)', () => {
  const ask = (e: ReturnType<typeof engine>, s: KeyValueStore, rt = runtime()) =>
    ({ strait: createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: rt.runtime, fetch: e.fetch, storage: s, waitForConsent: true }), rt });

  it('no answer stored: zero network calls, no queue, no tap, isEnabled() false, check still due', async () => {
    const e = engine();
    const s = store();
    const { strait, rt } = ask(e, s);
    await strait.start();
    rt.open('acme://product/42?strait_click=0f8fad5b-d9cb-469f-a165-70867728950e');
    expect(await strait.trackEvent('purchase', { value: 5 })).toBe(false);
    await strait.flushOpenReports();
    expect(await strait.checkDeferred()).toMatchObject({ matched: false, reason: 'disabled' });
    await settle();
    expect(e.calls).toEqual([]);
    expect(await strait.isEnabled()).toBe(false);
    expect(await strait.pendingOpenReports()).toBe(0);
    expect(s.data.get('strait.lastTap') ?? '').toBe('');
    expect(s.data.has('strait.enabled')).toBe(false); // no answer is invented
    expect(s.data.get('strait.deferredChecked') ?? '').toBe('');
  });

  it('setEnabled(true): stores 1, the skipped first-launch check runs and calls go out', async () => {
    const e = engine();
    const s = store();
    const { strait } = ask(e, s);
    await strait.start();
    await settle();
    expect(e.calls).toEqual([]);
    await strait.setEnabled(true);
    await settle();
    expect(s.data.get('strait.enabled')).toBe('1');
    expect(e.calls).toContain('/v1/match');
    expect(s.data.get('strait.deferredChecked')).toBe('1');
    expect(await strait.trackEvent('purchase', { eventId: 'ord_3' })).toBe(true);
  });

  it('a stored 1 wins over the option', async () => {
    const e = engine();
    const s = store();
    s.data.set('strait.enabled', '1');
    const { strait } = ask(e, s);
    expect(await strait.isEnabled()).toBe(true);
    await strait.start();
    await settle();
    expect(e.calls).toContain('/v1/match');
  });

  it('a stored 0 wins over the option; setEnabled(false) stores 0', async () => {
    const e = engine();
    const s = store();
    await ask(engine(), s).strait.setEnabled(false);
    expect(s.data.get('strait.enabled')).toBe('0');
    const { strait } = ask(e, s);
    await strait.start();
    await settle();
    expect(await strait.isEnabled()).toBe(false);
    expect(e.calls).toEqual([]);
  });

  it('unreadable storage + option = off', async () => {
    const e = engine();
    const s: KeyValueStore = { getItem: async () => { throw new Error('locked'); }, setItem: async () => undefined };
    const { strait } = ask(e, s);
    expect(await strait.isEnabled()).toBe(false);
    await strait.start();
    expect(await strait.trackEvent('signup')).toBe(false);
    await settle();
    expect(e.calls).toEqual([]);
  });

  it('option absent or false: today\'s behaviour (on, also with unreadable storage)', async () => {
    for (const waitForConsent of [undefined, false]) {
      const e = engine();
      const s = store();
      const strait = createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: runtime().runtime, fetch: e.fetch, storage: s, waitForConsent });
      expect(await strait.isEnabled()).toBe(true);
      await strait.start();
      await settle();
      expect(e.calls).toContain('/v1/match');
      expect(s.data.has('strait.enabled')).toBe(false);
    }
    const locked: KeyValueStore = { getItem: async () => { throw new Error('locked'); }, setItem: async () => undefined };
    expect(await make(engine(), locked).strait.isEnabled()).toBe(true);
  });
});
