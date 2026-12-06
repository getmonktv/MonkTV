import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Guide, Programme, Source, SourceEntry } from '@monktv/sources';
import {
  allRows,
  buildRail,
  commonTag,
  createEpgBatcher,
  createNumberEntry,
  EPG_BATCH_MS,
  findByNumber,
  isRow,
  LIVE_CHANNELS,
  liveKey,
  liveSearchItems,
  matchChannels,
  matchGroups,
  monogram,
  nowNextOf,
  rowOf,
  rowsFor,
  type RailEntry,
  type SourceLive,
} from '../src/screens/live/model';
import {
  SNAP_SEC,
  clipped,
  revealStart,
  spanOf,
  inSpan,
  days,
  nearDay,
  nowLine,
  okAction,
  openingStart,
  programmeAt,
  shiftStart,
  windowSec,
} from '../src/screens/live/grid';
import type { ProgrammeResult } from '../src/screens/search/model';

const labels = { favourites: 'Favourites', recent: 'Recent', all: 'All channels' };

function source(id: string, name = `Source ${id}`): Source {
  const entry: SourceEntry = { id, kind: 'm3u', name, enabled: true };
  return {
    entry,
    find: async () => [],
    stream: async () => {
      throw new Error('no streams in tests');
    },
  };
}
const ch = (id: string, more: Partial<Channel> = {}): Channel => ({ id, name: `Channel ${id}`, ...more });

function guideOf(map: Record<string, Programme[]>): Guide & { calls: number } {
  const g = {
    calls: 0,
    nowNext(id: string, at: number): [Programme | undefined, Programme | undefined] {
      g.calls++;
      const list = map[id] ?? [];
      const i = list.findIndex((p) => p.end > at);
      if (i < 0) return [undefined, undefined];
      return list[i]!.start <= at ? [list[i], list[i + 1]] : [undefined, list[i]];
    },
    window(id: string, from: number, to: number) {
      return (map[id] ?? []).filter((p) => p.end > from && p.start < to);
    },
    search: async () => [],
    description: async () => undefined,
  };
  return g;
}

