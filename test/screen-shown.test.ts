import { describe, expect, it } from 'vitest';
import { createStrait, type KeyValueStore, type LinkEvent, type StraitRuntime } from '../src/index.js';
import { SCREEN_WINDOW_MS, screenNote } from '../src/core.js';

// B29 (shared-spec ADR 0013): the app confirms the screen it opened for the last link open, once, within 30 s.

const T = 1_800_000_000_000;
const CLICK = '3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f';

describe('screenNote (pure)', () => {
  const last = { openId: 'o-1', at: T };
  it('a valid name inside the window gives the note', () => {
    expect(SCREEN_WINDOW_MS).toBe(30_000);
    expect(screenNote('ProductScreen', last, T + 1200)).toEqual({ openId: 'o-1', screen: 'ProductScreen' });
    expect(screenNote('shop/p:slug_v2.detail-x', last, T)).toEqual({ openId: 'o-1', screen: 'shop/p:slug_v2.detail-x' });
    expect(screenNote('S'.repeat(64), last, T + SCREEN_WINDOW_MS)).toEqual({ openId: 'o-1', screen: 'S'.repeat(64) });
  });
  it('anything else is null', () => {
    expect(screenNote('ProductScreen', last, T + SCREEN_WINDOW_MS + 1)).toBeNull();
    expect(screenNote('ProductScreen', last, T - 1)).toBeNull();
    for (const bad of ['', 'S'.repeat(65), 'Product Screen', ' ProductScreen', 'a@b.co', 'दुकान', 'Shop👟', 'A\n']) {
      expect(screenNote(bad, last, T + 1)).toBeNull();
    }
    expect(screenNote(42 as unknown as string, last, T + 1)).toBeNull();
    expect(screenNote('ProductScreen', null, T + 1)).toBeNull();
    expect(screenNote('ProductScreen', { openId: '', at: T }, T + 1)).toBeNull();
    expect(screenNote('ProductScreen', { openId: 42, at: T } as never, T + 1)).toBeNull();
    expect(screenNote('ProductScreen', { openId: 'o-1' } as never, T + 1)).toBeNull();
    expect(screenNote('ProductScreen', { openId: 'o-1', at: NaN }, T + 1)).toBeNull();
    expect(screenNote('ProductScreen', { openId: 'o-1', at: String(T) } as never, T + 1)).toBeNull();
  });
});

function runtime(now: { t: number }, initialURL: string | null = null) {
  let urlCb: ((u: string) => void) | null = null;
  const rt: StraitRuntime = {
    platform: () => 'android',
    collectDevice: () => ({ screenWidth: 411, pixelRatio: 2.6, language: 'en', timezone: 'Asia/Kolkata' }),
    getInstallReferrer: async () => null,
    getInitialURL: async () => initialURL,
    onURL: (cb) => ((urlCb = cb), () => (urlCb = null)),
    onAppState: () => () => undefined,
    now: () => now.t,
  };
  return { runtime: rt, open: (u: string) => urlCb?.(u) };
}
function store(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}
function engine(reply: (path: string, body: Record<string, unknown>) => { status: number; json: object } | 'offline') {
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  const fetch = (async (url: string, init?: { body?: string }) => {
    const path = new URL(url).pathname;
    const body = init?.body ? JSON.parse(init.body) : {};
    sent.push({ path, body });
    const r = reply(path, body);
    if (r === 'offline') throw new TypeError('Network request failed');
    return { ok: r.status < 300, status: r.status, json: async () => r.json, headers: { get: () => null } } as unknown as Response;
  }) as unknown as typeof fetch;
  return { fetch, sent };
}
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); };
const ok = (path: string) =>
  path === '/v1/match' ? { status: 200, json: { matched: false } } : path === '/v1/resolve' ? { status: 200, json: { matched: true, recorded: true, longUrl: 'https://shop.example/p/1', clickId: CLICK } } : { status: 202, json: { ok: true } };
const screens = (e: ReturnType<typeof engine>) => e.sent.filter((x) => x.body.kind === 'screen');
const DIRECT = 'straitlink://shop.example/p/1';
const make = (e: ReturnType<typeof engine>, rt: ReturnType<typeof runtime>, s = store(), extra: { waitForConsent?: boolean } = {}) => {
  const events: LinkEvent[] = [];
  const strait = createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: rt.runtime, fetch: e.fetch, storage: s, appVersion: '2.1.0', ...extra });
  strait.onLink((ev) => events.push(ev));
  return { strait, events, s };
};

