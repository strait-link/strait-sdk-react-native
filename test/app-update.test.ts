import { describe, expect, it, vi } from 'vitest';
import { createStrait, type KeyValueStore, type LinkEvent, type StraitRuntime, type UpdateRequiredInfo } from '../src/index.js';
import { compareAppVersions, pendingUpdateLinkDue, replyAppUpdate, updateRequired, updateSheetWords, UPDATE_LINK_TTL_MS } from '../src/core.js';
import { attachUpdateSheet, reactNativeUpdatePrompt } from '../src/update-prompt.js';

// J15: a link answer carries `appUpdate.<ios|android> = { minVersion, storeUrl? }` when the workspace set a minimum
// app version (Dashboard, Apps page). An app older than that gets an update prompt instead of the link.

describe('compareAppVersions (pure)', () => {
  it('compares the leading numeric part segment by segment, missing = 0', () => {
    expect(compareAppVersions('3.9', '3.10')).toBeLessThan(0);
    expect(compareAppVersions('3.10', '3.9')).toBeGreaterThan(0);
    expect(compareAppVersions('4', '4.0.0')).toBe(0);
    expect(compareAppVersions('4.0.0', '4')).toBe(0);
    expect(compareAppVersions('3.10.1-beta', '3.10.1')).toBe(0);
    expect(compareAppVersions('3.10.1-beta', '3.10.2')).toBeLessThan(0);
    expect(compareAppVersions('10.0', '9.99.99')).toBeGreaterThan(0);
    expect(compareAppVersions(' 2.1 ', '2.1')).toBe(0);
    expect(compareAppVersions('2.1 (45)', '2.1.0')).toBe(0);
  });
  it('garbage or a missing version gives null (never "too old")', () => {
    for (const bad of ['', 'beta', 'v3.1', '.3', null, undefined, 42, {}]) {
      expect(compareAppVersions(bad, '3.0')).toBeNull();
      expect(compareAppVersions('3.0', bad)).toBeNull();
    }
  });
});

describe('replyAppUpdate (pure)', () => {
  const reply = {
    ios: { minVersion: '3.10', storeUrl: 'https://apps.apple.com/app/id1234567890' },
    android: { minVersion: '3.9' },
  };
  it("picks this OS's entry", () => {
    expect(replyAppUpdate(reply, 'ios')).toEqual({ minVersion: '3.10', storeUrl: 'https://apps.apple.com/app/id1234567890' });
    expect(replyAppUpdate(reply, 'android')).toEqual({ minVersion: '3.9' });
    expect(replyAppUpdate(reply, 'other')).toBeNull();
  });
  it('absent or malformed = null; a non-https store URL is dropped', () => {
    expect(replyAppUpdate(undefined, 'ios')).toBeNull();
    expect(replyAppUpdate('x', 'ios')).toBeNull();
    expect(replyAppUpdate({ ios: { storeUrl: 'https://a' } }, 'ios')).toBeNull();
    expect(replyAppUpdate({ ios: { minVersion: 3 } }, 'ios')).toBeNull();
    expect(replyAppUpdate({ ios: { minVersion: 'abc' } }, 'ios')).toBeNull();
    expect(replyAppUpdate({ android: { minVersion: '2', storeUrl: 'javascript:alert(1)' } }, 'android')).toEqual({ minVersion: '2' });
  });
});

describe('updateRequired (pure)', () => {
  const reply = { android: { minVersion: '3.10', storeUrl: 'https://play.google.com/store/apps/details?id=in.hilltopshoes.app' } };
  it('too old gives the info for the hook', () => {
    expect(updateRequired(reply, 'android', '3.9.2', 'https://shop.example/p/1')).toEqual({
      appVersion: '3.9.2', minVersion: '3.10', storeUrl: 'https://play.google.com/store/apps/details?id=in.hilltopshoes.app', url: 'https://shop.example/p/1',
    });
  });
  it('new enough, unknown app version or no minimum = null', () => {
    expect(updateRequired(reply, 'android', '3.10', 'u')).toBeNull();
    expect(updateRequired(reply, 'android', '4', 'u')).toBeNull();
    expect(updateRequired(reply, 'android', undefined, 'u')).toBeNull();
    expect(updateRequired(reply, 'android', 'nightly', 'u')).toBeNull();
    expect(updateRequired(reply, 'ios', '1.0', 'u')).toBeNull();
    expect(updateRequired(undefined, 'android', '1.0', 'u')).toBeNull();
  });
});