describe('live rail and rows', () => {
  const a = source('a', 'Alpha'),
    b = source('b', 'Beta');
  const data: SourceLive[] = [
    {
      source: a,
      channels: [
        ch('1', { group: 'News', number: 101 }),
        ch('2', { group: 'Sport' }),
        ch('3', { group: 'Night', adult: true }),
        ch('4', { group: 'News' }),
      ],
    },
    { source: b, channels: [ch('x', { group: 'Kids' })] },
  ];

  it('hides adult channels and their groups unless they are shown', () => {
    const all = allRows(data, false);
    const rail = buildRail(data, all, [], [], labels);
    expect(rail.map((e) => e.id)).toEqual(['all:a', 'g:a:News', 'g:a:Sport', 'all:b', 'g:b:Kids']);
    expect(rail[0]).toMatchObject({ label: 'Alpha', count: 3 });
    expect(rail[1]).toMatchObject({ count: 2, indent: true });
    const shown = buildRail(data, allRows(data, true), [], [], labels);
    expect(shown.map((e) => e.id)).toContain('g:a:Night');
  });

  it('leaves the hidden groups out everywhere, and the other channels keep their numbers', () => {
    const groups = { a: { hidden: ['News'] } };
    const all = allRows(data, false, groups);
    expect(all.rows.map((r) => r.channel.id)).toEqual(['2', 'x']);
    expect(all.rows.map((r) => r.num)).toEqual([2, 1]);
    expect(all.byKey.has(liveKey('a', '1'))).toBe(false);
    // A number of a hidden channel reaches nothing.
    expect(findByNumber(101, [], all, 'a')).toBeUndefined();
    const rail = buildRail(data, all, [liveKey('a', '1')], [], labels, groups);
    expect(rail.map((e) => e.id)).toEqual(['all:a', 'g:a:Sport', 'all:b', 'g:b:Kids']);
    expect(rail[0]!.count).toBe(1);
  });

  it('leaves a locked group out of every list until the PIN opened it, and lists it shut only where it can open', () => {
    const groups = { a: { locked: ['News'], order: ['Sport'] } };
    const all = allRows(data, false, groups);
    expect(all.rows.map((r) => r.channel.id)).toEqual(['2', 'x']);
    expect(all.byKey.has(liveKey('a', '4'))).toBe(false);
    expect(all.shut.get('a')).toEqual(new Map([['News', 2]]));
    // Its numbers reach nothing, its favourites are gone, and CH± never walks it.
    expect(findByNumber(101, [], all, 'a')).toBeUndefined();
    const elsewhere = buildRail(data, all, [liveKey('a', '1')], [], labels, groups);
    expect(elsewhere.map((e) => e.id)).toEqual(['all:a', 'g:a:Sport', 'all:b', 'g:b:Kids']);
    expect(elsewhere[0]!.count).toBe(1);
    const tv = buildRail(data, all, [], [], labels, groups, true);
    expect(tv.filter((e) => e.sourceId === 'a').map((e) => [e.id, e.count, e.lock])).toEqual([
      ['all:a', 1, undefined],
      ['g:a:Sport', 1, undefined],
      ['g:a:News', 2, 'shut'],
    ]);
    expect(
      rowsFor(
        tv.find((e) => e.id === 'g:a:News'),
        all,
        [],
        [],
      ),
    ).toEqual([]);
    // Opened this session: back everywhere, still marked as locked.
    const open = allRows(data, false, groups, { a: ['News'] });
    expect(open.rows.map((r) => r.channel.id)).toEqual(['1', '2', '4', 'x']);
    expect(open.shut.size).toBe(0);
    const rail = buildRail(data, open, [], [], labels, groups, true);
    expect(rail.find((e) => e.id === 'g:a:News')).toMatchObject({ count: 2, lock: 'open' });
    expect(
      rowsFor(
        rail.find((e) => e.id === 'g:a:News'),
        open,
        [],
        [],
      ).map((r) => r.channel.id),
    ).toEqual(['1', '4']);
  });

  it('lists a shut group in the provider order, a hidden one never, and a source all locked by its groups only', () => {
    const groups = { a: { locked: ['News', 'Sport'], hidden: ['Sport'] }, b: { locked: ['Kids'] } };
    const all = allRows(data, true, groups);
    const rail = buildRail(data, all, [], [], labels, groups, true);
    expect(rail.map((e) => [e.id, e.lock])).toEqual([
      ['all:a', undefined],
      ['g:a:News', 'shut'],
      ['g:a:Night', undefined],
      ['g:b:Kids', 'shut'],
    ]);
    expect(buildRail(data, all, [], [], labels, groups).map((e) => e.id)).toEqual(['all:a', 'g:a:Night']);
  });

  it('orders the groups as the user did, then the others as the provider sends them', () => {
    const groups = { a: { order: ['Sport', 'Gone'] } };
    const all = allRows(data, true, groups);
    const rail = buildRail(data, all, [], [], labels, groups);
    expect(rail.filter((e) => e.sourceId === 'a').map((e) => e.id)).toEqual([
      'all:a',
      'g:a:Sport',
      'g:a:News',
      'g:a:Night',
    ]);
  });

  it('puts Favourites and Recent first, only with channels it still has, and one source reads "All channels"', () => {
    const one = data.slice(0, 1);
    const all = allRows(one, false);
    const favs = [liveKey('a', '4'), liveKey('gone', '9')];
    const rail = buildRail(one, all, favs, [liveKey('a', '2')], labels);
    expect(rail.slice(0, 3).map((e) => [e.id, e.label, e.count])).toEqual([
      ['fav', 'Favourites', 1],
      ['recent', 'Recent', 1],
      ['all:a', 'All channels', 3],
    ]);
    expect(rowsFor(rail[0], all, favs, []).map((r) => r.channel.id)).toEqual(['4']);
    expect(
      rowsFor(
        rail.find((e) => e.id === 'g:a:News'),
        all,
        favs,
        [],
      ).map((r) => r.channel.id),
    ).toEqual(['1', '4']);
  });

  it('numbers channels by the provider, else by position, and finds them in the list shown first', () => {
    const all = allRows(data, false);
    expect(all.rows.map((r) => r.num)).toEqual([101, 2, 4, 1]);
    expect(findByNumber(101, [], all, 'a')?.channel.id).toBe('1');
    // Number 1 exists in source b (by position): found when nothing nearer has it.
    expect(findByNumber(1, [], all, 'a')?.source.entry.id).toBe('b');
    const shownB = all.bySource.get('b')!;
    expect(findByNumber(1, shownB, all, 'b')?.channel.id).toBe('x');
    expect(findByNumber(999, [], all, undefined)).toBeUndefined();
  });
});

