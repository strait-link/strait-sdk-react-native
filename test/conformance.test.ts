import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AppStateTracker, browserScreenWidth, portraitScreenWidth, classifyUrl, normalizeLinkHosts, parseStraitClick, parseStraitLink,
  pruneOpenQueue, shouldRetryReport, splitUrl, takeClickId, eventClickId, replyClickId, reportUrl, staleTap, parseHandoffUrl, deviceClassForSize, firstLaunchState, retryDelayMs, installReferrerField, userIdField,
  ATTRIBUTION_WINDOW_MS, INSTALL_REFERRER_MAX, USER_ID_MAX, screenNote, SCREEN_WINDOW_MS, pendingUpdateLinkDue, UPDATE_LINK_TTL_MS, OPEN_QUEUE_MAX, OPEN_QUEUE_MAX_AGE_MS, RESUME_WINDOW_MS, TRANSIENT_PAUSE_MS,
} from '../src/core.js';

/** Shared cross-SDK contract (shared-spec/conformance-vectors.json). */
const v = JSON.parse(readFileSync(new URL('./conformance-vectors.json', import.meta.url), 'utf8'));

// Groups and constants this branch does not implement, by name (never by ignoring unknown keys).
const NOT_HERE = ['returnNote', 'RETURN_DAYS', 'DAY_MS']; // B28 not on this branch (held for the privacy wording OK)

describe('conformance vectors', () => {
  it('constants', () => {
    const expected = Object.fromEntries(Object.entries(v.constants).filter(([k]) => !NOT_HERE.includes(k)));
    expect({ RESUME_WINDOW_MS, TRANSIENT_PAUSE_MS, OPEN_QUEUE_MAX, OPEN_QUEUE_MAX_AGE_MS, ATTRIBUTION_WINDOW_MS, INSTALL_REFERRER_MAX, USER_ID_MAX, SCREEN_WINDOW_MS, UPDATE_LINK_TTL_MS }).toEqual(expected);
  });
  it('every vector group is tested or listed as not on this branch', () => {
    const groups = Object.keys(v).filter((k) => Array.isArray(v[k]));
    expect(groups.filter((g) => NOT_HERE.includes(g))).toEqual(['returnNote']);
  });
  it.each(v.pendingUpdateLinkDue)('pendingUpdateLinkDue (B30): $name', ({ stored, appVersion, now, expected }) => {
    expect(pendingUpdateLinkDue(stored, appVersion, now)).toBe(expected);
  });
  it.each(v.screenNote)('screenNote: $name', ({ screen, last, now, expected }) => {
    expect(screenNote(screen, last, now)).toEqual(expected);
  });
  it.each(v.userId)('userIdField (B27): $name', ({ input, expected }) => {
    expect(userIdField(input)).toEqual(expected);
  });
  it.each(v.installReferrer)('installReferrerField (B26) #%#', ({ input, expected }) => {
    expect(installReferrerField(input)).toBe(expected);
  });
  it.each(v.firstLaunchState)('firstLaunchState: $name', ({ flag, stored, installTime, expected }) => {
    expect(firstLaunchState(flag, stored, installTime)).toEqual(expected);
  });

  it.each(v.eventClickId)('eventClickId: $name', ({ stored, now, explicit, expected }) => {
    expect(eventClickId(stored, now, explicit)).toBe(expected);
  });
  it.each(v.replyClickId)('replyClickId: $name', ({ reply, fallback, expected }) => {
    expect(replyClickId(reply, fallback)).toBe(expected);
  });
  it.each(v.reportUrl)('reportUrl($input)', ({ input, expected }) => {
    expect(reportUrl(input)).toBe(expected);
  });
  it.each(v.staleTap)('staleTap: $name', ({ stored, now, expected }) => {
    expect(staleTap(stored, now)).toBe(expected);
  });
  it.each(v.screenWidth)('browserScreenWidth($logical)', ({ logical, expected }) => {
    expect(browserScreenWidth(logical)).toBe(expected);
  });
  it.each(v.deviceClass)('deviceClassForSize($shortestSide)', ({ shortestSide, expected }) => {
    expect(deviceClassForSize(shortestSide) ?? null).toBe(expected);
  });
  it.each(v.portraitScreenWidth)('portraitScreenWidth($width, $height)', ({ width, height, expected }) => {
    expect(portraitScreenWidth(width, height)).toBe(expected);
  });
  it.each(v.splitUrl)('splitUrl($input)', ({ input, expected }) => {
    expect(splitUrl(input)).toEqual(expected);
  });
  it.each(v.referrer)('parseStraitLink($input)', ({ input, expected }) => {
    expect(parseStraitLink(input)).toBe(expected);
  });
  it.each(v.referrerClick)('parseStraitClick($input)', ({ input, expected }) => {
    expect(parseStraitClick(input)).toBe(expected);
  });
  it.each(v.parseHandoffUrl)('parseHandoffUrl: $name', ({ text, linkHosts, expected }) => {
    expect(parseHandoffUrl(text, linkHosts)).toBe(expected);
  });
  it('vectors v19', () => {
    expect(v.version).toBe(19);
  });
  it.each(v.takeClickId)('takeClickId($input)', ({ input, expected }) => {
    expect(takeClickId(input)).toEqual(expected);
  });
  it.each(v.openQueue)('pruneOpenQueue: $name', ({ now, queue, expected }) => {
    expect(pruneOpenQueue(queue, now).map((r: { openId: string }) => r.openId)).toEqual(expected);
  });
  it.each(v.retry)('shouldRetryReport($status)', ({ status, expected }) => {
    expect(shouldRetryReport(status)).toBe(expected);
  });
  it.each(v.retryDelay)('retryDelayMs: $name', ({ failures, retryAfter, random, expected }) => {
    expect(retryDelayMs(failures, retryAfter, random)).toBe(expected);
  });
  it.each(v.classify)('classifyUrl($raw)', ({ raw, linkHosts, expected }) => {
    expect(classifyUrl(raw, linkHosts)).toEqual(expected);
  });
  it.each(v.linkHosts)('normalizeLinkHosts($endpoint, $linkHosts)', ({ endpoint, linkHosts, expected }) => {
    expect(normalizeLinkHosts(endpoint, linkHosts)).toEqual(expected);
  });
  it.each(v.appState)('AppStateTracker: $name', ({ steps, expected }) => {
    const t = new AppStateTracker();
    const labels: string[] = [];
    for (const [kind, a, b] of steps as Array<[string, string | number, number?]>) {
      if (kind === 'state') t.onState(a as 'active' | 'background' | 'inactive', b as number);
      else labels.push(t.classify(a as number));
    }
    expect(labels).toEqual(expected);
  });
});
