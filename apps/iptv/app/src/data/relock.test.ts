// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ADDONS, RowFlag, type ItemRef, type PlaybackState, type SectionView } from '../contracts';
import { lockNow, unlock, useAccess } from './access';
import { stopHiddenOnLock } from './relock';

const refOf = (rid: number, source = 'a'): ItemRef => ({ source, kind: 'live', rid });
const section = { count: 2, categories: [], flags: Uint8Array.of(0, RowFlag.adult) } as unknown as SectionView;
let playing: ItemRef | undefined;
let off = (): void => undefined;
const stop = vi.fn(() => Promise.resolve());
const stopped = vi.fn();
let index = (ref: ItemRef): Promise<number> => Promise.resolve(Number(ref.rid));

beforeEach(() => {
  stop.mockClear(); stopped.mockClear();
  index = (ref) => Promise.resolve(Number(ref.rid));
  useAccess.setState({ unlocked: false });
  unlock();
  const user = { groups: () => ({ hidden: [], renamed: {}, locked: [] }) };
  off = stopHiddenOnLock({ user, section: (s: string) => (s === 'a' ? section : undefined), indexOf: (r: ItemRef) => index(r) } as never,
    { state: () => ({ ref: playing }) as PlaybackState, stop }, stopped);
});
afterEach(() => { off(); lockNow(); });
const settle = () => new Promise((r) => setTimeout(r, 5));

it.each([
  ['a hidden item stops', refOf(1), 1],
  ['an allowed item goes on', refOf(0), 0],
  ['an item no longer in the catalogue stops', refOf(-1), 1],
  ['an item of a source whose rows are not loaded stops', refOf(0, 'b'), 1],
  ['an add-on stream stops (its ref is in no catalogue)', { source: ADDONS, kind: 'movie', rid: 'tt0000001' } as ItemRef, 1],
  ['nothing playing', undefined, 0],
])('%s', async (_name, ref, calls) => {
  playing = ref;
  lockNow();
  await settle();
  expect([stop.mock.calls.length, stopped.mock.calls.length]).toEqual([calls, calls]);
});

it('a failed lookup stops it', async () => {
  playing = refOf(0);
  index = () => Promise.reject(new Error('rpc'));
  lockNow();
  await settle();
  expect(stop).toHaveBeenCalledTimes(1);
});

it('a late answer does not stop another item, nor anything once unlocked again', async () => {
  let answer = (_i: number): void => undefined;
  index = () => new Promise<number>((r) => { answer = r; });
  playing = refOf(1);
  lockNow();
  playing = refOf(0);
  answer(1);
  await settle();
  playing = refOf(1);
  unlock();
  lockNow();
  unlock();
  answer(1);
  await settle();
  expect(stop).not.toHaveBeenCalled();
});
