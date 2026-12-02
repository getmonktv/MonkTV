// Guide.search on the compact guide, foldText and channelLabel: pure, no network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { channelLabel } from '../src/core/match';
import { foldText } from '../src/core/util';
import { CompactGuide, SEARCH_CAP } from '../src/xmltv/guide';
import type { GuideData } from '../src/xmltv/guide';

const signal = (): AbortSignal => new AbortController().signal;
type Block = GuideData['b'][number];
/** One block from [start, end, title] rows. */
const block = (rows: Array<[number, number, string]>): Block => [
  rows.map((r) => r[0]),
  rows.map((r) => r[1]),
  rows.map((r) => r[2]),
  rows.map(() => ''),
];

describe('foldText', () => {
  it('drops case, accents and punctuation, and keeps every script', () => {
    expect(foldText('IT| Telé-Giornale!')).toBe('it tele giornale');
    expect(foldText('  «Quiz»… “sera” ')).toBe('quiz sera');
    expect(foldText('Новости 24')).toBe('новости 24');
    expect(foldText('Ειδήσεις')).toBe('ειδησεις');
    expect(foldText('Ocean’s 8')).toBe('ocean s 8');
  });
});

describe('channelLabel', () => {
  it('takes the provider prefix apart, and nothing else', () => {
    expect(channelLabel('IT| AURORA UNO')).toEqual({ tag: 'IT', name: 'AURORA UNO' });
    expect(channelLabel('|IT| Rai 1')).toEqual({ tag: 'IT', name: 'Rai 1' });
    expect(channelLabel('US: Orsa Due')).toEqual({ tag: 'US', name: 'Orsa Due' });
    expect(channelLabel('EX YU: Quarzo Due')).toEqual({ tag: 'EX YU', name: 'Quarzo Due' });
    expect(channelLabel('EXYU: Quarzo Due')).toEqual({ tag: 'EX YU', name: 'Quarzo Due' });
    expect(channelLabel('ITA| X')).toEqual({ tag: 'ITA', name: 'X' });
    for (const n of ['SKY: Sport', 'Rai 1: News', '4K| X', 'Aurora Uno', 'IT|'])
      expect(channelLabel(n)).toEqual({ name: n });
  });

  it('computes a channel once', () => {
    const c = { id: '1', name: 'IT| Aurora' };
    expect(channelLabel(c)).toBe(channelLabel(c));
    expect(channelLabel(c)).toEqual({ tag: 'IT', name: 'Aurora' });
  });
});

