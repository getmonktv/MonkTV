import { describe, expect, it } from 'vitest';
import { RowFlag, type AddSourceResult } from '@monktv/source-core';
import { FAKE_COUNTS, FAKE_SOURCE_ID, FakeDataClient } from './fake-data';
import { FakePlaybackController } from './fake-playback';

const NOW = Date.UTC(2026, 10, 28, 20, 0, 0);
const make = (seed = 1) => new FakeDataClient({ seed, now: () => NOW });

describe('FakeDataClient', () => {
  it('is deterministic per seed', () => {
    const a = make().section(FAKE_SOURCE_ID, 'movie')!;
    const b = make().section(FAKE_SOURCE_ID, 'movie')!;
    const c = make(2).section(FAKE_SOURCE_ID, 'movie')!;
    const names = (s: typeof a) => Array.from({ length: 50 }, (_, i) => s.name(i)).join('|');
    expect(names(a)).toBe(names(b));
    expect(names(a)).not.toBe(names(c));
  });

  it('has the documented live shape: 300 rows, 12 categories, 10 separators, EPG on 40 %', () => {
    const d = make();
    const s = d.section(FAKE_SOURCE_ID, 'live')!;
    expect(s.count).toBe(FAKE_COUNTS.live);
    expect(s.categories).toHaveLength(12);
    expect(s.flags).toBeInstanceOf(Uint8Array);
    expect(s.ext).toBeInstanceOf(Uint8Array);
    expect(s.num).toBeInstanceOf(Uint32Array);
    expect(Array.from(s.flags).filter((f) => f & RowFlag.separator)).toHaveLength(10);
    let epg = 0;
    for (let i = 0; i < s.count; i++) if (d.hasEpg(i)) epg++;
    expect(epg).toBe(120);
    const total = s.categories.reduce((n, _, c) => n + s.members(c).length, 0);
    expect(total).toBe(s.count);
    expect(s.members(0)).toBeInstanceOf(Uint32Array);
  });

  it('movies: 1,200 rows, 180 versions hidden by reps()', () => {
    const d = make();
    const s = d.section(FAKE_SOURCE_ID, 'movie')!;
    expect(s.count).toBe(1200);
    let members = 0, reps = 0;
    for (let c = 0; c < s.categories.length; c++) { members += s.members(c).length; reps += s.reps(c).length; }
    expect(members).toBe(1200);
    expect(reps).toBe(1200 - FAKE_COUNTS.movieVersions);
    const withVersions = Array.from({ length: s.count }, (_, i) => d.versionsOf(i)).find((v) => v.length > 1)!;
    expect(withVersions.length).toBeGreaterThan(1);
  });

  it('matchTitles searches the section of the query kind and leaves out locked rows unless unlocked', async () => {
    const d = make();
    const find = async (kind: 'movie' | 'series' | undefined, title: string, o: { unlocked?: boolean } = {}) =>
      (await d.matchTitles([{ ...(kind ? { kind } : {}), titles: [title] }], { deep: true, ...o }))[0]!.map((m) => m.idx);
    const series = d.section(FAKE_SOURCE_ID, 'series')!, movies = d.section(FAKE_SOURCE_ID, 'movie')!;
    const movieNames = new Set(Array.from({ length: movies.count }, (_, i) => movies.name(i).replace(/ \(\d+\).*/, '')));
    const own = Array.from({ length: series.count }, (_, i) => i).find((i) => !movieNames.has(series.name(i).replace(/ \(\d+\).*/, '')))!;
    expect(await find('series', series.name(own))).toContain(own);
    expect(await find(undefined, series.name(own))).toEqual([]);       // a movie query never finds a series
    const cat = series.categories.findIndex((_, c) => series.members(c).indexOf(own) >= 0);
    await d.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [series.categories[cat]!.rid] });
    expect(await find('series', series.name(own))).not.toContain(own);
    expect(await find('series', series.name(own), { unlocked: true })).toContain(own);
    const hits = async (unlocked: boolean) => (await d.search(series.name(own), { kinds: ['series'], limit: 50, unlocked })).hits.map((h) => h.idx);
    expect([(await hits(false)).includes(own), (await hits(true)).includes(own)]).toEqual([false, true]);
  });

  it('orders are Uint32Array permutations; name order needs rev >= 1', () => {
    const s = make().section(FAKE_SOURCE_ID, 'movie')!;
    for (const k of ['provider', 'name', 'added', 'rating'] as const) {
      const o = s.order(k);
      expect(o).toBeInstanceOf(Uint32Array);
      expect(new Set(o).size).toBe(s.count);
    }
    const byName = s.order('name');
    const fold = (i: number) => s.name(i).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (let i = 1; i < byName.length; i++) expect(fold(byName[i - 1]!) <= fold(byName[i]!)).toBe(true);
    const gen1 = new FakeDataClient({ rev: 0, now: () => NOW }).section(FAKE_SOURCE_ID, 'movie')!;
    expect(Array.from(gen1.order('name'))).toEqual(Array.from(gen1.order('provider')));
    expect(Array.from(s.order('added', 3)).every((i) => s.members(3).includes(i))).toBe(true);
  });

  it('rows, detail and series episodes', async () => {
    const d = make();
    const r = await d.row(FAKE_SOURCE_ID, 'series', 5);
    expect(r.ref).toMatchObject({ source: FAKE_SOURCE_ID, kind: 'series' });
    const det = await d.detail(r.ref);
    expect('seasons' in det && det.seasons.length).toBeGreaterThan(0);
    expect('episodes' in det && det.episodes.length).toBeGreaterThan(0);
    const m = await d.detail((await d.row(FAKE_SOURCE_ID, 'movie', 0)).ref);
    expect(m.plot).toBeTruthy();
  });

  it('EPG: now/next for channels with data, empty ranges for the others, windows in order', async () => {
    const d = make();
    const s = d.section(FAKE_SOURCE_ID, 'live')!;
    const idx = Array.from({ length: s.count }, (_, i) => i);
    const nn = await d.epg.nowNext(FAKE_SOURCE_ID, idx);
    const now = NOW / 1000;
    for (let k = 0; k < idx.length; k++) {
      const n = nn.offsets[k + 1]! - nn.offsets[k]!;
      expect(n).toBe(d.hasEpg(idx[k]!) ? 2 : 0);
      if (n) {
        const p = nn.offsets[k]!;
        expect(nn.start[p]! <= now && now < nn.stop[p]!).toBe(true);
        expect(nn.start[p + 1]).toBe(nn.stop[p]);
      }
    }
    const ch = idx.find((i) => d.hasEpg(i))!;
    const w = await d.epg.window(FAKE_SOURCE_ID, [ch], now - 3600, now + 7200);
    for (let p = 1; p < w.start.length; p++) expect(w.start[p]).toBe(w.stop[p - 1]);
    expect(w.title).toHaveLength(w.start.length);
  });

  it('search: focus first, separators/adult excluded, prev token narrows', async () => {
    const d = make();
    const r1 = await d.search('a', { kinds: ['live', 'movie', 'series'], limit: 50, focus: 'movie' });
    expect(r1.hits[0]?.kind).toBe('movie');
    const live = d.section(FAKE_SOURCE_ID, 'live')!;
    expect(r1.hits.filter((h) => h.kind === 'live').every((h) => !(live.flags[h.idx]! & (RowFlag.separator | RowFlag.adult)))).toBe(true);
    const r2 = await d.search('al', { kinds: ['movie'], limit: 50, prev: r1.token });
    expect(r2.token.idxs.movie!.length).toBeLessThanOrEqual(r1.token.idxs.movie!.length);
  });

  it('addSource is configurable and user state follows the watched rule', async () => {
    const d = new FakeDataClient({ addSource: () => ({ status: 'no-match' }) });
    expect((await d.addSource({ text: 'x' })).status).toBe('no-match');
    expect(d.activeSource()).toBe(FAKE_SOURCE_ID);
    const k = `${FAKE_SOURCE_ID}|movie|1` as const;
    await d.user.setProgress(k, { pos: 95, dur: 100, at: 0 });
    expect(d.user.isWatched(k)).toBe(true);
    await d.user.setProgress(k, { pos: 61, dur: 3600, at: 0 });
    expect(d.user.isWatched(k)).toBe(false);
  });
});