describe('updateSheetWords (pure)', () => {
  it('the book words, per OS, with and without the app name', () => {
    expect(updateSheetWords('ios', 'Hilltop Shoes')).toEqual({
      title: 'Update the app to see this',
      message: 'This page needs a newer Hilltop Shoes app. It takes about a minute.',
      update: 'Update in the App Store',
      notNow: 'Not now',
    });
    expect(updateSheetWords('android').update).toBe('Update on Google Play');
    expect(updateSheetWords('android', '  ').message).toBe('This page needs a newer version of this app. It takes about a minute.');
  });
});

describe('reactNativeUpdatePrompt (default prompt)', () => {
  const info: UpdateRequiredInfo = { appVersion: '3.9', minVersion: '3.10', storeUrl: 'https://apps.apple.com/app/id1', url: 'https://shop.example/p/1' };
  const rn = () => ({ Alert: { alert: vi.fn() }, Linking: { openURL: vi.fn(async () => true) }, Platform: { OS: 'ios' } });
  it('without a mounted sheet: an Alert with the same words; the button opens the store', () => {
    const m = rn();
    reactNativeUpdatePrompt(m)(info);
    expect(m.Alert.alert).toHaveBeenCalledOnce();
    const [title, message, buttons] = m.Alert.alert.mock.calls[0]!;
    expect(title).toBe('Update the app to see this');
    expect(message).toBe('This page needs a newer version of this app. It takes about a minute.');
    expect(buttons.map((b: { text: string }) => b.text)).toEqual(['Not now', 'Update in the App Store']);
    buttons[1].onPress();
    expect(m.Linking.openURL).toHaveBeenCalledWith('https://apps.apple.com/app/id1');
  });
  it('a mounted StraitUpdateSheet takes it instead of the Alert', () => {
    const m = rn();
    const shown: UpdateRequiredInfo[] = [];
    const detach = attachUpdateSheet((i) => shown.push(i));
    reactNativeUpdatePrompt(m)(info);
    expect(shown).toEqual([info]);
    expect(m.Alert.alert).not.toHaveBeenCalled();
    detach();
    reactNativeUpdatePrompt(m)(info);
    expect(m.Alert.alert).toHaveBeenCalledOnce();
  });
  it('no store URL: nothing drawn, a log line only', () => {
    const m = rn();
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    reactNativeUpdatePrompt(m)({ ...info, storeUrl: undefined });
    expect(m.Alert.alert).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});

// ── The gate inside createStrait ───────────────────────────────────────────

const LINK = 'https://acme.strait.link/sale';
const UPDATE = { android: { minVersion: '3.10', storeUrl: 'https://play.google.com/store/apps/details?id=in.hilltopshoes.app' } };

const NOW = 1_800_000_000_000;
function runtime(platform: 'ios' | 'android', prompt?: (i: UpdateRequiredInfo) => void, now = NOW) {
  let urlCb: ((u: string) => void) | null = null;
  const rt: StraitRuntime = {
    platform: () => platform,
    collectDevice: () => ({ screenWidth: 411, pixelRatio: 2.6, language: 'en', timezone: 'Asia/Kolkata' }),
    getInstallReferrer: async () => (platform === 'android' ? 'strait_link=lnk_1' : null),
    getInitialURL: async () => null,
    onURL: (cb) => ((urlCb = cb), () => (urlCb = null)),
    onAppState: () => () => undefined,
    now: () => now,
    ...(prompt ? { updatePrompt: prompt } : {}),
  };
  return { rt, open: (u: string) => urlCb?.(u) };
}
function store(firstLaunchDone = true): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>(firstLaunchDone ? [['strait.deferredChecked', '1']] : []);
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}
function engine(reply: (path: string) => object, calls: Array<{ path: string; body: any }> = []) {
  return (async (url: string, init?: { body?: string }) => {
    calls.push({ path: new URL(url).pathname, body: init?.body ? JSON.parse(init.body) : undefined });
    const json = reply(new URL(url).pathname);
    return { ok: true, status: 200, json: async () => json, headers: { get: () => null } } as unknown as Response;
  }) as unknown as typeof fetch;
}
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); };
const resolved = (extra: object = {}) => ({ matched: true, recorded: true, longUrl: 'https://shop.example/p/1', linkId: 'lnk_1', ...extra });

