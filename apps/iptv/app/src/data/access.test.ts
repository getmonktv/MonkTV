// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Category, SectionView } from '../contracts';
import { RowFlag } from '../contracts';
import { pinGate, PIN_MAX_TRIES } from '../screens/settings/pin';
import { FAKE_SOURCE_ID, FakeDataClient } from '../testing/fake-data';
import { allowedCount, allowedOf, hiddenIn, isBlocked, isUnlocked, lockNow, unlock, useHidden } from './access';

const SRC = FAKE_SOURCE_ID;

/** `cats[c]` lists the rows of category c; rows may be in several. */
function section(cats: { rid: string; adult?: boolean; rows: number[] }[], count: number, adultRows: number[] = []): SectionView {
  const flags = new Uint8Array(count);
  for (const i of adultRows) flags[i] = RowFlag.adult;
  const members = cats.map((c) => Uint32Array.from(c.rows));
  const all = Uint32Array.from({ length: count }, (_, i) => i);
  return {
    kind: 'live', count, rev: 1, flags, ext: new Uint8Array(count), name: (i) => `row ${i}`, icon: () => undefined,
    categories: cats.map((c, order): Category => ({ rid: c.rid, name: c.rid, order, ...(c.adult ? { adult: true } : {}) })),
    members: (c) => members[c]!, reps: (c) => members[c]!, order: () => all,
  };
}
const shown = (data: FakeDataClient, s: SectionView): number[] => Array.from(allowedOf(s.order('provider'), hiddenIn(data, SRC, s).blocked));
const lockGroups = (data: FakeDataClient, locked: string[], hidden: string[] = []) => data.user.setGroups(SRC, { hidden, renamed: {}, locked });

beforeEach(lockNow);
afterEach(() => { cleanup(); lockNow(); });

describe('the rule', () => {
  // Rows: 0 open, 1 adult category, 2 flagged adult in the open category, 3 locked category, 4 locked and open, 5 hidden group.
  const make = () => section([
    { rid: 'open', rows: [0, 2, 4] }, { rid: 'xxx', adult: true, rows: [1] }, { rid: 'kids-no', rows: [3, 4] }, { rid: 'away', rows: [5] },
  ], 6, [2]);
  const PIN = '1234';
  const table: { name: string; steps(d: FakeDataClient): Promise<unknown>; rows: number[] }[] = [
    { name: 'no PIN: hidden all the same', steps: async () => undefined, rows: [0, 5] },
    { name: 'PIN set, not entered', steps: (d) => d.user.pin.set(PIN), rows: [0, 5] },
    { name: 'unlocked', steps: async (d) => { await d.user.pin.set(PIN); unlock(); }, rows: [0, 1, 2, 3, 4, 5] },
    { name: 'relocked', steps: async (d) => { await d.user.pin.set(PIN); unlock(); lockNow(); }, rows: [0, 5] },
    { name: 'another source becomes active', steps: async (d) => { unlock(); d.setActiveSource('other'); }, rows: [0, 1, 2, 3, 4, 5] },
    { name: 'a hidden group only leaves the rails: its rows stay', steps: (d) => lockGroups(d, ['kids-no'], ['away']), rows: [0, 5] },
    { name: 'a group that is hidden and locked is blocked', steps: (d) => lockGroups(d, ['kids-no', 'away'], ['away']), rows: [0] },
    { name: 'no locked group: adult rows only', steps: (d) => lockGroups(d, []), rows: [0, 3, 4, 5] },
  ];
  it.each(table)('$name', async ({ steps, rows }) => {
    const data = new FakeDataClient();
    const s = make();
    await lockGroups(data, ['kids-no']);
    await steps(data);
    expect(shown(data, s)).toEqual(rows);
  });

  it('isBlocked reads the section of its kind; an unknown section blocks nothing', async () => {
    const data = new FakeDataClient();
    const live = data.section(SRC, 'live')!;
    const adult = live.categories.findIndex((c) => c.adult);
    const row = live.members(adult)[1]!;
    expect(isBlocked(data, SRC, 'live', row)).toBe(true);
    expect(isBlocked(data, SRC, 'movie', row)).toBe(false);
    expect(isBlocked(data, 'nope', 'live', row)).toBe(false);
    unlock();
    expect(isBlocked(data, SRC, 'live', row)).toBe(false);
  });
});