describe('FakeDataClient.addSource', () => {
  it('activates the returned record like the host, also one from its override', async () => {
    const d = make();
    const r = await d.addSource({ text: 'x' });
    expect('record' in r && r.record.id).toBe(d.activeSource());
    expect(d.activeSource()).not.toBe(FAKE_SOURCE_ID);
    const inactive = new FakeDataClient({ addSource: () => ({ ...r, status: 'account-inactive', account: { status: 'Expired' } }) as AddSourceResult });
    await inactive.addSource({ text: 'x' });
    expect(inactive.activeSource()).toBe(d.activeSource());
  });
});

describe('FakeDataClient.matchTitles', () => {
  it('ids, and titles when deep; sure first; another film with the same id is only possible', async () => {
    const d = make();
    const row = await d.row(FAKE_SOURCE_ID, 'movie', 0);
    const year = Number(/\((\d{4})\)/.exec(row.name)![1]);
    const [deep, none, other] = await d.matchTitles([{ titles: [row.name], year }, { titles: ['Nothing like it'] }, { tmdb: 1, titles: [row.name], year }], { deep: true });
    expect(deep!).toContainEqual({ source: FAKE_SOURCE_ID, idx: 0, sure: true });
    expect([none, deep!.map((m) => m.sure).lastIndexOf(true) < deep!.filter((m) => m.sure).length]).toEqual([[], true]);
    expect(other!.every((m) => m.idx !== 0 || m.sure)).toBe(true);
    expect((await d.matchTitles([{ titles: [row.name], year }]))[0]).toEqual([]);
    const details = await Promise.all(Array.from({ length: 5 }, (_, i) => d.detail({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 + i })));
    const at = details.findIndex((x) => x.tmdb);
    const byId = (await d.matchTitles([{ tmdb: details[at]!.tmdb!, titles: ['Another film'] }]))[0]!;
    expect(byId).toContainEqual({ source: FAKE_SOURCE_ID, idx: at, sure: false });
    expect(d.calls.filter((c) => c.method === 'matchTitles').length).toBe(3);
  });
});

