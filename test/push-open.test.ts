import { describe, expect, it } from 'vitest';
import { createStrait, type StraitRuntime, type KeyValueStore } from '../src/index.js';

// B32 (shared-spec ADR 0016, engine ADR 0270): handlePushOpen(url) routes like any link and reports the
// open with route 'push' through the same endpoints (/v1/resolve for short links, /v1/open otherwise).

const t = 1_800_000_000_000;
const CLICK = '0f8fad5b-d9cb-469f-a165-70867728950e';
function runtime(): StraitRuntime {
  return {
    platform: () => 'android',
    collectDevice: () => ({ screenWidth: 411, pixelRatio: 2.625, language: 'en', timezone: 'Asia/Kolkata' }),
    getInstallReferrer: async () => null,
    getInitialURL: async () => null,
    onURL: () => () => undefined,
    onAppState: () => () => undefined,
    now: () => t,
  };
}
function store(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>([['strait.deferredChecked', '1']]); // not a first launch
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}
function engine(reply: (path: string) => { status: number; json: object }) {
  const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const fetch = (async (url: string, init?: { body?: string }) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : {} });
    const r = reply(path);
    return { ok: r.status < 300, status: r.status, json: async () => r.json, headers: { get: () => null } } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetch, calls };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const make = (e: ReturnType<typeof engine>, s = store()) =>
  createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: runtime(), fetch: e.fetch, storage: s });

describe('handlePushOpen (B32)', () => {
  it('a short link: /v1/resolve carries route push; the event says push and routes to the destination', async () => {
    const e = engine(() => ({ status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42', linkId: 'lnk_42', recorded: true, clickId: CLICK } }));
    const s = store();
    const strait = make(e, s);
    await strait.start();
    const ev = await strait.handlePushOpen('https://acme.strait.link/sale?utm_source=push', { launched: true });
    expect(ev).toMatchObject({ kind: 'direct', route: 'push', appState: 'closed', matched: true, path: '/p/42', linkId: 'lnk_42' });
    const resolve = e.calls.find((c) => c.path === '/v1/resolve')!;
    expect(resolve.body).toMatchObject({ route: 'push', appState: 'closed', url: 'https://acme.strait.link/sale?utm_source=push' });
    await settle();
    expect(JSON.parse(s.data.get('strait.lastTap')!)).toMatchObject({ clickId: CLICK }); // later events join this tap (B15)
  });

  it('a link with its own destination: /v1/open with route push, the tap id kept', async () => {
    const e = engine(() => ({ status: 202, json: { ok: true } }));
    const strait = make(e);
    await strait.start();
    const ev = await strait.handlePushOpen(`acme://product/42?strait_click=${CLICK}`);
    expect(ev).toMatchObject({ route: 'push', matched: true, appState: 'foreground' });
    await settle();
    const open = e.calls.find((c) => c.path === '/v1/open')!;
    expect(open.body).toMatchObject({ route: 'push', kind: 'direct', clickId: CLICK });
  });

  it('a failed report is queued with route push and retried as push', async () => {
    let up = false;
    const e = engine(() => (up ? { status: 202, json: { ok: true } } : { status: 503, json: {} }));
    const strait = make(e);
    await strait.start();
    await strait.handlePushOpen('https://acme.strait.link/sale');
    await settle();
    expect(await strait.pendingOpenReports()).toBe(1);
    up = true;
    await strait.flushOpenReports();
    expect(e.calls.filter((c) => c.path === '/v1/open').at(-1)!.body).toMatchObject({ route: 'push' });
  });

  it('switched off: nothing is recorded, the short link still routes through /v1/lookup', async () => {
    const e = engine((p) => (p === '/v1/lookup' ? { status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42', linkId: 'lnk_42' } } : { status: 202, json: {} }));
    const strait = make(e);
    await strait.setEnabled(false);
    await strait.start();
    const ev = await strait.handlePushOpen('https://acme.strait.link/sale');
    expect(ev).toMatchObject({ route: 'push', matched: true });
    expect(e.calls.map((c) => c.path)).toEqual(['/v1/lookup']);
  });

  it('handleUrl (links the OS hands over) is unchanged: no route field on /v1/resolve', async () => {
    const e = engine(() => ({ status: 200, json: { matched: true, longUrl: 'https://shop.example/p/42', recorded: true } }));
    const strait = createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: { ...runtime(), getInitialURL: async () => 'https://acme.strait.link/sale' }, fetch: e.fetch, storage: store() });
    const events: Array<{ route: string }> = [];
    strait.onLink((l) => events.push(l));
    await strait.start();
    expect(events[0]).toMatchObject({ route: 'app_link' });
    expect(e.calls.find((c) => c.path === '/v1/resolve')!.body).not.toHaveProperty('route');
  });
});
