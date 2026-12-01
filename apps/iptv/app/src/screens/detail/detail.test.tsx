// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { Ext, RowFlag, type MetaView, type RowView, type SeriesDetail, type TitleMatch } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { episodeKeyOf, itemKeyOf } from '../../data/item-key';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle } from '../movies/testkit';
import { Screen } from './index';
import { deferred } from '../title/testkit';
import { strings } from '../../features/title/strings';

afterEach(() => { cleanup(); lockNow(); });

/** A movie row with at least two versions in the fake catalog, and its version group. */
function movieWithVersions(h: ReturnType<typeof harness>): { idx: number; group: number[] } {
  const sec = h.data.section(FAKE_SOURCE_ID, 'movie')!;
  for (let i = 0; i < sec.count; i++) {
    const g = h.data.versionsOf(i);
    if (g.length >= 3 && g[0] === i && sec.reps(0).length) return { idx: i, group: g };
  }
  throw new Error('fixture has no versioned movie');
}

describe('versions', () => {
  it('are the group of the worker, in its order, whatever the names and the categories', async () => {
    const h = harness();
    h.data.groupOf = vi.fn(() => Promise.resolve([7, 3, 900]));
    const { container } = renderScreen(Screen, h, { kind: 'movie', idx: 3 });
    await settle();
    const shown = Array.from(container.querySelectorAll('[data-testid^="version-"]')).map((e) => e.getAttribute('data-testid')!);
    expect(shown.filter((id) => /^version-\d+$/.test(id))).toEqual(['version-7', 'version-3', 'version-900']);
    expect(h.data.groupOf).toHaveBeenCalledWith(FAKE_SOURCE_ID, 'movie', 3);
  });

  it('without an answer about the group, the film alone can be played', async () => {
    const h = harness();
    h.data.groupOf = () => Promise.reject(new Error('worker'));
    const { getByTestId, queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 3 });
    await settle();
    expect(queryByTestId('versions')).toBeNull();
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([50_003]);
  });

  it('shows a versions picker with each canPlay verdict and plays the picked version', async () => {
    const h = harness({ playback: { canPlay: (r) => (r.ext === Ext.mp4 ? 'yes' : r.ext === Ext.mkv ? 'no' : 'unknown') } });
    const { idx, group } = movieWithVersions(h);
    const sec = h.data.section(FAKE_SOURCE_ID, 'movie')!;
    const { getByTestId } = renderScreen(Screen, h, { kind: 'movie', idx });
    await settle();
    expect(getByTestId('detail-plot').textContent!.length).toBeGreaterThan(0);
    for (const j of group) {
      const v = sec.ext[j] === Ext.mp4 ? strings.en.playable : sec.ext[j] === Ext.mkv ? strings.en.notPlayable : strings.en.unknownPlayable;
      expect(getByTestId(`version-verdict-${j}`).textContent).toBe(v);
    }
    // verdicts come from the real rows (data.row), not from hot columns
    expect(h.playback.callsOf('canPlay').map((c) => c.args[0].ref.rid)).toEqual(group.map((j) => 50_000 + j));
    expect(getByTestId(`version-${idx}`).getAttribute('data-active')).toBe('1');
    fireEvent.click(getByTestId(`version-${group[1]}`));
    expect(getByTestId(`version-${group[1]}`).getAttribute('data-active')).toBe('1');
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect(h.playback.callsOf('play')[0]!.args[0].ref.rid).toBe(50_000 + group[1]!);
    expect(h.playback.callsOf('play')[0]!.args[0]).not.toHaveProperty('idx');
    expect(h.pushes).toEqual([{ screen: 'player' }]);
  });
});

