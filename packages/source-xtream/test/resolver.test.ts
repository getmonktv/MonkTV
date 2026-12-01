import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpRouter, createLessonStore, createMemoryKv, Ext } from '@monktv/source-core';
import type { BuildTarget, LessonStore, PlayRequest, ResolveContext, RowView } from '@monktv/source-core';
import type { XtreamCfg } from '../src/descriptor';
import { liveFormat, xtreamResolver } from '../src/resolver';
import { NEVER, PASS, USER, WEB } from './helpers';

const B = 'https://panel.example.test:8443/sub';
const PE = 'p%40ss%2F1';
const ANDROID: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };
const IOS: BuildTarget = { id: 'ios', liveFormats: ['m3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };

let fetchCalls = 0;
const realFetch = globalThis.fetch;
beforeEach(() => { fetchCalls = 0; globalThis.fetch = (() => { fetchCalls++; throw new Error('resolver must not use the network'); }) as never; });
afterEach(() => { globalThis.fetch = realFetch; vi.useRealTimers(); });

function ctxOf(cfg: Partial<XtreamCfg> = {}, target: BuildTarget = WEB, lessons: LessonStore = createLessonStore(createMemoryKv())): ResolveContext<XtreamCfg> {
  const http = createHttpRouter({ fetch: () => { fetchCalls++; return Promise.reject(new Error('no network')); }, canSetForbiddenHeaders: false, corsApplies: false });
  return { cfg: { base: `${B}/`, user: USER, pass: PASS, ...cfg }, target, lessons, http, signal: NEVER };
}
const row = (kind: 'live' | 'movie' | 'series', rid: number, extra: Partial<RowView> = {}): RowView => ({ ref: { source: 'src_a', kind, rid }, name: 'Name', ext: 0, ...extra });
const req = (kind: 'live' | 'movie' | 'series', rid: number, extra: Partial<PlayRequest> = {}, rv: Partial<RowView> = {}): PlayRequest => {
  const r = row(kind, rid, rv);
  return { ref: r.ref, row: r, ...extra };
};

describe('xtream resolver', () => {
  it('live, movie and episode URLs, credentials path-encoded, base kept as typed; zero network', async () => {
    const ctx = ctxOf();
    const live = await xtreamResolver.resolve(req('live', 10001, {}, { logo: 'http://l/x.png' }), ctx);
    expect(live).toMatchObject({
      id: 'src_a|live|10001', url: `${B}/live/u1/${PE}/10001.m3u8`, live: true, hints: { filename: '10001.m3u8' },
      metadata: { title: 'Name', artworkUrl: 'http://l/x.png' }, meta: { monktv: { source: 'src_a', kind: 'live', rid: 10001 } },
    });
    // No refresh: it would only hand the same URL back, and the player would reopen it at once after a 401/403/404.
    expect(live.refresh).toBeUndefined();
    const movie = await xtreamResolver.resolve(req('movie', 7, {}, { ext: Ext.mkv }), ctx);
    expect(movie).toMatchObject({ url: `${B}/movie/u1/${PE}/7.mkv`, live: false, hints: { filename: '7.mkv' } });
    expect((await xtreamResolver.resolve(req('movie', 7, {}, { ext: Ext.mkv, containerExt: Ext.mp4 }), ctx)).url).toBe(`${B}/movie/u1/${PE}/7.mp4`);
    expect((await xtreamResolver.resolve(req('movie', 7, {}, { ext: Ext.other }), ctx)).url).toBe(`${B}/movie/u1/${PE}/7.mp4`);
    const ep = await xtreamResolver.resolve(req('series', 3, { episode: { rid: 5000009, ext: Ext.avi } }), ctx);
    expect(ep).toMatchObject({ id: 'src_a|series|3|e|5000009', url: `${B}/series/u1/${PE}/5000009.avi` });
    await expect(xtreamResolver.resolve(req('series', 3), ctx)).rejects.toThrow(/episode/);
    expect(fetchCalls).toBe(0);
  });

  it.each([
    // [what, cfg, target, expected]
    ['web default', {}, WEB, 'm3u8'],
    ['android default', {}, ANDROID, 'ts'],
    ['hint beats target', { formatHint: 'ts' }, WEB, 'ts'],
    ['user preference beats hint', { formatHint: 'ts', formatPreference: 'm3u8' }, WEB, 'm3u8'],
    ['preference auto → hint', { formatHint: 'ts', formatPreference: 'auto' }, WEB, 'ts'],
    ['outputs never override the target order', { outputs: ['ts'] }, WEB, 'm3u8'],
    ['lying outputs never gate', { outputs: ['m3u8'] }, ANDROID, 'ts'],
    ['empty outputs = all', { outputs: [] }, ANDROID, 'ts'],
    ['outputs break the tie when the target states no order', { outputs: ['ts'] }, { ...WEB, liveFormats: [] }, 'ts'],
    ['a format the target cannot play is skipped', { formatPreference: 'ts' }, IOS, 'm3u8'],
    ['a target without formats: the first playable output', { outputs: ['rtmp', 'ts', 'm3u8'] }, { ...WEB, liveFormats: [] }, 'ts'],
    ['a target without formats and no playable output', { outputs: ['rtmp'] }, { ...WEB, liveFormats: [] }, 'm3u8'],
    ['a target without formats and no outputs', {}, { ...WEB, liveFormats: [] }, 'm3u8'],
    ['a target without formats: the hint beats the outputs', { formatHint: 'ts', outputs: ['m3u8'] }, { ...WEB, liveFormats: [] }, 'ts'],
  ] as const)('format precedence: %s', (_n, cfg, target, want) => {
    expect(liveFormat(req('live', 1), ctxOf(cfg as Partial<XtreamCfg>, target as BuildTarget))).toBe(want);
  });

  it.each([
    // [what, cfg, connectionLimit, target, expected]: one stream on the account → ts (an HLS session outlives stop on the panel)
    ['limit 1, web default', {}, 1, WEB, 'ts'],
    ['limit 1 beats an m3u8 hint (get.php output=m3u8)', { formatHint: 'm3u8' }, 1, WEB, 'ts'],
    ['limit 1, explicit user preference m3u8 still wins', { formatHint: 'm3u8', formatPreference: 'm3u8' }, 1, WEB, 'm3u8'],
    ['limit 1 on a target without ts', {}, 1, IOS, 'm3u8'],
    ['limit 2 keeps the hint', { formatHint: 'm3u8' }, 2, WEB, 'm3u8'],
    ['no limit keeps the target order', {}, Infinity, WEB, 'm3u8'],
  ] as const)('connection limit: %s', (_n, cfg, limit, target, want) => {
    const ctx = { ...ctxOf(cfg as Partial<XtreamCfg>, target as BuildTarget), connectionLimit: limit };
    expect(liveFormat(req('live', 1), ctx)).toBe(want);
  });

  it('limit 1: a stored nots lesson (ts failed on this channel) still picks m3u8; catch-up is not forced to ts', () => {
    const lessons = createLessonStore(createMemoryKv());
    lessons.set('nots:src_a:4', '1', 60_000);
    const ctx = { ...ctxOf({}, WEB, lessons), connectionLimit: 1 };
    expect(liveFormat(req('live', 4), ctx)).toBe('m3u8');
    expect(liveFormat(req('live', 5, { catchup: { start: 1, durationSec: 60 } }), ctx)).toBe('m3u8');
  });

  it('a play that cannot be built rejects, it never throws synchronously', async () => {
    const ctx = ctxOf();
    const future = { start: Math.ceil(Date.now() / 1000) + 3600, durationSec: 60 };
    const plays = [req('series', 3), req('live', 4, { catchup: future })].map((r) => xtreamResolver.resolve(r, ctx));
    await expect(plays[0]).rejects.toThrow('xtream: a series play request needs an episode');
    await expect(plays[1]).rejects.toThrow('xtream: catch-up start is in the future');
  });

  it('lesson flow: alternate swaps once; the 7-day nohls/nots lesson is stored only when the swap played (§2.6)', async () => {
    let now = 1_000_000;
    const lessons = createLessonStore(createMemoryKv(), () => now);
    const ctx = ctxOf({ formatPreference: 'm3u8' }, WEB, lessons);
    expect((await xtreamResolver.resolve(req('live', 9), ctx)).url).toMatch(/9\.m3u8$/);
    const alt = req('live', 9, { alternate: true });
    expect((await xtreamResolver.resolve(alt, ctx)).url).toMatch(/9\.ts$/);
    expect(lessons.get('nohls:src_a:9')).toBeUndefined();                                   // not yet: the swap has not played
    xtreamResolver.played!(alt, ctx);
    expect(lessons.get('nohls:src_a:9')).toBe('1');
    expect((await xtreamResolver.resolve(req('live', 9), ctx)).url).toMatch(/9\.ts$/);    // the lesson wins over the preference
    expect((await xtreamResolver.resolve(req('live', 10), ctx)).url).toMatch(/10\.m3u8$/); // per channel
    const back = req('live', 9, { alternate: true });
    expect((await xtreamResolver.resolve(back, ctx)).url).toMatch(/9\.m3u8$/);
    xtreamResolver.played!(back, ctx);
    expect(lessons.get('nohls:src_a:9')).toBeUndefined();
    expect(lessons.get('nots:src_a:9')).toBe('1');
    now += 7 * 86_400_000 + 1;
    expect(lessons.get('nots:src_a:9')).toBeUndefined();
    // A plain play stores nothing; iOS has no ts: alternate keeps m3u8 and stores nothing.
    xtreamResolver.played!(req('live', 12), ctx);
    expect(lessons.get('nohls:src_a:12')).toBeUndefined();
    const ios = ctxOf({}, IOS, lessons);
    const r11 = req('live', 11, { alternate: true });
    expect((await xtreamResolver.resolve(r11, ios)).url).toMatch(/11\.m3u8$/);
    xtreamResolver.played!(r11, ios);
    expect(lessons.get('nohls:src_a:11')).toBeUndefined();
  });

  it('catch-up across the Europe/Rome DST boundary (2026-10-25), IANA zone, else the fixed offset', async () => {
    const ctx = ctxOf({ serverTz: 'Europe/Rome', serverOffsetMin: 60 });
    const at = (iso: string) => Date.parse(iso) / 1000;
    const url = async (start: number, c = ctx) => (await xtreamResolver.resolve(req('live', 42, { catchup: { start, durationSec: 3600 } }), c)).url;
    expect(await url(at('2026-10-24T22:00:00Z'))).toBe(`${B}/timeshift/u1/${PE}/60/2026-10-25:00-00/42.m3u8`); // CEST +2
    expect(await url(at('2026-10-25T00:30:00Z'))).toBe(`${B}/timeshift/u1/${PE}/60/2026-10-25:02-30/42.m3u8`); // CEST, before the change
    expect(await url(at('2026-10-25T01:30:00Z'))).toBe(`${B}/timeshift/u1/${PE}/60/2026-10-25:02-30/42.m3u8`); // CET, after it
    expect(await url(at('2026-10-25T03:00:00Z'))).toBe(`${B}/timeshift/u1/${PE}/60/2026-10-25:04-00/42.m3u8`);
    const fixed = ctxOf({ serverTz: 'Not/AZone', serverOffsetMin: 60 });
    expect(await url(at('2026-10-25T00:30:00Z'), fixed)).toBe(`${B}/timeshift/u1/${PE}/60/2026-10-25:01-30/42.m3u8`);
    const r = await xtreamResolver.resolve(req('live', 42, { catchup: { start: at('2026-10-25T03:00:00Z'), durationSec: 61 } }), ctx);
    expect(r).toMatchObject({ live: false });
    expect(r.url).toContain('/2/2026-10-25:04-00/');
    // The window is judged on the server clock.
    vi.useFakeTimers({ now: Date.parse('2026-10-25T03:00:00Z'), toFake: ['Date'] });
    await expect(url(at('2026-10-25T03:30:00Z'))).rejects.toThrow(/future/);
    expect(await url(at('2026-10-25T03:30:00Z'), ctxOf({ serverTz: 'Europe/Rome', skewMs: 3_600_000 }))).toContain('2026-10-25:04-30');
    expect(fetchCalls).toBe(0);
  });

  it('catch-up alternate advances the URL shape (at most 2 more) and remembers it for 30 days per source', async () => {
    const lessons = createLessonStore(createMemoryKv());
    const ctx = ctxOf({ serverTz: 'Europe/Rome' }, ANDROID, lessons);
    const c = { start: Date.parse('2026-10-20T18:00:00Z') / 1000, durationSec: 1800 };
    const go = (alternate?: boolean) => xtreamResolver.resolve(req('live', 5, alternate ? { catchup: c, alternate } : { catchup: c }), ctx);
    expect((await go()).url).toBe(`${B}/timeshift/u1/${PE}/30/2026-10-20:20-00/5.ts`);
    expect((await go(true)).url).toBe(`${B}/streaming/timeshift.php?username=u1&password=${PE}&stream=5&start=2026-10-20:20-00&duration=30`);
    expect((await go()).url).toContain('/streaming/timeshift.php?');                                 // remembered
    expect((await go(true)).url).toBe(`${B}/timeshift.php?username=u1&password=${PE}&stream=5&start=2026-10-20:20-00&duration=30`);
    await expect(go(true)).rejects.toThrow(/shape/);
    expect((await go()).url).toContain('/timeshift/u1/');                                            // reset after exhaustion
  });

  it("credential encoding of 'p@ss/1' and of a user with spaces", async () => {
    const r = await xtreamResolver.resolve(req('live', 1), ctxOf({ user: 'a b', pass: 'p@ss/1' }));
    expect(r.url).toBe(`${B}/live/a%20b/p%40ss%2F1/1.m3u8`);
  });
});
