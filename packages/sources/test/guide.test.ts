// Guide.search on the compact guide, foldText and channelLabel: pure, no network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { channelLabel, nameAndQuality } from '../src/core/match';
import { foldText } from '../src/core/util';
import { pageEnds } from '../src/core/store';
import { guideRows, PagedGuide, SEARCH_CAP } from '../src/xmltv/guide';
import type { GuideRow } from '../src/xmltv/guide';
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
    expect(channelLabel('|IT| Aurora Uno')).toEqual({ tag: 'IT', name: 'Aurora Uno' });
    expect(channelLabel('US: Orsa Due')).toEqual({ tag: 'US', name: 'Orsa Due' });
    expect(channelLabel('EX YU: Quarzo Due')).toEqual({ tag: 'EX YU', name: 'Quarzo Due' });
    expect(channelLabel('EXYU: Quarzo Due')).toEqual({ tag: 'EX YU', name: 'Quarzo Due' });
    expect(channelLabel('ITA| X')).toEqual({ tag: 'ITA', name: 'X' });
    for (const n of ['AUR: Sport', 'Aurora 1: News', '4K| X', 'Aurora Uno', 'IT|'])
      expect(channelLabel(n)).toEqual({ name: n });
  });

  it('computes a channel once', () => {
    const c = { id: '1', name: 'IT| Aurora' };
    expect(channelLabel(c)).toBe(channelLabel(c));
    expect(channelLabel(c)).toEqual({ tag: 'IT', name: 'Aurora' });
  });
});

describe('nameAndQuality', () => {
  it('takes the trailing quality marks apart, keeping the best known one', () => {
    expect(nameAndQuality('Aurora 1 FHD')).toEqual({ name: 'Aurora 1', quality: '1080p' });
    expect(nameAndQuality('Orsa Uno | UHD')).toEqual({ name: 'Orsa Uno', quality: '4K' });
    expect(nameAndQuality('Quarzo 5 HD HEVC')).toEqual({ name: 'Quarzo 5', quality: 'HD' });
    expect(nameAndQuality('Aurora (4K)')).toEqual({ name: 'Aurora', quality: '4K' });
    for (const n of ['HD', 'Aurora', 'Aurora HDTV']) expect(nameAndQuality(n)).toEqual({ name: n });
  });
});

describe('Guide.search', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const NOW = 10_000;
  const guide = (extra = 0): PagedGuide =>
    PagedGuide.of(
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
    expect(shifted[0]!.programme).toEqual(g.window('d', NOW, NOW + 3600)![0]);
    expect(shifted[0]!.programme.start).toBe(11_400);
  });

  it('one block read by two channels is one hit with both; limit holds', async () => {
    const hits = await guide().search('flash', NOW, NOW + 3600, 10, signal());
    expect(hits).toEqual([
      { channelIds: ['b', 'c'], programme: { start: 9_500, end: 11_000, title: 'Notiziario flash' }, rank: 2 },
    ]);
    expect(await guide().search('notiziario', NOW, NOW + 86_400, 2, signal())).toHaveLength(2);
  });

  it('keep drops a programme before the limit counts it', async () => {
    const late = (p: { start: number }): boolean => p.start >= 12_000;
    const hits = await guide().search('notiziario', NOW, NOW + 86_400, 1, signal(), late);
    expect(hits.map((h) => h.programme.title)).toEqual(['Il notiziario']);
  });

  it('folds the query the same way: accents, hyphens, other scripts', async () => {
    expect((await guide().search('telé-giornale', NOW, NOW + 86_400, 10, signal()))[0]?.programme.title).toBe(
      'Telegiornale',
    );
    const ru = PagedGuide.of({ v: 1, ids: ['r'], blocks: [0], shifts: [0], b: [block([[0, 100, 'Новости дня']])] });
    expect((await ru.search('новости', 0, 100, 10, signal()))[0]?.rank).toBe(1);
  });

  it('a query under 2 folded characters finds nothing', async () => {
    expect(await guide().search('n', NOW, NOW + 86_400, 10, signal())).toEqual([]);
    expect(await guide().search(' - n !', NOW, NOW + 86_400, 10, signal())).toEqual([]);
    expect(await guide().search('tg', NOW, NOW + 86_400, 10, signal())).toEqual([]);
  });

  /** `blocks` channels with `per` programmes each from t = 0, 60 s apart: 'Chan <k>' first, then 'Match' every 7th. */
  const big = (blocks: number, per: number): PagedGuide => {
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
    return PagedGuide.of({ v: 1, ids, blocks: ids.map((_x, i) => i), shifts: ids.map(() => 0), b });
  };

  it(`scans at most ${SEARCH_CAP} programmes and returns what it found`, async () => {
    const g = big(400, 1000);
    expect((await g.search('chan 299', 0, 1e9, 10, signal())).map((h) => h.channelIds)).toEqual([['ch299']]);
    expect(await g.search('chan 350', 0, 1e9, 10, signal())).toEqual([]);
    expect(await g.search('match', 0, 1e9, 10, signal())).toHaveLength(10);
  });

  it('an abort during the read or the scan rejects with AbortError; the next search uses the same read', async () => {
    const g = big(200, 1000);
    const c = new AbortController();
    const p = g.search('match', 0, 1e9, 10, c.signal);
    c.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect((await g.search('match', 0, 1e9, 10, signal())).length).toBe(10);
    // The guide is read now: abort the scan.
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
    // Reading the guide, then scanning: 200 000 programmes each.
    expect(yields).toBeGreaterThanOrEqual(2 * Math.floor(200_000 / 1024));
  });
});

