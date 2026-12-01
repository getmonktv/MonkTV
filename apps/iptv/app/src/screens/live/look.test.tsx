// @vitest-environment jsdom
// The Live layout and its info pane: fixed sizes, what the pane shows, the preview box, and that focus reads local data only.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { RowFlag } from '../../contracts';
import { setFocus } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { uiFor } from '../../ui/theme';
import { INFO_REST_MS } from './InfoPane';
import { Screen } from './index';
import { countText, look, minutesLeft, qualityOf, sizes } from './look';
import { strings } from '../../features/live/strings';
import { harness, installLayout, renderWith, type Harness } from './testkit';

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeAll(() => installLayout());
// A fixed time: with the real one, the minutes left change when the test crosses a minute.
beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-06-01T12:00:10Z') }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
const mount = async (h: Harness, params?: Record<string, string | number>) => {
  const r = renderWith(h, <Screen nav={h.nav} {...(params ? { params } : {})} />);
  await flush(100);
  return r;
};
const focus = async (pos: number) => { await act(async () => { await setFocus(`live-ch-${pos}`); }); };

describe('Live sizes', () => {
  it.each([[1280, 720, 'tv'], [1920, 1080, 'tv-low'], [1024, 768, 'desktop'], [390, 844, 'phone']] as const)('%dx%d %s: cells have the fixed sizes, their text fits, nothing is wider than the screen', (w, h, dc) => {
    const u = uiFor(w, h, dc), z = sizes(u), st = look(u) as unknown as Record<string, Record<string, number>>;
    expect(st.row!.height).toBe(z.row);
    expect(st.header!.height).toBe(z.header);
    expect(u.stacked ? st.railItem!.width! + st.railItem!.marginRight! : st.railItem!.height).toBe(z.rail);
    expect(u.type.title.lineHeight + u.type.meta.lineHeight).toBeLessThanOrEqual(z.row);
    expect(z.logo.height).toBeLessThan(z.row);
    expect(z.video.width / z.video.height).toBeCloseTo(16 / 9, 1);
    expect(z.video.width + u.gutter * 2).toBeLessThanOrEqual(w);
    if (u.stacked) expect(st.chipRow!.height).toBe(st.railItem!.height); // absolutely positioned items give the row no height
    for (const name of ['root', 'info', 'video']) expect(st[name]!.backgroundColor).toBe('transparent');
    const css = JSON.stringify(st);
    expect(css).not.toMatch(/"(gap|rowGap|columnGap|aspectRatio|backdropFilter|transitionProperty|transform|inset)"/);
  });

  it('quality only when the name says it; minutes; counts', () => {
    expect(['Uno FHD', 'Uno ᵁᴴᴰ', '4K: Due', 'Tre hd', 'HDue', 'Quattro', 'Cinque SDx'].map(qualityOf)).toEqual(['FHD', 'UHD', '4K', 'HD', undefined, undefined, undefined]);
    expect([minutesLeft(61, 0), minutesLeft(60, 0), minutesLeft(1, 0)]).toEqual([2, 1, 1]);
    expect(countText(28880, 'it')).toBe('28.880');
    expect(countText(28880, 'en')).toBe('28,880');
  });
});