describe('names and matching', () => {
  const s = source('a');
  const rowsOf = (chs: Channel[]) => allRows([{ source: s, channels: chs }], true).rows;

  it('shows a provider tag only when the rows do not all have it', () => {
    expect(commonTag(rowsOf([ch('1', { name: 'IT| Uno' }), ch('2', { name: 'IT: Due' })]))).toBe('IT');
    expect(commonTag(rowsOf([ch('1', { name: 'IT| Uno' }), ch('2', { name: 'Due' })]))).toBeUndefined();
    expect(commonTag(rowsOf([ch('1', { name: 'IT| Uno' }), ch('2', { name: 'US: Due' })]))).toBeUndefined();
    expect(commonTag([])).toBeUndefined();
  });

  it('makes a monogram of the name without its tag', () => {
    expect(monogram('IT| AURORA UNO')).toBe('AU');
    expect(monogram('Borea')).toBe('B');
    expect(monogram('[DAB] tramonto uno')).toBe('DT');
    expect(monogram('Первый канал')).toBe('ПК');
  });

  it('ranks channels: number, name, start, word starts, contains; list order inside a rank', () => {
    const rows = rowsOf([
      ch('a', { name: '12 Gradi' }),
      ch('b', { name: 'Aurora Uno HD' }),
      ch('c', { name: 'Aurora Uno' }),
      ch('d', { name: 'IT| AURORA UNO' }),
      ch('e', { name: 'Sport Aurora' }),
      ch('f', { name: 'Channel', number: 12 }),
      ch('g', { name: 'Laurora Uno' }),
    ]);
    const ids = (q: string, limit?: number) => matchChannels(rows, q, limit).map((m) => m.row.channel.id);
    expect(ids('12')).toEqual(['f', 'a']);
    expect(matchChannels(rows, '12')[0]!.rank).toBe(0);
    // Both "Aurora Uno" rows (one with a provider tag) are exact, before the HD one.
    expect(ids('aurora uno')).toEqual(['c', 'd', 'b', 'g']);
    expect(matchChannels(rows, 'aurora uno').map((m) => m.rank)).toEqual([1, 1, 2, 4]);
    expect(ids('aurora')).toEqual(['b', 'c', 'd', 'e', 'g']);
    expect(ids('Àurora')).toEqual(ids('aurora'));
    expect(ids('uno aur')).toEqual(['b', 'c', 'd', 'g']);
    expect(ids('aurora', 2)).toEqual(['b', 'c']);
    expect(ids('')).toEqual([]);
    expect(ids('zzz')).toEqual([]);
    // Scope: only the rows given.
    expect(matchChannels(rows.slice(0, 2), 'aurora').map((m) => m.row.channel.id)).toEqual(['b']);
  });

  it('filters categories: the start before the rest; pinned entries only when they match', () => {
    const e = (id: string, label: string, kind: RailEntry['kind'] = 'group'): RailEntry => ({
      id,
      kind,
      label,
      count: 1,
    });
    const entries = [
      e('fav', 'Favourites', 'fav'),
      e('all', 'All channels', 'all'),
      e('1', 'IT | SPORT'),
      e('2', '🌍 Sport'),
      e('3', '🇮🇹 Calcio Sport'),
      e('4', 'News'),
    ];
    expect(matchGroups(entries, 'sport').map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(matchGroups(entries, 'fav').map((x) => x.id)).toEqual(['fav']);
    expect(matchGroups(entries, 'zzz')).toEqual([]);
    expect(matchGroups(entries, ' ')).toHaveLength(entries.length);
  });

  it("lists Live's search: channels, programmes on now, later ones, then everywhere; each capped", () => {
    const rows = rowsOf(Array.from({ length: 60 }, (_x, i) => ch(String(i), { name: `Aurora ${i}` })));
    const hit = (i: number, start: number): ProgrammeResult => ({
      row: rows[i]!,
      programme: { start, end: start + 1800, title: `Show ${i}` },
      also: 0,
      rank: 0,
      onAir: start <= 1000,
    });
    const items = liveSearchItems(
      matchChannels(rows.slice(0, 2), 'aurora'),
      { onNow: [hit(3, 900)], later: [hit(4, 2000)] },
      ' aur ',
    );
    expect(items.map((x) => (isRow(x) ? x.channel.id : 'hit' in x ? `hit:${x.hit.row.channel.id}` : x))).toEqual([
      '0',
      '1',
      'hit:3',
      'hit:4',
      { everywhere: 'aur' },
    ]);
    expect(items.map((x) => rowOf(x)?.channel.id)).toEqual(['0', '1', '3', '4', undefined]);
    // The guide still searching: the channels at once, then "everywhere".
    expect(liveSearchItems(matchChannels(rows, 'aurora 1', 5), undefined, 'aurora 1')).toHaveLength(6);
    // Caps: LIVE_CHANNELS channels, 40 programmes on now and 40 later.
    const many = Array.from({ length: 50 }, (_x, i) => hit(i, 900));
    const capped = liveSearchItems(matchChannels(rows, 'aurora'), { onNow: many, later: many }, 'aurora');
    expect(capped.filter(isRow)).toHaveLength(LIVE_CHANNELS);
    expect(capped.filter((x) => 'hit' in x)).toHaveLength(80);
    // Nothing typed: nothing to list.
    expect(liveSearchItems([], undefined, ' ')).toEqual([]);
  });
});

describe('number entry', () => {
  afterEach(() => vi.useRealTimers());

  it('commits the digits on OK or after the rest; "0" alone recalls; a missing number shows a moment', () => {
    vi.useFakeTimers();
    const opened: number[] = [];
    let recalls = 0;
    const n = createNumberEntry({ commit: (x) => (opened.push(x), x !== 99), recall: () => recalls++ });
    n.digit('0');
    expect(recalls).toBe(1);
    expect(n.store.getState().digits).toBe('');
    n.digit('1');
    n.digit('2');
    expect(n.store.getState().digits).toBe('12');
    expect(n.ok()).toBe(true);
    expect(opened).toEqual([12]);
    expect(n.ok()).toBe(false);
    n.digit('1');
    n.digit('0');
    vi.advanceTimersByTime(1999);
    expect(opened).toEqual([12]);
    vi.advanceTimersByTime(1);
    expect(opened).toEqual([12, 10]);
    n.digit('9');
    n.digit('9');
    n.ok();
    expect(n.store.getState().missing).toBe('99');
    vi.advanceTimersByTime(1500);
    expect(n.store.getState().missing).toBeUndefined();
    n.digit('5');
    expect(n.clear()).toBe(true);
    expect(n.clear()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(opened).toEqual([12, 10, 99]);
    expect(recalls).toBe(1);
    n.dispose();
  });
});

describe('now and next', () => {
  afterEach(() => vi.useRealTimers());

  it('reads the guide once for every row mounted during the rest; loading while the guide loads; null without', () => {
    vi.useFakeTimers();
    const s = source('a');
    const guide = guideOf({
      '1': [
        { start: 0, end: 100, title: 'A' },
        { start: 100, end: 200, title: 'B' },
      ],
    });
    let g: Guide | null | undefined = undefined;
    const epg = createEpgBatcher(
      () => g,
      () => 50,
    );
    const rows = allRows([{ source: s, channels: [ch('1'), ch('2')] }], false).rows;
    rows.forEach((r) => epg.want(r));
    rows.forEach((r) => epg.want(r));
    expect(epg.store.getState().epg).toEqual({});
    vi.advanceTimersByTime(EPG_BATCH_MS);
    expect(epg.store.getState().epg[rows[0]!.key]).toBe('loading');
    // The guide arrives: the old values stay until the batch replaces them.
    g = guide;
    epg.refresh();
    expect(epg.store.getState().epg[rows[0]!.key]).toBe('loading');
    vi.advanceTimersByTime(EPG_BATCH_MS);
    expect(guide.calls).toBe(2);
    expect(epg.store.getState().epg[rows[0]!.key]).toEqual({
      now: { start: 0, end: 100, title: 'A' },
      next: { start: 100, end: 200, title: 'B' },
    });
    expect(epg.store.getState().epg[rows[1]!.key]).toBeNull();
    // The same programmes keep their object (no new render); an unmounted row is not read again.
    const before = epg.store.getState().epg;
    epg.drop(rows[1]!.key);
    epg.refresh();
    vi.advanceTimersByTime(EPG_BATCH_MS);
    expect(guide.calls).toBe(3);
    expect(epg.store.getState().epg).toBe(before);
    g = null;
    epg.refresh();
    vi.advanceTimersByTime(EPG_BATCH_MS);
    expect(epg.store.getState().epg[rows[0]!.key]).toBeNull();
    epg.dispose();
  });

  it('between two programmes shows the one to come', () => {
    const guide = guideOf({ '1': [{ start: 100, end: 200, title: 'Later' }] });
    expect(nowNextOf(guide, '1', 50)).toEqual({ now: { start: 100, end: 200, title: 'Later' } });
    expect(nowNextOf(null, '1', 50)).toBeNull();
    expect(nowNextOf(undefined, '1', 50)).toBe('loading');
  });
});

describe('guide grid', () => {
  const now = 1_800_000_000; // a round 30 min step
  const progs: Programme[] = [
    { start: now - 3600, end: now - 1800, title: 'Past' },
    { start: now - 1800, end: now + 600, title: 'On' },
    { start: now + 600, end: now + 4200, title: 'Next' },
  ];
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is as wide as the timeline at its scale (ARVIO: 8 px a minute on a 1080p TV), and opens with now a lead in', () => {
    expect(windowSec(1368, 8)).toBe(10260);
    expect(windowSec(100, 8)).toBe(SNAP_SEC);
    const t = now + 17;
    expect(t - openingStart(t, 450)).toBe(450);
  });

  it('places the now line and the cells in a 90 min window', () => {
    const win = 5400;
    expect(nowLine(now + 1800, now, win)).toBeCloseTo(1 / 3);
    expect(nowLine(now + win + 1, now, win)).toBeUndefined();
    expect(nowLine(now - 1, now, win)).toBeUndefined();
    expect(clipped(progs[1]!, now, win)).toEqual([now, now + 600]);
    expect(clipped(progs[2]!, now, win)).toEqual([now + 600, now + 4200]);
    expect(clipped(progs[2]!, now + 1800, win)).toEqual([now + 1800, now + 4200]);
    const [l, r] = clipped(progs[0]!, now, win);
    expect(r <= l).toBe(true);
  });

  it('moves the window 30 min at a time from a half hour and keeps it within a week of now', () => {
    expect(shiftStart(now, 1, now, 7200)).toBe(now + SNAP_SEC);
    expect(shiftStart(now + 600, 1, now, 7200)).toBe(now + SNAP_SEC);
    expect(shiftStart(now + 600, -1, now, 7200)).toBe(now);
    expect(shiftStart(now, -1000, now, 7200)).toBe(now - 7 * 86400);
    expect(shiftStart(now, 1000, now, 7200)).toBe(now + 7 * 86400 - 7200);
  });

  it('renders a span around the window, which changes only once the window leaves it', () => {
    const { from, to } = spanOf(now + 600, 5400);
    expect(from % 3600).toBe(0);
    expect(from).toBeLessThanOrEqual(now + 600 - 2700);
    expect(to).toBeGreaterThanOrEqual(now + 600 + 5400 * 1.5);
    expect(inSpan(now + 1200, 5400, from, to)).toBe(true);
    expect(inSpan(to - 5399, 5400, from, to)).toBe(false);
  });

  it('follows the focus: unchanged while the programme shows whole, else the least move on half hours', () => {
    const win = 7200;
    // Whole in the window: no move.
    expect(revealStart(progs[2]!, now, now, win)).toBe(now);
    // After the window: it ends at the window's right edge (on a half hour).
    const later = { start: now + 7200, end: now + 9000, title: 'Later' };
    expect(revealStart(later, now, now, win)).toBe(now + SNAP_SEC);
    // Before it: the window starts at its half hour.
    expect(revealStart(progs[0]!, now, now, win)).toBe(now - 3600);
    // Longer than the window: unchanged while a third shows, else from its start.
    const film = { start: now - 1800, end: now + 9000, title: 'Film' };
    expect(revealStart(film, now, now, win)).toBe(now);
    expect(revealStart(film, now + 8000, now, win)).toBe(now - 1800);
  });

  it('finds the programme at a time by binary search, else the next, else the last', () => {
    expect(programmeAt(progs, now)).toBe(1);
    expect(programmeAt(progs, now - 1800)).toBe(1);
    expect(programmeAt(progs, now - 5000)).toBe(0);
    expect(programmeAt(progs, now + 99999)).toBe(2);
    expect(programmeAt([], now)).toBe(-1);
  });

  it('plays live on air, catch-up for a kept past programme, and shows the schedule for the rest', () => {
    const c = ch('1');
    expect(okAction(c, progs[1], now)).toEqual({ play: 'live' });
    expect(okAction(c, undefined, now)).toEqual({ play: 'live' });
    expect(okAction(c, progs[2], now)).toEqual({ info: true });
    expect(okAction(c, progs[0], now)).toEqual({ info: true });
    expect(okAction(ch('2', { catchupDays: 1 }), progs[0], now)).toEqual({ play: 'catchup' });
    expect(
      okAction(ch('2', { catchupDays: 1 }), { start: now - 2 * 86400, end: now - 2 * 86400 + 60, title: 'Old' }, now),
    ).toEqual({ info: true });
  });

  it('names the near days', () => {
    expect(nearDay(now, now)).toBe('today');
    expect(nearDay(now + 86400, now)).toBe('tomorrow');
    expect(nearDay(now - 86400, now)).toBe('yesterday');
    expect(nearDay(now + 3 * 86400, now)).toBeUndefined();
  });

  it('gives local midnights across a daylight-saving change (dst-oct, dst-mar)', () => {
    vi.stubEnv('TZ', 'Europe/Rome');
    for (const [anchor, short] of [
      [Date.UTC(2026, 9, 25, 1) / 1000, 25],
      [Date.UTC(2027, 2, 28, 1) / 1000, 23],
    ] as const) {
      const d = days(anchor, 1, 1);
      expect(d).toHaveLength(3);
      for (const x of d) {
        const t = new Date(x * 1000);
        expect([t.getHours(), t.getMinutes()]).toEqual([0, 0]);
      }
      expect((d[2]! - d[1]!) / 3600).toBe(short);
      expect((d[1]! - d[0]!) / 3600).toBe(24);
      expect(nearDay(d[2]!, anchor)).toBe('tomorrow');
    }
  });
});