describe('a refresh of the catalogue while Detail is open', () => {
  const TITLE = (h: ReturnType<typeof harness>, rid: number): string => h.data.section(FAKE_SOURCE_ID, 'movie')!.name(rid - 50_000);
  /** A new list without its first `n` films (n < 0: with that many new ones before): every index moves. */
  function refresh(h: ReturnType<typeof harness>, n: number, gone?: number, found?: Promise<number>) {
    const real = h.data.section(FAKE_SOURCE_ID, 'movie')!, row = h.data.row.bind(h.data);
    const at = (i: number): number => (i + n + real.count) % real.count;
    const next = { ...real, name: (i: number) => real.name(at(i)), icon: (i: number) => real.icon(at(i)), flags: real.flags.map((_f, i) => real.flags[at(i)]!) } as typeof real;
    const section = h.data.section.bind(h.data);
    h.data.section = (src, kind) => (kind === 'movie' ? next : section(src, kind));
    h.data.row = (src, kind, i) => row(src, kind, kind === 'movie' ? at(i) : i);
    h.data.indexOf = (ref) => found ?? Promise.resolve(Number(ref.rid) - 50_000 === gone ? -1 : (Number(ref.rid) - 50_000 - n + real.count) % real.count);
    h.data.groupOf = (_s, _k, i) => Promise.resolve([i]);
    return act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); });
  }

  it('keeps the same film, its selected version and its focus, and plays it', async () => {
    const h = harness();
    const { idx, group } = movieWithVersions(h);
    const { getByTestId, container } = renderScreen(Screen, h, { kind: 'movie', idx });
    await settle();
    const title = getByTestId('detail-title').textContent;
    const page = getByTestId('screen-detail');
    fireEvent.click(getByTestId(`version-${group[1]}`));
    h.data.calls.length = 0;
    await refresh(h, 5);
    const moved = group.map((j) => (j - 5 + 1200) % 1200);
    h.data.groupOf = () => Promise.resolve(moved);
    await settle();
    expect(getByTestId('detail-title').textContent).toBe(title);
    expect(getByTestId('screen-detail')).toBe(page);       // not mounted again
    expect(h.data.calls.filter((c) => c.method === 'detail').every((c) => (c.args[0] as { rid: number }).rid === 50_000 + idx)).toBe(true);
    expect(container.textContent).toContain(title!);
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect([50_000 + idx, 50_000 + group[1]!]).toContain(h.playback.callsOf('play')[0]!.args[0].ref.rid);
  });

  it('a press before the new index is known plays nothing, and after it the same film', async () => {
    const h = harness();
    const { getByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 40 });
    await settle();
    const found = deferred<number>();
    await refresh(h, 5, undefined, found.promise);
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect(h.playback.callsOf('play')).toEqual([]);
    await act(async () => { found.resolve(35); });
    await settle();
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toEqual([50_040]);
  });

  it('a film that is gone is not replaced by another one', async () => {
    const h = harness();
    const { getByTestId, queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 40 });
    await settle();
    await refresh(h, 5, 40);
    await settle();
    expect(queryByTestId('movie-play')).toBeNull();
    expect(getByTestId('screen-detail').textContent).toBe(strings.en.error);
  });

  it('back from Player after a refresh: the same film (the stack entry keeps its params)', async () => {
    const h = harness();
    const params = { kind: 'movie', idx: 40 };
    const first = renderScreen(Screen, h, params);
    await settle();
    const title = first.getByTestId('detail-title').textContent;
    first.unmount();
    await refresh(h, 5);
    const again = renderScreen(Screen, h, params);
    await settle();
    expect(again.getByTestId('detail-title').textContent).toBe(title);
    expect(TITLE(h, 50_035)).not.toBe(title);
  });

  it('a row of another list (the worker is ahead) is never shown', async () => {
    const h = harness();
    const row = h.data.row.bind(h.data);
    h.data.row = (src, kind, i) => row(src, kind, i + 1);
    const { queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 40 });
    await settle();
    expect(queryByTestId('movie-play')).toBeNull();
    expect(h.data.calls.filter((c) => c.method === 'detail')).toEqual([]);
  });

  it('the film is locked in the new list: its page closes', async () => {
    const h = harness();
    const { queryByTestId, getByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 40 });
    await settle();
    const flags = h.data.section(FAKE_SOURCE_ID, 'movie')!.flags;
    flags[40] = flags[40]! | RowFlag.adult;
    await refresh(h, 5);
    await settle();
    expect(queryByTestId('movie-play')).toBeNull();
    expect(getByTestId('detail-locked')).toBeTruthy();
  });
});