describe('Live info pane', () => {
  const pane = () => screen.getByTestId('live-preview').textContent!;
  const rowsWhere = (h: Harness, f: (i: number) => boolean) => {
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    return Array.from({ length: 11 }, (_, i) => i).filter((i) => !(s.flags[i]! & RowFlag.separator) && f(i));
  };

  it('shows the focused channel, its programme and the next ones of the stored guide', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    await mount(h);
    const i = rowsWhere(h, (x) => h.data.hasEpg(x))[0]!;
    await focus(i);
    await flush(INFO_REST_MS + 50);
    const now = Math.floor(Date.now() / 1000);
    const w = await h.data.epg.window(FAKE_SOURCE_ID, [i], now, now + 12 * 3600);
    expect(pane()).toContain(`${s.num![i]}  ${s.name(i)}`);
    expect(pane()).toContain(strings.en.minutesLeft.replace('{n}', String(minutesLeft(w.stop[0]!, now))));
    expect(w.title.length).toBeGreaterThan(2);
    expect(screen.getByTestId('live-coming').children).toHaveLength(Math.min(8, w.title.length - 1));
    expect(screen.getByTestId('live-coming').textContent).toContain(w.title[2]!);
  });

  it('says when there is no guide, with no times, and the catch-up days it knows', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    await mount(h);
    const i = rowsWhere(h, (x) => !h.data.hasEpg(x) && !!(s.flags[x]! & RowFlag.archive))[0]!;
    await focus(i);
    await flush(INFO_REST_MS + 50);
    const days = (await h.data.row(FAKE_SOURCE_ID, 'live', i)).archiveDays!;
    expect(days).toBeGreaterThan(1);
    expect(pane()).toContain(strings.en.catchupDays.replace('{n}', String(days)));
    expect(pane()).toContain(strings.en.noInfo);
    expect(pane()).not.toMatch(/\d\d:\d\d/);
    expect(screen.getByTestId('live-coming').children).toHaveLength(0);
  });

  it('focus reads nothing until it rests, then one row and its stored guide: no provider request, no stream', async () => {
    const h = harness();
    await mount(h);
    await flush(1000);
    const [a, b, c] = rowsWhere(h, (x) => h.data.hasEpg(x) || x > 1);
    const rows = vi.spyOn(h.data, 'row'), archive = vi.spyOn(h.data.epg, 'archive'), detail = vi.spyOn(h.data, 'detail');
    h.data.calls.length = 0;
    for (const p of [a!, b!, c!]) { await focus(p); await flush(100); }
    expect(rows.mock.calls).toEqual([]);
    expect(h.data.calls.filter((x) => x.method.startsWith('epg.'))).toEqual([]);
    await flush(INFO_REST_MS + 1000);
    expect(rows.mock.calls).toEqual([[FAKE_SOURCE_ID, 'live', c]]);
    expect(h.data.calls.filter((x) => x.method === 'epg.nowNext')).toEqual([]);
    expect(h.data.calls.filter((x) => x.method === 'epg.window').every((x) => JSON.stringify(x.args[1]) === JSON.stringify([c]))).toBe(true);
    expect([archive.mock.calls, detail.mock.calls, h.playback.calls.filter((x) => x.method !== 'canPlay')]).toEqual([[], [], []]);
  });

  it('marks the favourites', async () => {
    const h = harness();
    await mount(h);
    const mark = () => screen.getByTestId('live-row-5').querySelector(`[aria-label="${strings.en.favorite}"]`);
    expect(mark()).toBeNull();
    await act(async () => { await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1005`, true); });
    await flush(50);
    expect(mark()).toBeTruthy();
    await act(async () => { await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1005`, false); });
    await flush(50);
    expect(mark()).toBeNull();
  });
});

describe('Live preview box', () => {
  const box = () => screen.queryByTestId('live-preview-video');

  it('is there only in "OK previews first" or while a preview plays', async () => {
    const h = harness();
    await mount(h);
    expect(box()).toBeNull();
    const row = await h.data.row(FAKE_SOURCE_ID, 'live', 3);
    await act(async () => { await h.playback.play({ ref: row.ref, row }); });
    expect(box()).toBeNull();
    await act(async () => { h.playback.layout('preview'); });
    expect(box()).toBeTruthy();
    await act(async () => { h.playback.layout('hidden'); });
    expect(box()).toBeNull();
    cleanup();
    await mount(harness(), { okPreviews: 1 });
    expect(box()).toBeTruthy();
  });

  it('is never empty: it says what to press, that it loads or that it failed, and names what plays', async () => {
    const h = harness();
    await mount(h, { okPreviews: 1 });
    expect(box()!.textContent).toContain(strings.en.hintPreview);
    const row = await h.data.row(FAKE_SOURCE_ID, 'live', 3);
    const node = box();
    await act(async () => { await h.playback.play({ ref: row.ref, row }); h.playback.layout('preview'); });
    expect(box()).toBe(node);                             // the measured node stays
    expect(box()!.textContent).toBe(`LIVE${row.name}`);
    await act(async () => { h.playback.setState({ status: 'loading' }); });
    expect(box()!.textContent).toContain(strings.en.loading);
    await act(async () => { h.playback.setState({ status: 'error' }); });
    expect(box()!.textContent).toContain(strings.en.previewFailed);
  });
});
