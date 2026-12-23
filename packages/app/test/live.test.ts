import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Guide, Programme, Source, SourceEntry } from '@monktv/sources';
import { listOf } from '@monktv/sources/testing';
import {
  allOf,
  buildRail,
  commonTag,
  createEpgBatcher,
  createNumberEntry,
  EPG_BATCH_MS,
  findByNumber,
  known,
  liveIndex,
  liveRow,
  matchGroups,
  monogram,
  NO_ROWS,
  nowNextOf,
  placeIn,
  rowsFor,
  rowsOf,
  searchChannels,
  shows,
  type RailEntry,
  type Rows,
  type SourceLive,
} from '../src/live/model';
import {
  SNAP_SEC,
  clipped,
  followStart,
  revealStart,
  spanOf,
  inSpan,
  days,
  nearDay,
  nowLine,
  okAction,
  openingStart,
  programmeAt,
  programmeShown,
  shiftStart,
  windowSec,
} from '../src/live/grid';
import { channelKey } from '../src/state/user';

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
    load: async () => undefined,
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

/** The rows of a list, as read. */
const ids = (rows: Rows): string[] => Array.from({ length: rows.length }, (_x, i) => rows.at(i)?.channel.id ?? '?');

describe('live rail and rows', () => {
  const a = source('a', 'Alpha'),
    b = source('b', 'Beta');
  const data: SourceLive[] = [
    {
      source: a,
      list: listOf([
        ch('1', { group: 'News', number: 101 }),
        ch('2', { group: 'Sport' }),
        ch('3', { group: 'Night', adult: true }),
        ch('4', { group: 'News' }),
      ]),
    },
    { source: b, list: listOf([ch('x', { group: 'Kids' })]) },
  ];
  afterEach(() => known.clear());

  it('hides adult channels and their groups unless they are shown', () => {
    const all = liveIndex(data, false);
    const rail = buildRail(all, [], [], labels);
    expect(rail.map((e) => e.id)).toEqual(['all:a', 'g:a:News', 'g:a:Sport', 'all:b', 'g:b:Kids']);
    expect(rail[0]).toMatchObject({ label: 'Alpha', count: 3 });
    expect(rail[1]).toMatchObject({ count: 2, indent: true });
    const shown = buildRail(liveIndex(data, true), [], [], labels);
    expect(shown.map((e) => e.id)).toContain('g:a:Night');
  });

  it('leaves the hidden groups out everywhere, and the other channels keep their numbers', () => {
    const groups = { a: { hidden: ['News'] } };
    const all = liveIndex(data, false, groups);
    expect(ids(allOf(all, 'a')).concat(ids(allOf(all, 'b')))).toEqual(['2', 'x']);
    expect([allOf(all, 'a').at(0)!.num, allOf(all, 'b').at(0)!.num]).toEqual([2, 1]);
    expect(shows(all, 'a', 0)).toBe(false);
    // A number of a hidden channel reaches nothing.
    expect(findByNumber(101, NO_ROWS, all, 'a')).toBeUndefined();
    known.set(channelKey('a', '1'), 0);
    const rail = buildRail(all, [channelKey('a', '1')], [], labels, groups);
    expect(rail.map((e) => e.id)).toEqual(['all:a', 'g:a:Sport', 'all:b', 'g:b:Kids']);
    expect(rail[0]!.count).toBe(1);
  });

  it('leaves a locked group out of every list until the PIN opened it, and lists it shut only where it can open', () => {
    const groups = { a: { locked: ['News'], order: ['Sport'] } };
    const all = liveIndex(data, false, groups);
    expect(ids(allOf(all, 'a')).concat(ids(allOf(all, 'b')))).toEqual(['2', 'x']);
    expect(shows(all, 'a', 3)).toBe(false);
    expect(all.of.get('a')!.shut).toEqual(new Map([['News', 2]]));
    // Its numbers reach nothing, its favourites are gone, and CH± never walks it.
    expect(findByNumber(101, NO_ROWS, all, 'a')).toBeUndefined();
    known.set(channelKey('a', '1'), 0);
    const elsewhere = buildRail(all, [channelKey('a', '1')], [], labels, groups);
    expect(elsewhere.map((e) => e.id)).toEqual(['all:a', 'g:a:Sport', 'all:b', 'g:b:Kids']);
    expect(elsewhere[0]!.count).toBe(1);
    const tv = buildRail(all, [], [], labels, groups, true);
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
      ).length,
    ).toBe(0);
    // Opened this session: back everywhere, still marked as locked.
    const open = liveIndex(data, false, groups, { a: ['News'] });
    expect(ids(allOf(open, 'a')).concat(ids(allOf(open, 'b')))).toEqual(['1', '2', '4', 'x']);
    expect(open.of.get('a')!.shut).toBeUndefined();
    const rail = buildRail(open, [], [], labels, groups, true);
    expect(rail.find((e) => e.id === 'g:a:News')).toMatchObject({ count: 2, lock: 'open' });
    expect(
      ids(
        rowsFor(
          rail.find((e) => e.id === 'g:a:News'),
          open,
          [],
          [],
        ),
      ),
    ).toEqual(['1', '4']);
  });

  it('lists a shut group in the provider order, a hidden one never, and a source all locked by its groups only', () => {
    const groups = { a: { locked: ['News', 'Sport'], hidden: ['Sport'] }, b: { locked: ['Kids'] } };
    const all = liveIndex(data, true, groups);
    const rail = buildRail(all, [], [], labels, groups, true);
    expect(rail.map((e) => [e.id, e.lock])).toEqual([
      ['all:a', undefined],
      ['g:a:News', 'shut'],
      ['g:a:Night', undefined],
      ['g:b:Kids', 'shut'],
    ]);
    expect(buildRail(all, [], [], labels, groups).map((e) => e.id)).toEqual(['all:a', 'g:a:Night']);
  });

  it('orders the groups as the user did, then the others as the provider sends them', () => {
    const groups = { a: { order: ['Sport', 'Gone'] } };
    const all = liveIndex(data, true, groups);
    const rail = buildRail(all, [], [], labels, groups);
    expect(rail.filter((e) => e.sourceId === 'a').map((e) => e.id)).toEqual([
      'all:a',
      'g:a:Sport',
      'g:a:News',
      'g:a:Night',
    ]);
  });

  it('puts Favourites and Recent first, only with channels it still has, and one source reads "All channels"', () => {
    const one = data.slice(0, 1);
    const all = liveIndex(one, false);
    const favs = [channelKey('a', '4'), channelKey('gone', '9')];
    known.set(channelKey('a', '4'), 3);
    known.set(channelKey('a', '2'), 1);
    known.set(channelKey('gone', '9'), -1);
    const rail = buildRail(all, favs, [channelKey('a', '2')], labels);
    expect(rail.slice(0, 3).map((e) => [e.id, e.label, e.count])).toEqual([
      ['fav', 'Favourites', 1],
      ['recent', 'Recent', 1],
      ['all:a', 'All channels', 3],
    ]);
    expect(ids(rowsFor(rail[0], all, favs, []))).toEqual(['4']);
    expect(
      ids(
        rowsFor(
          rail.find((e) => e.id === 'g:a:News'),
          all,
          favs,
          [],
        ),
      ),
    ).toEqual(['1', '4']);
  });

  it('numbers channels by the provider, else by position, and finds them in the list shown first', () => {
    const all = liveIndex(data, false);
    const at = (x: { d: SourceLive; pos: number } | undefined): string | undefined =>
      x && `${x.d.source.entry.id}:${x.d.list.peek(x.pos)?.id}`;
    expect([0, 1, 2].map((i) => allOf(all, 'a').at(i)!.num)).toEqual([101, 2, 4]);
    expect(at(findByNumber(101, NO_ROWS, all, 'a'))).toBe('a:1');
    // Number 1 exists in source b (by position): found when nothing nearer has it.
    expect(at(findByNumber(1, NO_ROWS, all, 'a'))).toBe('b:x');
    expect(at(findByNumber(1, allOf(all, 'b'), all, 'b'))).toBe('b:x');
    // In the list shown: its index there, and CH± walks that list; else CH± walks all of its source.
    const shownB = allOf(all, 'b');
    const inShown = findByNumber(1, shownB, all, 'b')!;
    expect([inShown.at, inShown.zap() === shownB]).toEqual([0, true]);
    const away = findByNumber(1, NO_ROWS, all, 'a')!;
    expect([away.at, away.zap().length]).toEqual([-1, allOf(all, 'b').length]);
    expect(findByNumber(999, NO_ROWS, all, undefined)).toBeUndefined();
  });

  it('a list of rows finds a channel by its position, not one of another list', () => {
    const rows = allOf(liveIndex(data, false), 'a');
    expect(rows.indexOf('a', { id: '4', name: 'x', pos: 3 })).toBe(2);
    expect(rows.indexOf('a', { id: 'other', name: 'x', pos: 3 })).toBe(-1);
    expect(rows.indexOf('b', { id: '4', name: 'x', pos: 3 })).toBe(-1);
    expect(rows.tag).toBeUndefined();
    expect(rows.where(1)?.pos).toBe(1);
    // A sync moved it since it was read: where it is now, for a channel the user keeps (the one that plays).
    known.set(channelKey('a', '4'), 3);
    expect(rows.indexOf('a', { id: '4', name: 'x', pos: 1 })).toBe(2);
    expect([rows.stored, rowsOf([rows.at(0)!]).stored]).toEqual([true, false]);
  });

  it('finds a row again once Recent changed its order, not in the list of another sync', () => {
    ['1', '2', '4'].forEach((id) => known.set(channelKey('a', id), Number(id) - 1));
    const recent = (order: string[], of = data): Rows => {
      const keys = order.map((id) => channelKey('a', id));
      return rowsFor({ id: 'recent', kind: 'recent', label: '', count: 0 }, liveIndex(of, false), [], keys);
    };
    // '4' was third and has just opened.
    const place = recent(['1', '2', '4']).where(2);
    const now = recent(['4', '1', '2']);
    expect(placeIn(now, place)).toBe(0);
    expect(now.at(0)!.channel.id).toBe('4');
    expect(placeIn(recent(['1', '2']), place)).toBe(-1);
    const synced = [{ source: a, list: listOf([ch('0'), ch('1'), ch('2'), ch('4')]) }];
    expect(placeIn(recent(['4', '1', '2'], synced), place)).toBe(-1);
    expect(placeIn(now, undefined)).toBe(-1);
  });

  it('searches the channels shown of every source: by rank, then the sources’ order', async () => {
    const all = liveIndex(data, false, { a: { hidden: ['Sport'] } });
    const found = await searchChannels(all, 'channel', 10, new AbortController().signal);
    expect(found.map((m) => m.row.channel.id)).toEqual(['1', '4', 'x']);
    expect((await searchChannels(all, 'x', 10, new AbortController().signal)).map((m) => m.row.key)).toEqual([
      channelKey('b', 'x'),
    ]);
  });
});