describe('verdicts that land after open', () => {
  it('update the versions picker without another row or detail request', async () => {
    const h = harness({ playback: { canPlay: () => 'unknown' } });
    const { idx, group } = movieWithVersions(h);
    const { getByTestId } = renderScreen(Screen, h, { kind: 'movie', idx });
    await settle();
    fireEvent.click(getByTestId(`version-${group[1]}`));
    const requests = h.data.calls.length;
    act(() => { h.playback.setVerdicts((r) => (r.ref.rid === 50_000 + group[0]! ? 'no' : 'yes')); });
    await settle();
    expect(group.map((j) => getByTestId(`version-verdict-${j}`).textContent))
      .toEqual(group.map((_, k) => (k === 0 ? strings.en.notPlayable : strings.en.playable)));
    expect(getByTestId(`version-${group[1]}`).getAttribute('data-active')).toBe('1');
    expect(h.data.calls).toHaveLength(requests);
    expect(h.playback.callsOf('canPlay').map((c) => c.args[0].ref.rid)).toEqual([...group, ...group].map((j) => 50_000 + j));
    await act(async () => { await h.data.user.setProgress(itemKeyOf({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 + group[1]! }), { pos: 754, dur: 6000, at: 1 }); });
    expect(getByTestId('movie-resume').textContent).toBe(strings.en.resumeFrom.replace('{t}', '12:34')); // the selected version's
    expect(h.playback.callsOf('canPlay')).toHaveLength(2 * group.length);
    expect(h.data.calls).toHaveLength(requests);
  });
});

type H = ReturnType<typeof harness>;
/** A second source whose lists are not on this thread (it was never active). */
function otherSource(h: H, allowed: TitleMatch[] = [{ source: 'other', idx: 3, sure: true }]) {
  const { row, sources, section, detail } = { row: h.data.row.bind(h.data), sources: h.data.sources.bind(h.data), section: h.data.section.bind(h.data), detail: h.data.detail.bind(h.data) };
  const details: string[] = [];
  h.data.sources = () => [...sources(), { ...sources()[0]!, id: 'other', label: 'Other provider' }];
  h.data.section = (src, kind) => (src === 'other' ? undefined : section(src, kind));
  h.data.row = async (src, kind, i) => { const r = await row(FAKE_SOURCE_ID, kind, i); return { ...r, ref: { ...r.ref, source: src } }; };
  h.data.detail = async (ref) => { details.push(ref.source); return { ...await detail({ ...ref, source: FAKE_SOURCE_ID }), ref }; };
  h.data.matchTitles = vi.fn(() => Promise.resolve([allowed]));
  return details;
}

describe('another source', () => {
  it('reads and plays a movie of that source, without changing the active one', async () => {
    const h = harness();
    const details = otherSource(h);
    const { getByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 3, source: 'other' });
    await settle();
    expect(details).toEqual(['other']);
    expect(getByTestId('detail-title').textContent!.length).toBeGreaterThan(0);
    expect(h.playback.callsOf('play')).toEqual([]);
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([{ source: 'other', kind: 'movie', rid: 50_003 }]);
    expect(h.data.activeSource()).toBe(FAKE_SOURCE_ID);
    expect(h.data.calls.filter((c) => c.method === 'setActiveSource')).toEqual([]);
  });

  it('a series shows and plays the episodes of that source', async () => {
    const h = harness();
    const details = otherSource(h);
    const { getByTestId } = renderScreen(Screen, h, { kind: 'series', idx: 3, source: 'other' });
    await settle();
    expect(details).toEqual(['other']);
    fireEvent.click(getByTestId('next-episode'));
    await settle();
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref)).toEqual([{ source: 'other', kind: 'series', rid: 90_003 }]);
  });

  it('a row the worker hides, or cannot check, is locked: no detail request', async () => {
    const h = harness();
    const details = otherSource(h, []);
    const { getByTestId, queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 3, source: 'other' });
    await settle();
    expect([!!getByTestId('detail-locked'), queryByTestId('detail-title'), details]).toEqual([true, null, []]);
    act(() => unlock());
    await settle();
    expect([!!getByTestId('movie-play'), details]).toEqual([true, ['other']]);
    act(() => lockNow());
    expect([!!queryByTestId('movie-play'), !!queryByTestId('detail-title')]).toEqual([false, false]);
  });
});

