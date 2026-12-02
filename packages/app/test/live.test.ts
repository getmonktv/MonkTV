import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Guide, Programme, Source, SourceEntry } from '@monktv/sources';
import {
  allRows,
  buildRail,
  createEpgBatcher,
  EPG_BATCH_MS,
  findByNumber,
  liveKey,
  nowNextOf,
  rowsFor,
  type SourceLive,
} from '../src/screens/live/model';
import {
  cellBox,
  nearDay,
  nowLine,
  okAction,
  openingStart,
  programmeAt,
  shiftStart,
  SNAP_SEC,
  WIDTH_SEC,
} from '../src/screens/guide/grid';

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

describe('now and next', () => {
  afterEach(() => vi.useRealTimers());

  it('reads the guide once for every row that mounted during the rest, and gives null without a guide', () => {
    vi.useFakeTimers();
    const s = source('a');
    const guide = guideOf({
      '1': [
        { start: 0, end: 100, title: 'A' },
        { start: 100, end: 200, title: 'B' },
      ],
    });
    const epg = createEpgBatcher(
      (sid) => (sid === 'a' ? guide : undefined),
      () => 50,
    );
    const rows = allRows([{ source: s, channels: [ch('1'), ch('2')] }], false).rows;
    rows.forEach((r) => epg.want(r));
    rows.forEach((r) => epg.want(r));
    expect(epg.store.getState().epg).toEqual({});
    vi.advanceTimersByTime(EPG_BATCH_MS);
    expect(guide.calls).toBe(2);
    expect(epg.store.getState().epg[rows[0]!.key]).toEqual({
      now: { start: 0, end: 100, title: 'A' },
      next: { start: 100, end: 200, title: 'B' },
    });
    expect(epg.store.getState().epg[rows[1]!.key]).toBeNull();
    epg.reset();
    expect(epg.store.getState().epg).toEqual({});
    epg.dispose();
  });

  it('between two programmes shows the one to come', () => {
    const guide = guideOf({ '1': [{ start: 100, end: 200, title: 'Later' }] });
    expect(nowNextOf(guide, '1', 50)).toEqual({ now: { start: 100, end: 200, title: 'Later' } });
    expect(nowNextOf(undefined, '1', 50)).toBeNull();
  });
});

describe('guide grid', () => {
  const now = 1_800_000_000; // a round 30 min step
  const progs: Programme[] = [
    { start: now - 3600, end: now - 1800, title: 'Past' },
    { start: now - 1800, end: now + 600, title: 'On' },
    { start: now + 600, end: now + 4200, title: 'Next' },
  ];

  it('opens a 2 h window on a 30 min step with now in its first half', () => {
    const start = openingStart(now + 600);
    expect(start % SNAP_SEC).toBe(0);
    const f = nowLine(now + 600, start)!;
    expect(f).toBeGreaterThan(0.2);
    expect(f).toBeLessThan(0.6);
    expect(nowLine(now + WIDTH_SEC * 2, start)).toBeUndefined();
  });

  it('moves the window 30 min at a time and keeps it within a week of now', () => {
    expect(shiftStart(now, 1, now)).toBe(now + SNAP_SEC);
    expect(shiftStart(now, -1000, now)).toBe(now - 7 * 86400);
  });

  it('finds the programme at a time by binary search, else the next, else the last', () => {
    expect(programmeAt(progs, now)).toBe(1);
    expect(programmeAt(progs, now - 1800)).toBe(1);
    expect(programmeAt(progs, now - 5000)).toBe(0);
    expect(programmeAt(progs, now + 99999)).toBe(2);
    expect(programmeAt([], now)).toBe(-1);
  });

  it('clips cells to the window', () => {
    expect(cellBox(progs[1]!, now)).toEqual({ left: 0, width: 600 / WIDTH_SEC });
  });

  it('plays live on air, catch-up for a kept past programme, and nothing else', () => {
    const c = ch('1');
    expect(okAction(c, progs[1], now)).toEqual({ play: 'live' });
    expect(okAction(c, undefined, now)).toEqual({ play: 'live' });
    expect(okAction(c, progs[2], now)).toEqual({ cannot: 'future' });
    expect(okAction(c, progs[0], now)).toEqual({ cannot: 'no-catchup' });
    expect(okAction(ch('2', { catchupDays: 1 }), progs[0], now)).toEqual({ play: 'catchup' });
    expect(
      okAction(ch('2', { catchupDays: 1 }), { start: now - 2 * 86400, end: now - 2 * 86400 + 60, title: 'Old' }, now),
    ).toEqual({ cannot: 'no-catchup' });
  });

  it('names the near days', () => {
    expect(nearDay(now, now)).toBe('today');
    expect(nearDay(now + 86400, now)).toBe('tomorrow');
    expect(nearDay(now - 86400, now)).toBe('yesterday');
    expect(nearDay(now + 3 * 86400, now)).toBeUndefined();
  });
});