describe('Guide.search', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const NOW = 10_000;
  const guide = (extra = 0): CompactGuide =>
    new CompactGuide(
      {
        v: 1,
        ids: ['a', 'b', 'c', 'd'],
        blocks: [0, 1, 1, 2],
        // 'd' reads block 2 an hour late (tvg-shift).
        shifts: [0, 0, 0, 3600],
        b: [
          block([
            [9_000, 10_500, 'Notiziario della sera'],
            [10_500, 12_000, 'Notiziario'],
            [12_000, 13_000, 'Il notiziario'],
            [13_000, 14_000, 'Telegiornale'],
          ]),
          block([
            [9_500, 11_000, 'Notiziario flash'],
            [11_000, 12_000, 'Cartoni'],
          ]),
          block([[6_000, 7_000, 'Quiz sera']]),
        ],
      },
      extra,
    );

  it('ranks exact, prefix, word, contains; on air before later within a rank', async () => {
    const hits = await guide().search('notiziario', NOW, NOW + 86_400, 10, signal());
    expect(hits.map((h) => [h.rank, h.programme.title])).toEqual([
      [0, 'Notiziario'],
      [1, 'Notiziario della sera'],
      [1, 'Notiziario flash'],
      [2, 'Il notiziario'],
    ]);
    expect(hits[1]!.programme.start).toBe(9_000);
    expect((await guide().search('tizia', NOW, NOW + 86_400, 10, signal())).every((h) => h.rank === 3)).toBe(true);
    // Every word, in any order.
    expect((await guide().search('sera notiz', NOW, NOW + 86_400, 10, signal())).map((h) => h.rank)).toEqual([2]);
  });

  it('clips to [from, to) and applies both the tvg-shift and the user shift, as window() does', async () => {
    expect((await guide().search('notiziario', 12_000, 13_000, 10, signal())).map((h) => h.programme.title)).toEqual([
      'Il notiziario',
    ]);
    // Block 2 with tvg-shift 1 h: 'Quiz sera' airs 9 600–10 600.
    const quiz = await guide().search('quiz', NOW, NOW + 100, 10, signal());
    expect(quiz.map((h) => [h.channelIds, h.programme.start])).toEqual([[['d'], 9_600]]);
    const g = guide(1800);
    const shifted = await g.search('quiz', NOW, NOW + 3600, 10, signal());
    expect(shifted[0]!.programme).toEqual(g.window('d', NOW, NOW + 3600)[0]);
    expect(shifted[0]!.programme.start).toBe(11_400);
  });

  it('one block read by two channels is one hit with both; limit holds', async () => {
    const hits = await guide().search('flash', NOW, NOW + 3600, 10, signal());
    expect(hits).toEqual([
      { channelIds: ['b', 'c'], programme: { start: 9_500, end: 11_000, title: 'Notiziario flash' }, rank: 2 },
    ]);
    expect(await guide().search('notiziario', NOW, NOW + 86_400, 2, signal())).toHaveLength(2);
  });

  it('folds the query the same way: accents, hyphens, other scripts', async () => {
    expect((await guide().search('telé-giornale', NOW, NOW + 86_400, 10, signal()))[0]?.programme.title).toBe(
      'Telegiornale',
    );
    const ru = new CompactGuide({ v: 1, ids: ['r'], blocks: [0], shifts: [0], b: [block([[0, 100, 'Новости дня']])] });
    expect((await ru.search('новости', 0, 100, 10, signal()))[0]?.rank).toBe(1);
  });

  it('a query under 2 folded characters finds nothing', async () => {
    expect(await guide().search('n', NOW, NOW + 86_400, 10, signal())).toEqual([]);
    expect(await guide().search(' - n !', NOW, NOW + 86_400, 10, signal())).toEqual([]);
    expect(await guide().search('tg', NOW, NOW + 86_400, 10, signal())).toEqual([]);
  });

  /** `blocks` channels with `per` programmes each from t = 0, 60 s apart: 'Chan <k>' first, then 'Match' every 7th. */
  const big = (blocks: number, per: number): CompactGuide => {
    const b: Block[] = [];
    for (let k = 0; k < blocks; k++) {
      const starts: number[] = [],
        ends: number[] = [],
        titles: string[] = [],
        desc: string[] = [];
      for (let i = 0; i < per; i++) {
        starts.push(i * 60);
        ends.push(i * 60 + 60);
        titles.push(i ? (i % 7 ? `Show ${(k * per + i) % 5000}` : 'Match') : `Chan ${k}`);
        desc.push('');
      }
      b.push([starts, ends, titles, desc]);
    }
    const ids = b.map((_x, i) => `ch${i}`);
    return new CompactGuide({ v: 1, ids, blocks: ids.map((_x, i) => i), shifts: ids.map(() => 0), b });
  };

  it(`scans at most ${SEARCH_CAP} programmes and returns what it found`, async () => {
    const g = big(400, 1000);
    expect((await g.search('chan 299', 0, 1e9, 10, signal())).map((h) => h.channelIds)).toEqual([['ch299']]);
    expect(await g.search('chan 350', 0, 1e9, 10, signal())).toEqual([]);
    expect(await g.search('match', 0, 1e9, 10, signal())).toHaveLength(10);
  });

  it('an abort during the build or the scan rejects with AbortError; the next search builds again', async () => {
    const g = big(200, 1000);
    const c = new AbortController();
    const p = g.search('match', 0, 1e9, 10, c.signal);
    c.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect((await g.search('match', 0, 1e9, 10, signal())).length).toBe(10);
    // The index is built now: abort the scan.
    const d = new AbortController();
    const q = g.search('show', 0, 1e9, 10, d.signal);
    d.abort();
    await expect(q).rejects.toMatchObject({ name: 'AbortError' });
    expect((await g.search('show 1', 0, 1e9, 10, signal()))[0]?.rank).toBe(0);
  });

  it('a search aborted by one caller does not fail another one sharing the build', async () => {
    const g = big(100, 1000);
    const c = new AbortController();
    const first = g.search('match', 0, 1e9, 10, c.signal);
    const second = g.search('match', 0, 1e9, 10, signal());
    c.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(await second).toHaveLength(10);
  });

  it('a 200 000-programme guide checks the pacer every 1024 programmes', async () => {
    const g = big(200, 1000);
    // A clock 13 ms on at every reading: each check of the pacer is past its 12 ms slice and yields once.
    let clock = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 13));
    let yields = 0;
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      yields++;
      return real(fn, ms);
    }) as typeof setTimeout);
    await g.search('match', 0, 1e9, 10, signal());
    // Building the title index, then scanning: 200 000 programmes each.
    expect(yields).toBeGreaterThanOrEqual(2 * Math.floor(200_000 / 1024));
  });
});