describe('the parental rule', () => {
  const lock = (h: H, kind: 'movie' | 'series', idx: number) => {
    const sec = h.data.section(FAKE_SOURCE_ID, kind)!;
    const locked = sec.categories.filter((_, c) => sec.members(c).indexOf(idx) >= 0).map((c) => c.rid);
    return h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked });
  };
  const requests = (h: H) => h.data.calls.filter((c) => c.method === 'row' || c.method === 'detail').length;

  it.each(['movie', 'series'] as const)('a blocked %s: the PIN instead of its data and requests; locked again at once', async (kind) => {
    const view = vi.fn(() => Promise.resolve(undefined));
    const h = harness({ meta: { view } });
    await lock(h, kind, 2);
    await h.data.user.pin.set('1234');
    const name = h.data.section(FAKE_SOURCE_ID, kind)!.name(2).replace(/ \(\d+\).*/, '');
    const { container, getByTestId, queryByTestId } = renderScreen(Screen, h, { kind, idx: 2 });
    await settle();
    expect([requests(h), view.mock.calls.length, container.textContent!.includes(name)]).toEqual([0, 0, false]);
    for (const d of '1234') fireEvent.click(getByTestId(`detail-pin-${d}`));
    await settle();
    expect(getByTestId('detail-title').textContent).toContain(name);
    expect(queryByTestId('detail-pin')).toBeNull();
    const before = requests(h);
    act(() => lockNow());
    expect([container.textContent!.includes(name), !!getByTestId('detail-pin')]).toEqual([false, true]);
    await settle();
    expect(requests(h)).toBe(before);
  });

  it('a row or a play that is late after a relock asks, shows and starts nothing', async () => {
    const h = harness();
    await lock(h, 'movie', 2);
    unlock();
    const real = h.data.row.bind(h.data);
    const row = deferred<RowView>();
    h.data.row = () => row.promise;
    const a = renderScreen(Screen, h, { kind: 'movie', idx: 2 });
    await settle();
    act(() => lockNow());
    await act(async () => { row.resolve(await real(FAKE_SOURCE_ID, 'movie', 2)); });
    await settle();
    expect([a.queryByTestId('detail-title'), h.data.calls.some((c) => c.method === 'detail')]).toEqual([null, false]);
    a.unmount();
    h.data.row = real;
    unlock();
    const b = renderScreen(Screen, h, { kind: 'movie', idx: 2 });
    await settle();
    const open = deferred<void>();
    h.playback.holdPlay = open.promise;
    fireEvent.click(b.getByTestId('movie-play'));
    await settle();
    act(() => lockNow());
    await act(async () => { open.resolve(); });
    await settle();
    expect([h.playback.callsOf('stop').length, h.pushes]).toEqual([1, []]);
  });

  it('blocked versions of a shown movie are left out', async () => {
    const h = harness();
    const { idx, group } = movieWithVersions(h);
    const sec = h.data.section(FAKE_SOURCE_ID, 'movie')!;
    const flags = sec.flags.slice();
    flags[group[1]!] = flags[group[1]!]! | RowFlag.adult;
    const next = { ...sec, flags };
    const section = h.data.section.bind(h.data);
    h.data.section = (src, kind) => (kind === 'movie' ? next : section(src, kind));
    const { getByTestId, queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx });
    await settle();
    expect([!!getByTestId(`version-${group[2]}`), queryByTestId(`version-${group[1]}`)]).toEqual([true, null]);
    act(() => unlock());
    expect(getByTestId(`version-${group[1]}`)).toBeTruthy();
    fireEvent.click(getByTestId(`version-${group[1]}`));
    act(() => lockNow());
    expect([queryByTestId(`version-${group[1]}`), getByTestId(`version-${idx}`).getAttribute('data-active')]).toEqual([null, '1']);
  });
});