describe('screenShown (client)', () => {
  it('sends one note for the last link open, with the screen and the open id', async () => {
    const now = { t: T };
    const e = engine(ok);
    const rt = runtime(now, DIRECT);
    const { strait, events } = make(e, rt);
    await strait.start();
    await settle();
    now.t = T + 1500;
    await strait.screenShown('ProductScreen');
    expect(screens(e)).toEqual([{ path: '/v1/open', body: {
      publishableKey: 'st_pub_test_x', openId: events[0]!.id, kind: 'screen', screen: 'ProductScreen', platform: 'android', at: T + 1500,
      appVersion: '2.1.0', sdkVersion: expect.stringMatching(/^react-native\//),
    } }]);
    await strait.screenShown('ProductScreen'); // second call for the same open: nothing
    await strait.screenShown('Other');
    expect(screens(e)).toHaveLength(1);
  });

  it('a short link (the resolve is the open report) counts too, and a bad name keeps the open for a good one', async () => {
    const now = { t: T };
    const e = engine(ok);
    const rt = runtime(now, 'https://acme.strait.link/sale');
    const { strait, events } = make(e, rt);
    await strait.start();
    await settle();
    await strait.screenShown('Product Screen');
    expect(screens(e)).toEqual([]);
    await strait.screenShown('Sale');
    expect(screens(e).map((x) => [x.body.openId, x.body.screen])).toEqual([[events[0]!.id, 'Sale']]);
  });

  it('a matched deferred open (the install) counts; an unmatched check does not', async () => {
    const now = { t: T };
    const e = engine((path) => (path === '/v1/match' ? { status: 200, json: { matched: true, clickId: CLICK, longUrl: 'https://shop.example/p/1' } } : ok(path)));
    const { strait, events } = make(e, runtime(now));
    await strait.start();
    await settle();
    await strait.screenShown('ProductScreen');
    expect(events[0]!.kind).toBe('deferred');
    expect(screens(e).map((x) => x.body.openId)).toEqual([events[0]!.id]);

    const none = engine(ok);
    const b = make(none, runtime(now));
    await b.strait.start();
    await settle();
    await b.strait.screenShown('Home');
    expect(screens(none)).toEqual([]);
  });

  it('nothing after the 30 s window, nothing with no link open', async () => {
    const now = { t: T };
    const e = engine(ok);
    const { strait } = make(e, runtime(now));
    await strait.start();
    await settle();
    await strait.screenShown('Home');
    const late = engine(ok);
    const rt = runtime(now, DIRECT);
    const b = make(late, rt);
    await b.strait.start();
    await settle();
    now.t = T + SCREEN_WINDOW_MS + 1;
    await b.strait.screenShown('ProductScreen');
    expect([...screens(e), ...screens(late)]).toEqual([]);
  });

  it('a new link open replaces the old one', async () => {
    const now = { t: T };
    const e = engine(ok);
    const rt = runtime(now, DIRECT);
    const { strait, events } = make(e, rt);
    await strait.start();
    await settle();
    now.t = T + 5000;
    rt.open('straitlink://shop.example/p/2');
    await settle();
    await strait.screenShown('ProductScreen');
    expect(events).toHaveLength(2);
    expect(screens(e).map((x) => x.body.openId)).toEqual([events[1]!.id]);
  });

  it('no answer: queued as its own entry (the open stays), flushed later; 400 ends it', async () => {
    const now = { t: T };
    let offline = true;
    const e = engine((path) => (offline && path === '/v1/open' ? 'offline' : ok(path)));
    const rt = runtime(now, DIRECT);
    const { strait, events, s } = make(e, rt);
    await strait.start();
    await settle();
    await strait.screenShown('ProductScreen');
    await settle();
    const queued = JSON.parse(s.data.get('strait.pendingOpens')!);
    expect(queued.map((q: { openId: string; kind: string }) => [q.openId, q.kind])).toEqual([[events[0]!.id, 'direct'], [events[0]!.id, 'screen']]);
    expect(queued[1]).toEqual({ type: 'screen', openId: events[0]!.id, kind: 'screen', screen: 'ProductScreen', platform: 'android', at: T, appVersion: '2.1.0', sdkVersion: expect.any(String) });
    offline = false;
    await strait.flushOpenReports();
    expect(JSON.parse(s.data.get('strait.pendingOpens')!)).toEqual([]);
    const sentNote = screens(e).at(-1)!.body;
    expect(sentNote).toEqual({ publishableKey: 'st_pub_test_x', openId: events[0]!.id, kind: 'screen', screen: 'ProductScreen', platform: 'android', at: T, appVersion: '2.1.0', sdkVersion: expect.any(String) });

    // An engine without ADR 0129 answers 400: done, nothing queued.
    const old = engine((path) => (path === '/v1/open' ? { status: 400, json: { error: 'invalid_kind' } } : ok(path)));
    const b = make(old, runtime(now, DIRECT));
    await b.strait.start();
    await settle();
    await b.strait.screenShown('ProductScreen');
    await settle();
    expect(screens(old)).toHaveLength(1);
    expect(JSON.parse(b.s.data.get('strait.pendingOpens') ?? '[]').filter((q: { kind: string }) => q.kind === 'screen')).toEqual([]);
  });

  it('off or waiting for consent: nothing sent or kept, even after switching on', async () => {
    const now = { t: T };
    const e = engine(ok);
    const rt = runtime(now, DIRECT);
    const { strait } = make(e, rt, store(), { waitForConsent: true });
    await strait.start();
    await settle();
    await strait.screenShown('ProductScreen');
    await strait.setEnabled(true);
    await strait.screenShown('ProductScreen'); // the open came while pending: no link open was reported
    expect(screens(e)).toEqual([]);

    const e2 = engine(ok);
    const b = make(e2, runtime(now, DIRECT));
    await b.strait.start();
    await settle();
    await b.strait.setEnabled(false);
    await b.strait.screenShown('ProductScreen');
    await b.strait.setEnabled(true);
    await b.strait.screenShown('ProductScreen'); // opting out forgot the open
    expect(screens(e2)).toEqual([]);
    expect(b.s.data.get('strait.pendingOpens') ?? '[]').not.toContain('screen');
  });
});

describe('screenShown: never ahead of its open (B29 R1)', () => {
  const opens = (e: ReturnType<typeof engine>) => e.sent.filter((x) => x.path === '/v1/open').map((x) => [x.body.openId, x.body.kind]);
  const queueOf = (s: ReturnType<typeof store>) =>
    JSON.parse(s.data.get('strait.pendingOpens') ?? '[]').map((q: { openId: string; kind: string }) => [q.openId, q.kind]);
  const offlineOpen = async (reply: (path: string, body: Record<string, unknown>) => { status: number; json: object } | 'offline') => {
    const now = { t: T };
    let mode: 'offline' | 'live' = 'offline';
    const e = engine((path, body) => (mode === 'offline' && path === '/v1/open' ? 'offline' : reply(path, body)));
    const c = make(e, runtime(now, DIRECT));
    await c.strait.start();
    await settle();
    return { ...c, e, now, live: () => void (mode = 'live') };
  };

  it('(a) the open queued offline: no screen request, the note is queued behind the open', async () => {
    const { strait, e, s, events } = await offlineOpen(ok);
    await strait.screenShown('ProductScreen');
    await settle();
    expect(screens(e)).toEqual([]);
    expect(queueOf(s)).toEqual([[events[0]!.id, 'direct'], [events[0]!.id, 'screen']]);
  });

  it('(b) the engine back: the open goes before the note, both leave the queue', async () => {
    const { strait, e, s, events, live } = await offlineOpen(ok);
    await strait.screenShown('ProductScreen');
    await settle();
    const before = e.sent.length;
    live();
    await strait.flushOpenReports();
    const id = events[0]!.id;
    expect(e.sent.slice(before).map((x) => [x.body.openId, x.body.kind])).toEqual([[id, 'direct'], [id, 'screen']]);
    expect(queueOf(s)).toEqual([]);
  });

  it('(c) the open fails again (5xx), the note would succeed: the note is not sent and stays', async () => {
    const { strait, e, s, events, live } = await offlineOpen((path, body) => (path === '/v1/open' && body.kind !== 'screen' ? { status: 503, json: {} } : ok(path)));
    await strait.screenShown('ProductScreen');
    await settle();
    live();
    await strait.flushOpenReports();
    expect(screens(e)).toEqual([]);
    expect(queueOf(s)).toEqual([[events[0]!.id, 'direct'], [events[0]!.id, 'screen']]);
  });

  it('(c) a note saved ahead of its open waits for it, even when it comes first in the queue', async () => {
    const now = { t: T };
    const s = store();
    const note = { type: 'screen', openId: 'o-1', kind: 'screen', screen: 'ProductScreen', platform: 'android', at: T };
    const open = { openId: 'o-1', kind: 'direct', route: 'app_link', appState: 'cold', platform: 'android', matched: true, firstLaunch: false, at: T };
    s.data.set('strait.pendingOpens', JSON.stringify([note, open]));
    let openUp = false;
    const e = engine((path, body) => (path === '/v1/open' && body.kind !== 'screen' && !openUp ? { status: 503, json: {} } : ok(path)));
    const { strait } = make(e, runtime(now), s);
    await strait.flushOpenReports();
    expect(screens(e)).toEqual([]);
    expect(queueOf(s)).toEqual([['o-1', 'screen'], ['o-1', 'direct']]);

    // The open gets through: it leaves, the note stays one more round, then goes.
    openUp = true;
    const ok2 = engine(ok);
    const b = make(ok2, runtime(now), s);
    await b.strait.flushOpenReports();
    expect(opens(ok2)).toEqual([['o-1', 'direct']]);
    expect(queueOf(s)).toEqual([['o-1', 'screen']]);
    await b.strait.flushOpenReports();
    expect(opens(ok2)).toEqual([['o-1', 'direct'], ['o-1', 'screen']]);
    expect(queueOf(s)).toEqual([]);
  });

  it('(d) the open sent fine (not queued): the note goes at once', async () => {
    const now = { t: T };
    const e = engine(ok);
    const { strait, events, s } = make(e, runtime(now, DIRECT));
    await strait.start();
    await settle();
    await strait.screenShown('ProductScreen');
    expect(opens(e)).toEqual([[events[0]!.id, 'direct'], [events[0]!.id, 'screen']]);
    expect(queueOf(s)).toEqual([]);
  });

  it('(e) off or waiting for consent with an open queued: nothing sent, nothing added', async () => {
    const { strait, e, s, events } = await offlineOpen(ok);
    await strait.setEnabled(false);
    await strait.screenShown('ProductScreen');
    await settle();
    expect(screens(e)).toEqual([]);
    expect(queueOf(s)).toEqual([]);

    const now = { t: T };
    const pending = engine(ok);
    const p = make(pending, runtime(now, DIRECT), store(), { waitForConsent: true });
    await p.strait.start();
    await settle();
    await p.strait.screenShown('ProductScreen');
    expect(screens(pending)).toEqual([]);
    expect(queueOf(p.s)).toEqual([]);
    expect(events).toHaveLength(1);
  });
});

describe('screenShown: an open still being sent counts as pending (B29 R1, ADR 0013)', () => {
  const queueOf = (s: ReturnType<typeof store>) =>
    JSON.parse(s.data.get('strait.pendingOpens') ?? '[]').map((q: { openId: string; kind: string }) => [q.openId, q.kind]);
  /** The engine holds its answer to the first open report until release(status). */
  const heldOpen = async (url = DIRECT) => {
    const now = { t: T };
    let release!: (status: number) => void;
    const held = new Promise<number>((r) => (release = r));
    let first = true;
    const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
    const fetch = (async (u: string, init?: { body?: string }) => {
      const path = new URL(u).pathname;
      const body = init?.body ? JSON.parse(init.body) : {};
      sent.push({ path, body });
      const isOpen = (path === '/v1/open' && body.kind !== 'screen') || path === '/v1/resolve';
      const status = isOpen && first ? ((first = false), await held) : path === '/v1/resolve' ? 200 : 202;
      const json = path === '/v1/resolve' ? { matched: true, recorded: true, longUrl: 'https://shop.example/p/1', clickId: CLICK } : { ok: true };
      return { ok: status < 300, status, json: async () => json, headers: { get: () => null } } as unknown as Response;
    }) as unknown as typeof fetch;
    const c = make({ fetch, sent }, runtime(now, url));
    void c.strait.start(); // a short link: start() itself waits for the held resolve
    await settle();
    return { ...c, e: { fetch, sent }, release };
  };

  it('(a) open in flight: no note yet; the open answered 2xx: the note goes right after it', async () => {
    const { strait, e, s, events, release } = await heldOpen();
    const done = strait.screenShown('ProductScreen');
    await settle();
    expect(screens(e)).toEqual([]);
    release(202);
    await done;
    const id = events[0]!.id;
    expect(e.sent.filter((x) => x.path === '/v1/open').map((x) => [x.body.openId, x.body.kind])).toEqual([[id, 'direct'], [id, 'screen']]);
    expect(queueOf(s)).toEqual([]);
  });

  it('(a) a short link: the note waits for the resolve (the open report) to be answered', async () => {
    const { strait, e, release } = await heldOpen('https://acme.strait.link/sale');
    const done = strait.screenShown('Sale');
    await settle();
    expect(screens(e)).toEqual([]);
    release(200);
    await done;
    expect(screens(e)).toHaveLength(1);
  });

  it('(b) the open in flight then fails (5xx): the note is not sent, the queue holds open then note', async () => {
    const { strait, e, s, events, release } = await heldOpen();
    const done = strait.screenShown('ProductScreen');
    await settle();
    release(503);
    await done;
    expect(screens(e)).toEqual([]);
    expect(queueOf(s)).toEqual([[events[0]!.id, 'direct'], [events[0]!.id, 'screen']]);
  });

  it('(c) the open in flight answered 4xx (done): the note goes', async () => {
    const { strait, e, s, release } = await heldOpen();
    const done = strait.screenShown('ProductScreen');
    await settle();
    release(400);
    await done;
    expect(screens(e)).toHaveLength(1);
    expect(queueOf(s)).toEqual([]);
  });
});
