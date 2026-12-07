// The channel list without the list in memory (core/channels): the header the sync stores, the page reader and its
// small cache, numbers, ids, and the search scan. Storage is the in-memory kv; no network.
import { describe, expect, it } from 'vitest';
import { listSource, onChannelsChanged } from '../src/core/library';
import type { LiveRow } from '../src/core/library';
import { HEAD, openList } from '../src/core/channels';
import { forget, kvGet, kvSetRows } from '../src/core/store';
import { removeSource } from '../src/index';
import type { ChannelList } from '../src/index';

const signal = (): AbortSignal => new AbortController().signal;

/** 2500 channels: News and Sport interleaved by blocks of 100, every 10th adult, numbers from 101 on the first 1000
 *  (the rest have none), catch-up on Sport, 'IT|' names in News. */
function rows(): LiveRow[] {
  return Array.from({ length: 2500 }, (_x, i) => {
    const group = i >= 2400 ? undefined : Math.floor(i / 100) % 2 ? 'Sport' : 'News';
    const r: LiveRow = { id: `c${i}`, name: group === 'News' ? `IT| Aurora ${i}` : `Orsa ${i}`, url: 'u' };
    if (group) r.group = group;
    if (i % 10 === 9) r.adult = true;
    if (i < 1000) r.number = 101 + i;
    if (group === 'Sport') r.catchupDays = 2;
    return r;
  });
}

async function synced(id: string, live: LiveRow[]): Promise<ChannelList> {
  const src = listSource(
    { id, kind: 'm3u', name: 'x', enabled: true },
    {
      lists: async (_s, _p, save) => {
        await save('live', live.slice());
        await save('movies', []);
        await save('series', []);
        return { urls: [], from: 'playlist', own: false };
      },
      stream: () => Promise.reject(new Error('no stream here')),
    },
  );
  await src.sync!(signal());
  return (await src.channels!(signal()))!;
}

describe('channel list', () => {
  it('keeps counts, runs and numbers in memory and reads channels a page at a time, 2 pages and 256 channels read kept', async () => {
    const id = 'src_ch_head';
    try {
      const l = await synced(id, rows());
      expect(l.count).toBe(2500);
      expect(l.groups).toEqual(['', 'News', 'Sport']);
      // Buckets: (none, none adult, News, News adult, Sport, Sport adult).
      expect(Array.from(l.buckets.count)).toEqual([90, 10, 1080, 120, 1080, 120]);
      expect(Array.from(l.buckets.first)).toEqual([2400, 2409, 0, 9, 100, 109]);
      expect(Array.from(l.buckets.catchup)).toEqual([0, 0, 0, 0, 1080, 120]);
      expect(l.buckets.tag).toEqual(['', '', 'IT', 'IT', '', '']);
      expect(l.bucketAt(0)).toBe(2);
      expect(l.bucketAt(9)).toBe(3);
      expect(l.bucketAt(150)).toBe(4);
      expect(l.bucketAt(2499)).toBe(1);
      // The provider's number, else the position + 1.
      expect(l.withNumber(101)).toEqual([0]);
      expect(l.withNumber(1100)).toEqual([999, 1099]);
      expect(l.withNumber(1002)).toEqual([901, 1001]);
      expect(l.withNumber(3)).toEqual([]);
      expect(await l.find(['c5', 'c2499', 'nope'])).toEqual([5, 2499, -1]);

      expect(l.peek(1400)).toBeUndefined();
      expect(await l.read(1400)).toMatchObject({ id: 'c1400', name: 'IT| Aurora 1400', group: 'News', pos: 1400 });
      expect(l.peek(1999)?.id).toBe('c1999');
      expect(await l.read(2500)).toBeUndefined();

      // A longer list: two pages stay, and the channels read one by one. Its sync says when it is stored.
      const told: string[] = [];
      const off = onChannelsChanged((sid) => told.push(sid));
      const big = await synced(
        id,
        Array.from({ length: 9500 }, (_x, i) => ({ id: `b${i}`, name: `B ${i}` })),
      );
      off();
      expect(told).toEqual([id]);
      await big.read(0);
      await big.read(1000);
      expect(big.peek(5)?.id).toBe('b5');
      await big.read(2000);
      // Page 0 was the most recent use (the peek): page 1 leaves, but the channel read stays.
      expect(big.peek(1005)).toBeUndefined();
      expect(big.peek(1000)?.id).toBe('b1000');
      await big.read(9000);
      expect(big.peek(5)).toBeUndefined();
      expect(big.peek(0)?.id).toBe('b0');
      expect(big.peek(2001)?.id).toBe('b2001');
      expect(big.peek(9001)?.id).toBe('b9001');
      // The old list's object finds no page of the new one.
      expect(await l.read(0)).toBeUndefined();
    } finally {
      await removeSource(id);
    }
  });

  it('a list stored before headers gets one built from its pages; a header of another list is not used', async () => {
    const id = 'src_ch_old';
    try {
      await kvSetRows(id, 'live', rows(), signal());
      expect(await kvGet(id, HEAD)).toBeUndefined();
      const l = (await openList(id))!;
      expect(Array.from(l.buckets.count)).toEqual([90, 10, 1080, 120, 1080, 120]);
      expect(await l.find(['c42'])).toEqual([42]);
      // Built once and stored (nothing was syncing).
      expect((await kvGet<{ g: number }>(id, HEAD))?.g).toBe(1);
      // The list replaced without its header: the stored one describes generation 1, so it is built again.
      await kvSetRows(id, 'live', [{ id: 'x', name: 'X' }], signal());
      forget(id);
      const n = (await openList(id))!;
      expect(n.count).toBe(1);
      expect(await n.find(['x', 'c42'])).toEqual([0, -1]);
    } finally {
      await removeSource(id);
    }
  });

  it('searches names and numbers with the ranks of Live, list order inside a rank, a limit and a filter', async () => {
    const id = 'src_ch_search';
    try {
      const names = ['Aurora Uno', 'IT| Aurora', 'Aurora', 'Super Aurora', 'Auroras', 'Uno Aurora 12', 'Telé Aurora'];
      const l = await synced(
        id,
        names.map((name, i) => ({ id: `${i}`, name, ...(i === 5 ? { number: 12 } : {}) })),
      );
      const all = (): boolean => true;
      const ids = async (q: string, limit = 10, keep: (p: number) => boolean = all): Promise<string[]> =>
        (await l.search(q, limit, keep, signal())).map((m) => m.channel.id);
      // Exact (with or without the tag), then starts, then each word starts a word, then contains.
      expect(await ids('aurora')).toEqual(['1', '2', '0', '4', '3', '5', '6']);
      expect((await l.search('aurora', 10, all, signal())).map((m) => m.rank)).toEqual([1, 1, 2, 2, 3, 3, 3]);
      expect(await ids('rora')).toEqual(['0', '1', '2', '3', '4', '5', '6']);
      expect(await ids('tele')).toEqual(['6']);
      // A number: its channel first, then names that have it.
      expect(await ids('12')).toEqual(['5']);
      expect(await ids('3')).toEqual(['2']);
      expect(await ids('aurora', 3)).toEqual(['1', '2', '0']);
      expect(await ids('aurora', 10, (p) => p !== 1)).toEqual(['2', '0', '4', '3', '5', '6']);
      expect(await ids('zzz')).toEqual([]);
      const c = new AbortController();
      c.abort();
      await expect(l.search('aurora', 10, all, c.signal)).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      await removeSource(id);
    }
  });
});