describe('resume prompt', () => {
  async function open(pos: number, dur: number) {
    const h = harness();
    const idx = 0;
    const key = itemKeyOf({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 + idx });
    await h.data.user.setProgress(key, { pos, dur, at: 1 });
    const r = renderScreen(Screen, h, { kind: 'movie', idx });
    await settle();
    return { h, key, ...r };
  }

  it('asks to resume past 60 s and plays on Resume', async () => {
    const { h, getByTestId } = await open(754, 6000);
    expect(getByTestId('movie-resume').textContent).toBe(strings.en.resumeFrom.replace('{t}', '12:34'));
    fireEvent.click(getByTestId('movie-resume'));
    await settle();
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(h.data.user.progress(itemKeyOf({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 }))!.pos).toBe(754);
  });

  it('Start over resets the stored position before playing', async () => {
    const { h, key, getByTestId } = await open(754, 6000);
    fireEvent.click(getByTestId('movie-start-over'));
    await settle();
    expect(h.data.user.progress(key)!.pos).toBe(0);
    expect(h.playback.callsOf('play')).toHaveLength(1);
  });

  for (const [pos, why] of [[60, 'at 60 s'], [5500, 'when watched']] as const) {
    it(`offers plain Play ${why}`, async () => {
      const { queryByTestId } = await open(pos, 6000);
      expect(queryByTestId('movie-resume-prompt')).toBeNull();
      expect(queryByTestId('movie-play')).not.toBeNull();
    });
  }
});

/** A promise the test resolves. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((r) => { open = r; });
  return { wait, open };
}

describe('Detail: a play that is still starting', () => {
  const key = itemKeyOf({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 });
  /** A movie with a resume point whose 'start over' write (the n-th one) waits for the test. */
  async function mount() {
    const h = harness();
    await h.data.user.setProgress(key, { pos: 754, dur: 6000, at: 1 });
    const r = renderScreen(Screen, h, { kind: 'movie', idx: 0 });
    await settle();
    const real = h.data.user.setProgress.bind(h.data.user);
    const writes: ReturnType<typeof gate>[] = [];
    h.data.user.setProgress = async (k, p) => { const g = gate(); writes.push(g); await g.wait; await real(k, p); };
    return { h, r, writes, press: async (id: string) => { fireEvent.click(r.getByTestId(id)); await settle(5); } };
  }

  it("leaving during the 'start over' write plays nothing and adds no history", async () => {
    const { h, r, writes, press } = await mount();
    await press('movie-start-over');
    expect(writes).toHaveLength(1);
    r.unmount();
    writes[0]!.open();
    await settle();
    expect(h.playback.callsOf('play')).toHaveLength(0);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.data.user.history()).toEqual([]);
    expect(h.pushes).toEqual([]);
  });

  it('leaving during play() stops it once and opens no Player', async () => {
    const { h, r, press } = await mount();
    const g = gate();
    h.playback.holdPlay = g.wait;
    await press('movie-resume');
    expect(h.playback.callsOf('play')).toHaveLength(1);
    r.unmount();
    g.open();
    await settle();
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    expect(h.pushes).toEqual([]);
  });

  it("a newer press replaces one that waits for its 'start over' write; leaving after it stops nothing", async () => {
    for (const order of [[0, 1], [1, 0]]) {
      const { h, r, writes, press } = await mount();
      await press('movie-start-over');
      await press('movie-start-over');
      for (const k of order) { writes[k]!.open(); await settle(5); }
      expect(h.playback.callsOf('play')).toHaveLength(1);
      expect(h.pushes).toEqual([{ screen: 'player' }]);
      r.unmount();
      expect(h.playback.callsOf('stop')).toHaveLength(0);
    }
  });
});

