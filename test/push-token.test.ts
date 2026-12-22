import { describe, expect, it } from 'vitest';
import { createStrait, isUninstallCheck, type KeyValueStore, type StraitRuntime } from '../src/index.js';
import { installTapValue, pushTokenDue, pushTokenValue } from '../src/core.js';

// Contract B33 (shared-spec ADR 0017, engine ADR 0271): setPushToken for uninstall tracking.

const DAY = 86_400_000;
const T0 = 1_800_000_000_000;
const TAP = '7b0c6a7e-3d1f-4b7a-9c2e-1f0a2b3c4d5e';
const TOKEN = 'fcm_token_aaaaaaaaaaaaaaaaaaaa:APA91b';

function setup(o: { platform?: 'ios' | 'android' | 'other'; status?: number } = {}) {
  let now = T0;
  const data = new Map<string, string>();
  const storage: KeyValueStore = { getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  const fetch = (async (url: string, init?: { body?: string }) => {
    const path = new URL(url).pathname;
    sent.push({ path, body: init?.body ? JSON.parse(init.body) : {} });
    const status = path === '/v1/push-token' ? (o.status ?? 202) : 202;
    return { ok: status < 300, status, json: async () => ({ ok: true, recorded: true }), headers: { get: () => null } } as unknown as Response;
  }) as unknown as typeof globalThis.fetch;
  const runtime: StraitRuntime = {
    platform: () => o.platform ?? 'android',
    collectDevice: () => ({ screenWidth: 411, pixelRatio: 2.625, language: 'en', timezone: 'Asia/Kolkata' }),
    getInstallReferrer: async () => null,
    getInitialURL: async () => null,
    onURL: () => () => undefined,
    onAppState: () => () => undefined,
    now: () => now,
  };
  const strait = createStrait({ publishableKey: 'st_pub_test_x', endpoint: 'https://acme.strait.link', runtime, fetch, storage, appVersion: '2.1.0' });
  const pushes = () => sent.filter((c) => c.path === '/v1/push-token').map((c) => c.body);
  return { strait, data, pushes, tick: (ms: number) => (now += ms) };
}

describe('setPushToken (B33)', () => {
  it('sends the token with the install tap and versions, once; again after 24 h; a new token carries the old one', async () => {
    const { strait, data, pushes, tick } = setup();
    data.set('strait.installTap', installTapValue(TAP, T0 - DAY));
    await strait.setPushToken(TOKEN);
    await strait.setPushToken(TOKEN);
    expect(pushes()).toEqual([expect.objectContaining({ publishableKey: 'st_pub_test_x', platform: 'android', token: TOKEN, clickId: TAP, appVersion: '2.1.0' })]);
    expect(pushes()[0]).not.toHaveProperty('previousToken');
    expect(JSON.parse(data.get('strait.pushToken')!)).toEqual({ token: TOKEN, at: T0 });
    tick(DAY - 1);
    await strait.setPushToken(TOKEN);
    expect(pushes()).toHaveLength(1);
    tick(1);
    await strait.setPushToken(TOKEN);
    expect(pushes()).toHaveLength(2);
    await strait.setPushToken('fcm_token_bbbbbbbbbbbbbbbbbbbb:APA91b');
    expect(pushes()[2]).toMatchObject({ token: 'fcm_token_bbbbbbbbbbbbbbbbbbbb:APA91b', previousToken: TOKEN });
  });

  it('a failed send is not remembered (the next call retries); no install tap = no clickId', async () => {
    const { strait, data, pushes } = setup({ status: 503 });
    await strait.setPushToken(TOKEN);
    await strait.setPushToken(TOKEN);
    expect(pushes()).toHaveLength(2);
    expect(pushes()[0]).not.toHaveProperty('clickId');
    expect(data.get('strait.pushToken')).toBeUndefined();
  });

  it('opted out: nothing is sent; opting out forgets a sent token once (engine and storage)', async () => {
    const { strait, data, pushes } = setup({ platform: 'ios' });
    await strait.setPushToken('a'.repeat(64));
    await strait.setEnabled(false);
    expect(pushes()[1]).toEqual({ publishableKey: 'st_pub_test_x', platform: 'ios', token: 'a'.repeat(64), forget: true });
    expect(data.get('strait.pushToken')).toBe('');
    await strait.setPushToken('a'.repeat(64));
    await strait.setEnabled(false);
    expect(pushes()).toHaveLength(2);
  });

  it('blank tokens and unknown platforms send nothing', async () => {
    const other = setup({ platform: 'other' });
    await other.strait.setPushToken(TOKEN);
    const blank = setup();
    await blank.strait.setPushToken('  ');
    expect([...other.pushes(), ...blank.pushes()]).toEqual([]);
  });

  it('pushTokenDue and isUninstallCheck', () => {
    expect(pushTokenDue(null, TOKEN, T0)).toEqual({ send: true });
    expect(pushTokenDue('not json', TOKEN, T0)).toEqual({ send: true });
    expect(pushTokenDue(pushTokenValue(TOKEN, T0), TOKEN, T0 + 1)).toEqual({ send: false });
    expect(pushTokenDue(pushTokenValue(TOKEN, T0), TOKEN, T0 - 1)).toEqual({ send: true }); // clock went back
    expect(pushTokenDue(pushTokenValue('old_token_000000000000', T0), TOKEN, T0)).toEqual({ send: true, previousToken: 'old_token_000000000000' });
    expect(isUninstallCheck({ strait_uninstall_check: '1' })).toBe(true);
    expect(isUninstallCheck({ title: 'Sale' })).toBe(false);
    expect(isUninstallCheck(null)).toBe(false);
  });
});