describe('names and matching', () => {
  const s = source('a');

  it('finds the provider tag every name has', () => {
    expect(commonTag(['IT| Uno', 'IT: Due'])).toBe('IT');
    expect(commonTag(['IT| Uno', 'Due'])).toBeUndefined();
    expect(commonTag(['IT| Uno', 'US: Due'])).toBeUndefined();
    expect(commonTag([])).toBeUndefined();
    // A list's tag comes from its header: News is all 'IT|'.
    const l = listOf([ch('1', { name: 'IT| Uno', group: 'News' }), ch('2', { name: 'Due', group: 'Other' })]);
    const all = liveIndex([{ source: s, list: l }], false);
    expect(
      rowsFor({ id: 'g:a:News', kind: 'group', label: '', count: 1, sourceId: 'a', group: 'News' }, all, [], []).tag,
    ).toBe('IT');
    expect(allOf(all, 'a').tag).toBeUndefined();
  });

  it('makes a monogram of the name without its tag', () => {
    expect(monogram('IT| AURORA UNO')).toBe('AU');
    expect(monogram('Borea')).toBe('B');
    expect(monogram('[DAB] tramonto uno')).toBe('DT');
    expect(monogram('Первый канал')).toBe('ПК');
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
    const rows = [ch('1', { pos: 0 }), ch('2', { pos: 1 })].map((c) => liveRow(s, c));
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

  it('is as wide as the timeline at its scale (8 px a minute on a 1080p TV), and opens with now a lead in', () => {
    expect(windowSec(1368, 8)).toBe(10260);
    expect(windowSec(100, 8)).toBe(SNAP_SEC);
    const t = now + 17;
    expect(t - openingStart(t, 450)).toBe(450);
  });

  it('follows the clock: stays while it shows now, then opens at now again', () => {
    const start = openingStart(now, 450);
    expect(followStart(start, now + 5400, 10260, 450)).toBe(start);
    expect(followStart(start, now + 3 * 3600, 10260, 450)).toBe(now + 3 * 3600 - 450);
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

  it('has nothing to put the ring on in a hole longer than the window', () => {
    const at = (h: number): number => now + h * 3600;
    const night: Programme[] = [
      { start: at(-2), end: at(-0.5), title: 'Late' },
      { start: at(4), end: at(5), title: 'Morning' },
    ];
    const win = 10140;
    // Opened at now: the evening is over, the morning is after the right edge.
    expect(programmeShown(night, now, now - 450, win)).toBeUndefined();
    expect(programmeShown(night, at(3), at(2), win)?.title).toBe('Morning');
    // A time the window left behind counts as its edge.
    expect(programmeShown(night, now, at(-2), win)).toBeUndefined();
    expect(programmeShown(night, now, at(-4), win)?.title).toBe('Late');
    expect(programmeShown([], now, now, win)).toBeUndefined();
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