describe('series detail', () => {
  it('lists seasons and episodes, marks a season watched and resolves the next episode', async () => {
    const h = harness();
    const ref = { source: FAKE_SOURCE_ID, kind: 'series' as const, rid: 90_000 };
    const d = (await h.data.detail(ref)) as SeriesDetail;
    const s1 = d.episodes.filter((e) => e.season === 1);
    // episode 1 watched most recently → next is episode 2
    await h.data.user.setProgress(episodeKeyOf(ref, s1[0]!.rid), { pos: 1500, dur: 1500, at: 50 });
    const { getByTestId, queryByTestId } = renderScreen(Screen, h, { kind: 'series', idx: 0 });
    await settle();
    expect(getByTestId('next-episode').textContent).toBe('Next episode: S1 E2');
    expect(getByTestId(`episode-watched-${s1[0]!.rid}`)).toBeTruthy();
    expect(queryByTestId(`episode-watched-${s1[1]!.rid}`)).toBeNull();
    fireEvent.click(getByTestId('mark-season'));
    await settle();
    for (const e of s1.slice(0, 5)) expect(getByTestId(`episode-${e.rid}`).getAttribute('data-watched')).toBe('1');
    expect(h.data.user.isWatched(episodeKeyOf(ref, s1[s1.length - 1]!.rid))).toBe(true);
    // season 1 is watched: next is S2 E1 (or nothing for a one-season series)
    const s2 = d.episodes.find((e) => e.season === 2);
    if (s2) expect(getByTestId('next-episode').textContent).toBe('Next episode: S2 E1');
  });

  it('plays an episode with its rid', async () => {
    const h = harness();
    const ref = { source: FAKE_SOURCE_ID, kind: 'series' as const, rid: 90_000 };
    const d = (await h.data.detail(ref)) as SeriesDetail;
    const { getByTestId } = renderScreen(Screen, h, { kind: 'series', idx: 0 });
    await settle();
    fireEvent.click(getByTestId(`episode-play-${d.episodes[1]!.rid}`));
    await settle();
    const req = h.playback.callsOf('play')[0]!.args[0];
    expect(req.ref).toEqual(ref);
    expect(req.episode).toEqual({ rid: d.episodes[1]!.rid, ext: Ext.mp4 });
    expect(req).not.toHaveProperty('idx');
    expect(h.data.user.history()[0]).toBe(itemKeyOf(ref));
  });
});

describe('without a provider detail (M3U, degraded, get_vod_info failure)', () => {
  it('still shows the title and Play when data.detail() rejects', async () => {
    const h = harness();
    h.data.detail = () => Promise.reject(Object.assign(new Error('no detail for this source'), { code: 'NO_DETAIL' }));
    const { getByTestId, queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 0 });
    await settle();
    expect(getByTestId('detail-title')).toBeTruthy();
    expect(queryByTestId('detail-plot')).toBeNull();
    fireEvent.click(getByTestId('movie-play'));
    await settle();
    expect(h.playback.callsOf('play')).toHaveLength(1);
  });

  it('m3u-only series: episodes come from data.episodes and play with their own locator', async () => {
    const h = harness();
    h.data.detail = () => Promise.reject(new Error('no detail'));
    const loc = { k: 'url' as const, url: 'https://cdn.example/series/7001.mkv' };
    (h.data as unknown as { episodes: () => Promise<unknown[]> }).episodes = () => Promise.resolve([
      { series: 1, rid: 7001, season: 1, ep: 1, title: 'Pilot', ext: Ext.mkv, loc },
      { series: 1, rid: 7002, season: 1, ep: 2, ext: Ext.mkv, loc: { k: 'url', url: 'https://cdn.example/series/7002.mkv' } },
    ]);
    const { getByTestId } = renderScreen(Screen, h, { kind: 'series', idx: 0 });
    await settle();
    fireEvent.click(getByTestId('episode-play-7001'));
    await settle();
    const req = h.playback.callsOf('play')[0]!.args[0];
    expect(req.episode).toEqual({ rid: 7001, ext: Ext.mkv });
    expect(req.row?.loc).toEqual(loc);
  });
});

describe('enrichment (stretch)', () => {
  it('shows the localized plot, IMDb rating and the TMDB attribution after open', async () => {
    const view: MetaView = { id: 'tmdb:movie:1', lang: 'en', overview: 'Localized plot', ratings: { imdb: 7.46 }, sources: { plot: 'tmdb', 'ratings.imdb': 'cinemeta' } };
    const h = harness({ meta: { view: () => Promise.resolve(view) } });
    const { getByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 0 });
    await settle();
    expect(getByTestId('detail-plot').textContent).toBe('Localized plot');
    expect(getByTestId('detail-info').textContent).toContain('IMDb 7.5');
    expect(getByTestId('tmdb-attribution').textContent).toBe(strings.en.tmdbAttribution);
  });

  it('works without enrichment and without TMDB attribution', async () => {
    const h = harness();
    const { queryByTestId } = renderScreen(Screen, h, { kind: 'movie', idx: 0 });
    await settle();
    expect(queryByTestId('tmdb-attribution')).toBeNull();
    expect(queryByTestId('detail-plot')).not.toBeNull();
  });
});