async function launch(opts: {
  platform?: 'ios' | 'android';
  appVersion?: string;
  reply: (path: string) => object;
  hook?: (i: UpdateRequiredInfo) => void;
  prompt?: (i: UpdateRequiredInfo) => void;
  firstLaunchDone?: boolean;
  storage?: ReturnType<typeof store>;
  now?: number;
  waitForConsent?: boolean;
}) {
  const { rt, open } = runtime(opts.platform ?? 'android', opts.prompt, opts.now);
  const events: LinkEvent[] = [];
  const calls: Array<{ path: string; body: any }> = [];
  const storage = opts.storage ?? store(opts.firstLaunchDone ?? true);
  const strait = createStrait({
    publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime: rt, fetch: engine(opts.reply, calls),
    storage, appVersion: opts.appVersion, waitForConsent: opts.waitForConsent,
    ...(opts.hook ? { onUpdateRequired: opts.hook } : {}),
  });
  strait.onLink((e) => events.push(e));
  await strait.start();
  await settle();
  return { strait, events, open, storage, calls };
}

describe('the update gate (createStrait)', () => {
  it('too old: the link is not handed to onLink; the hook runs for every withheld link (L43-2)', async () => {
    const hook = vi.fn();
    const { events, open } = await launch({ appVersion: '3.9', hook, reply: () => resolved({ appUpdate: UPDATE }) });
    open(LINK);
    await settle();
    open(LINK);
    await settle();
    expect(events).toEqual([]);
    expect(hook).toHaveBeenCalledTimes(2);
    expect(hook).toHaveBeenCalledWith({
      appVersion: '3.9', minVersion: '3.10', storeUrl: 'https://play.google.com/store/apps/details?id=in.hilltopshoes.app', url: 'https://shop.example/p/1',
    });
  });

  it('no hook: the runtime draws the default prompt, once per launch', async () => {
    const prompt = vi.fn();
    const { events, open } = await launch({ appVersion: '3.9', prompt, reply: () => resolved({ appUpdate: UPDATE }) });
    open(LINK);
    await settle();
    open(LINK);
    await settle();
    expect(events).toEqual([]);
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('the hook wins over the default prompt', async () => {
    const prompt = vi.fn();
    const hook = vi.fn();
    const { open } = await launch({ appVersion: '3.9', hook, prompt, reply: () => resolved({ appUpdate: UPDATE }) });
    open(LINK);
    await settle();
    expect(hook).toHaveBeenCalledOnce();
    expect(prompt).not.toHaveBeenCalled();
  });

  it('new enough, no appUpdate, the other OS only, or an unknown app version: onLink as before', async () => {
    for (const o of [
      { appVersion: '3.10', reply: () => resolved({ appUpdate: UPDATE }) },
      { appVersion: '1.0', reply: () => resolved() },
      { appVersion: '1.0', reply: () => resolved({ appUpdate: { ios: { minVersion: '9' } } }) },
      { appVersion: undefined, reply: () => resolved({ appUpdate: UPDATE }) },
    ]) {
      const hook = vi.fn();
      const { events, open } = await launch({ ...o, hook });
      open(LINK);
      await settle();
      expect(events.map((e) => e.url)).toEqual(['https://shop.example/p/1']);
      expect(hook).not.toHaveBeenCalled();
    }
  });

  it('an unmatched answer is delivered as before (nothing to open)', async () => {
    const hook = vi.fn();
    const { events, open } = await launch({ appVersion: '1.0', hook, reply: () => ({ matched: false, reason: 'not_found', recorded: true, appUpdate: UPDATE }) });
    open(LINK);
    await settle();
    expect(events.map((e) => e.reason)).toEqual(['not_found']);
    expect(hook).not.toHaveBeenCalled();
  });

  it('opted out: the /v1/lookup answer is gated too', async () => {
    const hook = vi.fn();
    const { strait, events, open, storage } = await launch({
      appVersion: '1.0', hook,
      reply: (p) => (p === '/v1/lookup' ? { matched: true, longUrl: 'https://shop.example/p/1', appUpdate: UPDATE } : resolved()),
    });
    await strait.setEnabled(false);
    open(LINK);
    await settle();
    expect(events).toEqual([]);
    expect(hook).toHaveBeenCalledOnce();
    expect(storage.data.get(KEY) ?? '').toBe(''); // off: the link is not kept (F43-1)
  });

  it('deferred: a /v1/referrer (Android) or /v1/match (iPhone) match is gated', async () => {
    const hookA = vi.fn();
    const a = await launch({
      appVersion: '3.9', hook: hookA, firstLaunchDone: false,
      reply: (p) => (p === '/v1/referrer' ? { matched: true, longUrl: 'https://shop.example/p/2', linkId: 'lnk_1', appUpdate: UPDATE } : { ok: true }),
    });
    expect(a.events).toEqual([]);
    expect(hookA).toHaveBeenCalledWith(expect.objectContaining({ minVersion: '3.10', url: 'https://shop.example/p/2' }));

    const hookI = vi.fn();
    const i = await launch({
      platform: 'ios', appVersion: '2', hook: hookI, firstLaunchDone: false,
      reply: (p) => (p === '/v1/match' ? { matched: true, longUrl: 'https://shop.example/p/3', appUpdate: { ios: { minVersion: '3' } } } : { ok: true }),
    });
    expect(i.events).toEqual([]);
    expect(hookI).toHaveBeenCalledWith({ appVersion: '2', minVersion: '3', url: 'https://shop.example/p/3' });
  });
});

// ── F43-1: "Strait keeps the link for a day" (book frame J15, contract B30) ──

const KEY = 'strait.pendingUpdateLink';
const kept = (url: string, at: number, minVersion: string) => JSON.stringify({ url, at, minVersion });

describe('pendingUpdateLinkDue (pure)', () => {
  const at = NOW;
  const s = kept('https://shop.example/p/1', at, '3.10');
  it('due when new enough inside 24 h', () => {
    expect(UPDATE_LINK_TTL_MS).toBe(86_400_000);
    expect(pendingUpdateLinkDue(s, '3.10', at)).toBe('https://shop.example/p/1');
    expect(pendingUpdateLinkDue(s, '3.10.0', at + UPDATE_LINK_TTL_MS - 1)).toBe('https://shop.example/p/1');
    expect(pendingUpdateLinkDue(s, '4', at + 1)).toBe('https://shop.example/p/1');
  });
  it('null when still too old, expired, clock moved back or invalid', () => {
    expect(pendingUpdateLinkDue(s, '3.9.9', at + 1)).toBeNull();
    expect(pendingUpdateLinkDue(s, undefined, at + 1)).toBeNull();
    expect(pendingUpdateLinkDue(s, '3.10', at + UPDATE_LINK_TTL_MS)).toBeNull();
    expect(pendingUpdateLinkDue(s, '3.10', at - 1)).toBeNull();
    for (const bad of [null, '', '{', 'null', '[]', kept('', at, '3.10'), JSON.stringify({ url: 'u', at: String(at), minVersion: '3' }), JSON.stringify({ url: 'u', minVersion: '3' }), JSON.stringify({ url: 'u', at })]) {
      expect(pendingUpdateLinkDue(bad, '9', at + 1)).toBeNull();
    }
  });
});

describe('the update gate keeps the link for a day (F43-1)', () => {
  const tooOld = () => resolved({ appUpdate: UPDATE });

  it('keeps the withheld link; a later withheld link replaces it (the newest tap wins)', async () => {
    const reply = vi.fn((_p: string) => resolved({ appUpdate: UPDATE }));
    const { open, storage } = await launch({ appVersion: '3.9', hook: vi.fn(), reply });
    open(LINK);
    await settle();
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual({ url: 'https://shop.example/p/1', at: NOW, minVersion: '3.10' });
    reply.mockImplementation(() => resolved({ longUrl: 'https://shop.example/p/9', appUpdate: UPDATE }));
    open(LINK);
    await settle();
    expect(JSON.parse(storage.data.get(KEY)!)).toEqual({ url: 'https://shop.example/p/9', at: NOW, minVersion: '3.10' });
  });

  it('the built-in sheet case keeps it too', async () => {
    const { open, storage } = await launch({ appVersion: '3.9', prompt: vi.fn(), reply: tooOld });
    open(LINK);
    await settle();
    expect(JSON.parse(storage.data.get(KEY)!).url).toBe('https://shop.example/p/1');
  });

  it('after the update, the next start delivers it once, as a direct open, before any other link', async () => {
    const storage = store();
    const first = await launch({ appVersion: '3.9', hook: vi.fn(), reply: tooOld, storage });
    first.open(LINK);
    await settle();
    const next = await launch({ appVersion: '3.10', reply: tooOld, storage, now: NOW + 60_000 });
    expect(next.events.map((e) => [e.kind, e.matched, e.url])).toEqual([['direct', true, 'https://shop.example/p/1']]);
    expect(storage.data.get(KEY)).toBe('');
    const opens = next.calls.filter((c) => c.path === '/v1/open').map((c) => [c.body.kind, c.body.url]);
    expect(opens).toEqual([['direct', 'https://shop.example/p/1']]);
    const again = await launch({ appVersion: '3.10', reply: tooOld, storage, now: NOW + 120_000 });
    expect(again.events).toEqual([]);
  });

  it('still too old on the next start: nothing delivered, the link stays (inside 24 h)', async () => {
    const storage = store();
    storage.data.set(KEY, kept('https://shop.example/p/1', NOW, '3.10'));
    const next = await launch({ appVersion: '3.9.5', reply: tooOld, storage, now: NOW + 1000 });
    expect(next.events).toEqual([]);
    expect(storage.data.get(KEY)).toBe(kept('https://shop.example/p/1', NOW, '3.10'));
  });

  it('expired (24 h) or invalid: cleared, nothing delivered', async () => {
    for (const value of [kept('https://shop.example/p/1', NOW - UPDATE_LINK_TTL_MS, '3.10'), '{oops', kept('', NOW, '3.10')]) {
      const storage = store();
      storage.data.set(KEY, value);
      const next = await launch({ appVersion: '4', reply: tooOld, storage });
      expect(next.events).toEqual([]);
      expect(storage.data.get(KEY)).toBe('');
    }
  });

  it('L43-2: after the first sheet, a later gated link calls the hook again and replaces the kept link; a link that needs no update is delivered', async () => {
    const hook = vi.fn();
    const reply = vi.fn((_p: string) => resolved({ appUpdate: UPDATE }));
    const { events, open, storage } = await launch({ appVersion: '3.9', hook, reply });
    open(LINK);
    await settle();
    reply.mockImplementation(() => resolved({ longUrl: 'https://shop.example/p/2', appUpdate: UPDATE }));
    open(LINK);
    await settle();
    expect(hook).toHaveBeenCalledTimes(2);
    expect(hook.mock.calls[1]![0].url).toBe('https://shop.example/p/2');
    expect(JSON.parse(storage.data.get(KEY)!).url).toBe('https://shop.example/p/2');
    reply.mockImplementation(() => resolved({ longUrl: 'https://shop.example/p/3' }));
    open(LINK);
    await settle();
    expect(events.map((e) => e.url)).toEqual(['https://shop.example/p/3']);
  });

  it('off: setEnabled(false) clears it; waitForConsent pending keeps and delivers nothing', async () => {
    const storage = store();
    const a = await launch({ appVersion: '3.9', hook: vi.fn(), reply: tooOld, storage });
    a.open(LINK);
    await settle();
    expect(storage.data.get(KEY)).toBeTruthy();
    await a.strait.setEnabled(false);
    expect(storage.data.get(KEY)).toBe('');

    const s2 = store();
    s2.data.set(KEY, kept('https://shop.example/p/1', NOW, '3.10'));
    const b = await launch({ appVersion: '3.10', reply: tooOld, storage: s2, waitForConsent: true });
    expect(b.events).toEqual([]);
    expect(s2.data.get(KEY)).toBe(kept('https://shop.example/p/1', NOW, '3.10'));

    const s3 = store();
    const c = await launch({ appVersion: '3.9', hook: vi.fn(), reply: tooOld, storage: s3, waitForConsent: true });
    c.open(LINK);
    await settle();
    expect(s3.data.get(KEY)).toBeUndefined();
  });
});