describe('FakePlaybackController', () => {
  it('records calls and tracks state', async () => {
    const p = new FakePlaybackController();
    const seen: string[] = [];
    p.on((s) => seen.push(s.status));
    const row = await make().row(FAKE_SOURCE_ID, 'live', 0);
    await p.play({ ref: row.ref, row });
    p.zap(1);
    p.layout('full');
    await p.stop();
    expect(p.calls.map((c) => c.method)).toEqual(['play', 'zap', 'layout', 'stop']);
    expect(seen).toContain('playing');
    expect(p.state().status).toBe('idle');
    expect(p.canPlay({ ref: { source: FAKE_SOURCE_ID, kind: 'movie', rid: 1 }, name: 'x', ext: 4 })).toBe('unknown');
  });

  it('records the Player actions; pause, seek and the track selection change the state', async () => {
    const p = new FakePlaybackController();
    const row = await make().row(FAKE_SOURCE_ID, 'movie', 0);
    await p.play({ ref: row.ref, row });
    p.togglePause();
    expect(p.state().status).toBe('paused');
    p.togglePause();
    p.seekBy(30);
    p.seekBy(-10);
    p.selectAudio('a2');
    p.selectText('t1');
    p.selectText(null);
    await p.retry();
    await p.retry({ force: true });
    expect(p.state()).toMatchObject({ status: 'playing', currentTime: 20, selection: { audio: 'a2', text: null } });
    expect(p.calls.slice(1)).toEqual([
      { method: 'togglePause', args: [] }, { method: 'togglePause', args: [] },
      { method: 'seekBy', args: [30] }, { method: 'seekBy', args: [-10] },
      { method: 'selectAudio', args: ['a2'] }, { method: 'selectText', args: ['t1'] }, { method: 'selectText', args: [null] },
      { method: 'retry', args: [undefined] }, { method: 'retry', args: [{ force: true }] },
    ]);
  });

  it('setVerdicts changes canPlay, increments verdictRev and notifies', async () => {
    const p = new FakePlaybackController();
    const row = await make().row(FAKE_SOURCE_ID, 'movie', 0);
    const revs: number[] = [];
    p.on(() => { revs.push(p.verdictRev()); });
    expect(p.verdictRev()).toBe(0);
    p.setVerdicts(() => 'no');
    expect(revs).toEqual([1]);
    expect(p.canPlay(row)).toBe('no');
  });
});