describe('identity and cost', () => {
  it('hiddenIn and the filtered views keep their identity, also across an unlock and a relock', async () => {
    const data = new FakeDataClient();
    const s = data.section(SRC, 'live')!;
    const before = hiddenIn(data, SRC, s);
    const view = allowedOf(s.order('provider'), before.blocked);
    unlock();
    expect(hiddenIn(data, SRC, s).blocked).toBeUndefined();
    lockNow();
    expect(hiddenIn(data, SRC, s)).toBe(before);
    expect(allowedOf(s.order('provider'), before.blocked)).toBe(view);
    await lockGroups(data, [s.categories[0]!.rid]);
    expect(hiddenIn(data, SRC, s)).not.toBe(before);
    expect(isBlocked(data, SRC, 'live', s.members(0)[0]!)).toBe(true);
  });

  it('a view without hidden rows is returned as it is', () => {
    const view = Uint32Array.of(0, 1);
    expect(allowedOf(view, Uint8Array.of(0, 0, 1))).toBe(view);
    expect(allowedCount(Uint32Array.of(0, 2), Uint8Array.of(0, 0, 1))).toBe(1);
  });

  it('31k rows, 120 categories: built and filtered once', async () => {
    const N = 31_000, C = 120;
    const cats = Array.from({ length: C }, (_, c) => ({ rid: `c${c}`, rows: Array.from({ length: Math.ceil((N - c) / C) }, (_x, k) => c + k * C) }));
    const s = section(cats, N, Array.from({ length: 500 }, (_, k) => k * 60));
    const data = new FakeDataClient();
    await lockGroups(data, Array.from({ length: 20 }, (_, k) => `c${k * 3}`));
    const time = <T,>(f: () => T): [T, number] => { const t = performance.now(); const v = f(); return [v, performance.now() - t]; };
    const [first, build] = time(() => hiddenIn(data, SRC, s));
    const view = s.order('provider');
    const [out, filter] = time(() => allowedOf(view, first.blocked));
    const [, again] = time(() => { for (let k = 0; k < 1000; k++) allowedOf(view, hiddenIn(data, SRC, s).blocked); });
    console.info(`31k rows: rule ${build.toFixed(2)} ms, first filter ${filter.toFixed(2)} ms, 1000 cached reads ${again.toFixed(2)} ms`);
    expect(allowedOf(view, hiddenIn(data, SRC, s).blocked)).toBe(out);
    expect(out.length).toBeLessThan(N);
    // Generous bounds: they only catch work done again on every read.
    expect(build + filter).toBeLessThan(200);
    expect(again).toBeLessThan(200);
  });
});

describe('useHidden', () => {
  it('follows the lock and the locked groups, and nothing else', async () => {
    const data = new FakeDataClient();
    const s = data.section(SRC, 'live')!;
    const { result } = renderHook(() => useHidden(data, SRC, s));
    const first = result.current;
    expect(first.blocked).toBeDefined();
    await act(async () => { await data.user.setFavorite(`${SRC}|live|1` as never, true); });
    expect(result.current).toBe(first);
    act(unlock);
    expect(result.current.blocked).toBeUndefined();
    act(lockNow);
    expect(result.current).toBe(first);
    await act(async () => { await lockGroups(data, [s.categories[0]!.rid]); });
    expect(result.current.locked.has(0)).toBe(true);
  });
});

describe('PIN tries', () => {
  it('two gates of one app share the tries, the lockout and its end', async () => {
    let now = 1_000;
    const pin = { verify: async (x: string) => x === '1234', isSet: () => true, set: async () => undefined, clear: async () => undefined };
    const live = pinGate(pin, () => now), movies = pinGate(pin, () => now);
    for (let k = 1; k < PIN_MAX_TRIES; k++) expect(await (k % 2 ? live : movies).verify('0000')).toMatchObject({ reason: 'wrong', left: PIN_MAX_TRIES - k });
    expect(await movies.verify('0000')).toMatchObject({ reason: 'locked' });
    expect(await live.verify('1234')).toMatchObject({ reason: 'locked' });
    expect(isUnlocked()).toBe(false);
    now = live.lockedUntil() + 1;
    expect(await live.verify('1234')).toEqual({ ok: true });
  });
});