describe('paged guide', () => {
  /** 100 channels of 500 programmes each (about 50 pages), stored as the sync stores them. */
  const stored = (legacy = false) => {
    const b: Block[] = [];
    for (let k = 0; k < 100; k++) {
      const st = Array.from({ length: 500 }, (_x, i) => i * 60);
      b.push([st, st.map((t) => t + 60), st.map((_t, i) => `K${k} P${i}`)]);
    }
    const ids = b.map((_x, i) => `ch${i}`);
    const { rows, weight } = guideRows({ v: 2, ids, blocks: ids.map((_x, i) => i), shifts: ids.map(() => 0), b });
    if (legacy) {
      const h = rows[0] as Exclude<GuideRow, Block>;
      delete h.pr;
      delete h.f;
    }
    const pages: GuideRow[][] = [];
    let at = 0;
    for (const end of pageEnds(rows, weight)) {
      pages.push(rows.slice(at, end));
      at = end;
    }
    const reads: number[] = [];
    return { pages, reads, read: async (i: number) => (reads.push(i), pages[i]) };
  };

  it('reads only the pages of the channels asked for, and keeps 2 and the channels asked', async () => {
    const s = stored();
    expect(s.pages.length).toBeGreaterThan(33);
    const g = (await PagedGuide.open(s.read))!;
    expect(s.reads).toEqual([0]);
    expect(g.nowNext('ch30', 90)).toBeUndefined();
    expect(g.window('ch30', 0, 120)).toBeUndefined();
    // A channel the guide has not: answered at once.
    expect(g.nowNext('nope', 90)).toEqual([undefined, undefined]);
    s.reads.length = 0;
    await g.load(['ch30']);
    expect(s.reads).toHaveLength(1);
    expect(g.nowNext('ch30', 90)![0]).toEqual({ start: 60, end: 120, title: 'K30 P1' });
    expect(g.window('ch30', 0, 120)!.map((p) => p.title)).toEqual(['K30 P0', 'K30 P1']);
    // A page holds two channels: reading every page leaves the last 2 pages, and every channel asked.
    for (let k = 0; k < 100; k += 2) await g.load([`ch${k}`]);
    expect(g.nowNext('ch98', 90)).toBeDefined();
    expect(g.nowNext('ch99', 90)).toBeDefined();
    expect(g.nowNext('ch34', 90)).toBeDefined();
    expect(g.nowNext('ch35', 90)).toBeUndefined();
    expect((await g.search('k0 p1', 0, 1e9, 1, signal()))[0]?.programme.title).toBe('K0 P1');
  });

  it('a guide stored before page starts were kept finds them by reading its pages once', async () => {
    const s = stored(true);
    const g = (await PagedGuide.open(s.read))!;
    expect(s.reads.length).toBe(s.pages.length + 1);
    await g.load(['ch99']);
    expect(g.nowNext('ch99', 30)![0]?.title).toBe('K99 P0');
  });
});
