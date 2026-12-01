// matchTitles: the match rule as a table, the rows it reads from a store, and its time on a 30k-row library.
import { describe, expect, it } from 'vitest';
import type { MovieRow, SourceId } from '@monktv/source-core';
import { createCatalogStore, type TitleQuery } from '../src/index';
import { createMemoryBackend } from '../src/memory';
import { comparableTitle, matchRule, MAX_MATCHES, wantedOf } from '../src/match';

type Row = { name: string; tmdb?: number; year?: number };
const rule = (q: TitleQuery, r: Row) => {
  const c = comparableTitle(r.name);
  return matchRule(wantedOf(q), { tmdb: r.tmdb ?? 0, title: c.title, year: c.year ?? r.year ?? 0 });
};

describe('match rule', () => {
  const rocky2: TitleQuery = { tmdb: 1367, titles: ['Rocky II', 'Rocky 2', 'Рокки 2'], year: 1979 };
  const suspiria: TitleQuery = { tmdb: 11906, titles: ['Suspiria'], year: 1977 };
  const matrix: TitleQuery = { tmdb: 603, titles: ['Matrix', 'The Matrix'], year: 1999 };
  it.each<[string, TitleQuery, Row, 'sure' | 'possible' | undefined]>([
    // (a) years more than 1 apart
    ['remake, no id', suspiria, { name: 'Suspiria (2018)' }, undefined],
    ['remake with its own id', suspiria, { name: 'Suspiria (2018)', tmdb: 361292 }, undefined],
    ['same id, another year', suspiria, { name: 'Suspiria (2018)', tmdb: 11906 }, 'possible'],
    ['same id and title, another year in the column', suspiria, { name: 'Suspiria', tmdb: 11906, year: 2018 }, 'possible'],
    ['the year in the name wins over the column', suspiria, { name: 'Suspiria (1977)', year: 2018 }, 'sure'],
    // (b), (c) same id
    ['same id, equal title', rocky2, { name: 'IT| Rocky II (1979) 4K', tmdb: 1367 }, 'sure'],
    ['"IT:" may be part of a title ("IT: Chapter Two"): not equal', rocky2, { name: 'IT: Rocky II (1979)' }, undefined],
    ['same id, equal title, year off by 1', rocky2, { name: 'Rocky II (1980)', tmdb: 1367 }, 'sure'],
    ['same id, equal title, no year', rocky2, { name: 'Rocky II', tmdb: 1367 }, 'sure'],
    ['same id, other title (wrong id)', rocky2, { name: 'Totally Other Film (1979)', tmdb: 1367 }, 'possible'],
    ['same id, translated title', matrix, { name: 'The Matrix (1999) SUB ITA', tmdb: 603 }, 'sure'],
    // (d), (e) an id is missing
    ['no id, equal title, same year', rocky2, { name: 'Rocky II (1979) FHD' }, 'sure'],
    ['no id, translated title', rocky2, { name: 'Rocky 2 (1979)' }, 'sure'],
    ['no id, year off by 1', rocky2, { name: 'Rocky II (1980)' }, 'possible'],
    ['no id, no year in the row', rocky2, { name: 'Rocky II' }, 'possible'],
    ['no id, no year in the query', { titles: ['Rocky II'] }, { name: 'Rocky II (1979)' }, 'possible'],
    ['a sequel is not a match', rocky2, { name: 'Rocky III (1979)' }, undefined],
    ['a sequel by number is not a match', rocky2, { name: 'Rocky 3 (1979)' }, undefined],
    ['a longer title is not a match', matrix, { name: 'Matrix Reloaded (1999)' }, undefined],
    ['a query without an id: a row with an id counts as unknown', { titles: ['Matrix'], year: 1999 }, { name: 'Matrix (1999)', tmdb: 603 }, 'sure'],
    ['a query without an id, year off by 1', { titles: ['Matrix'], year: 1999 }, { name: 'Matrix (2000)', tmdb: 603 }, 'possible'],
    // (f) another id
    ['another id, equal title and year', matrix, { name: 'Matrix (1999)', tmdb: 999 }, 'possible'],
    ['another id, year off by 1', matrix, { name: 'Matrix (2000)', tmdb: 999 }, undefined],
    ['another id, no year', matrix, { name: 'Matrix', tmdb: 999 }, undefined],
    // titles the cleaner cannot represent never count as equal
    ['other scripts: both clean to "2"', rocky2, { name: 'Матрица 2 (1979)' }, undefined],
    ['other scripts against a plain number', { titles: ['Фильм 1917'], year: 2019 }, { name: '1917 (2019)' }, undefined],
    ['other scripts that clean to nothing', { titles: ['Матрица'], year: 1999 }, { name: 'Рокки (1999)' }, undefined],
    ['superscript digits', { titles: ['Alien³'] }, { name: 'Alien' }, undefined],
    ['accents still fold', { titles: ['Amélie', 'Tiếng Gọi'], year: 2001 }, { name: 'Tieng Goi (2001)' }, 'sure'],
  ])('%s', (_n, q, r, want) => { expect(rule(q, r)).toBe(want); });
});

async function storeOf(sources: Record<SourceId, MovieRow[]>) {
  const store = createCatalogStore(createMemoryBackend(), { deviceClass: 'desktop', now: () => 0 });
  await store.open();
  for (const id of Object.keys(sources)) {
    const w = store.writer(id, ['movie']);
    w.movie!.categories([{ rid: 'a', name: 'Film', order: 0 }, { rid: 'b', name: 'Altri', order: 1 }, { rid: 'x', name: 'XXX', order: 2, adult: true }]);
    await w.movie!.rows(sources[id]!);
    await w.commit();
  }
  return store;
}
const row = (rid: number, name: string, o: Partial<MovieRow> = {}): MovieRow => ({ rid, name, cats: [0], ext: 4, ...o });

describe('matchTitles', () => {
  const Q: TitleQuery = { tmdb: 5, titles: ['Spider-Man: No Way Home'], year: 2021 };

  it('every source; sure first, then provider order; one list per query; titles only when deep', async () => {
    const store = await storeOf({
      src_a: [row(1, 'Another Film (2021)', { tmdb: 5 }), row(2, 'Spider-Man No Way Home (2021)'), row(3, 'Spider Man: No Way Home (2022)'), row(4, 'Spider-Man: No Way Home 4K', { tmdb: 5 })],
      src_b: [row(1, "IT| Spider-Man - No Way Home (2021)", { tmdb: 5 }), row(2, 'Spider-Man No Way Home (2021)', { tmdb: 6 })],
    });
    const ids = store.matchTitles([Q, { titles: ['Nothing'] }, { tmdb: 5, titles: [] }]);
    expect(ids).toEqual([
      [{ source: 'src_a', idx: 3, sure: true }, { source: 'src_b', idx: 0, sure: true }, { source: 'src_a', idx: 0, sure: false }],
      [],
      [{ source: 'src_a', idx: 0, sure: false }, { source: 'src_a', idx: 3, sure: false }, { source: 'src_b', idx: 0, sure: false }],
    ]);
    expect(store.matchTitles([Q], { deep: true })).toEqual([[
      { source: 'src_a', idx: 1, sure: true }, { source: 'src_a', idx: 3, sure: true }, { source: 'src_b', idx: 0, sure: true },
      { source: 'src_a', idx: 0, sure: false }, { source: 'src_a', idx: 2, sure: false }, { source: 'src_b', idx: 1, sure: false },
    ]]);
  });

  it('finds equal titles whatever the punctuation, apostrophes and tags; no title under 2 characters', async () => {
    const store = await storeOf({ src_a: [row(1, "|IT|HD| Ocean's Eleven (2001) [SUB ITA]"), row(2, 'L’Alieno (2001)'), row(3, 'M (1931)'), row(4, 'Oceans Eleven Twelve (2001)'), row(5, 'EN:It (2001)'), row(6, 'Mission+Impossible (2001)')] });
    const found = (t: string, year: number) => store.matchTitles([{ titles: [t], year }], { deep: true })[0]!.map((x) => [x.idx, x.sure]);
    expect(found('Oceans Eleven', 2001)).toEqual([[0, true]]);
    expect(found('Ocean’s Eleven', 2001)).toEqual([[0, true]]);
    expect(found("L'alieno", 2001)).toEqual([[1, true]]);
    expect(found('M', 1931)).toEqual([]);
    expect(found('It', 2001)).toEqual([[4, true]]);
    expect(found('Mission: Impossible', 2001)).toEqual([[5, true]]);
  });

  it('leaves out adult rows and locked categories, like search', async () => {
    const store = await storeOf({ src_a: [row(1, 'Matrix (1999)', { tmdb: 603 }), row(2, 'Matrix (1999)', { tmdb: 603, cats: [1] }),
      row(3, 'Matrix (1999)', { tmdb: 603, cats: [2] }), row(4, 'Matrix (1999)', { flags: 2 })] });
    const q: TitleQuery = { tmdb: 603, titles: ['Matrix'], year: 1999 };
    expect(store.matchTitles([q], { deep: true })[0]!.map((x) => x.idx)).toEqual([0, 1]);
    await store.user.setGroups('src_a', { hidden: [], renamed: {}, locked: ['b'] });
    expect(store.matchTitles([q], { deep: true })[0]!.map((x) => x.idx)).toEqual([0]);
    expect((await store.search('matrix', { kinds: ['movie'], limit: 10 })).hits.map((h) => h.idx)).toEqual([0]);
  });

  it('caps the results', async () => {
    const store = await storeOf({ src_a: Array.from({ length: 80 }, (_, i) => row(i, 'Matrix (1999)', i === 79 ? { tmdb: 603 } : { tmdb: 603, year: 1990 })) });
    expect(store.matchTitles([{ tmdb: 603, titles: ['Matrix'], year: 1999 }])[0]!.length).toBe(MAX_MATCHES);
  });

  it('30,000 rows: time of a page of cards, of one title page, and of a worst case (sanity limits only)', async () => {
    const A = ['Alba', 'Notte', 'Mare', 'Vento', 'Fiume', 'Luna', 'Ombra', 'Fuoco', 'Neve', 'Pietra'];
    const name = (i: number): string => `${i % 3 ? '' : 'IT: '}${A[i % 10]} ${A[Math.floor(i / 10) % 10]} della Città ${i} (${1950 + (i % 75)})${i % 2 ? ' FHD' : ''}`;
    const store = await storeOf({ src_a: Array.from({ length: 30_000 }, (_, i) => row(i, name(i), i % 6 ? { tmdb: 1000 + i } : {})) });
    await store.derive('src_a');
    const time = (f: () => unknown): number => { const t = performance.now(); f(); return Math.round((performance.now() - t) * 10) / 10; };
    const cards = Array.from({ length: 100 }, (_, i) => ({ tmdb: 1001 + i * 7, titles: [`Alba ${i}`], year: 2000 }));
    const many = Array.from({ length: 80 }, (_, i) => `Titolo numero${i} inesistente${i}`);
    const ms = {
      cards100: time(() => store.matchTitles(cards)),
      deepOne: time(() => store.matchTitles([{ tmdb: 1007, titles: ['Alba Notte della Città 12', ...many], year: 1962 }], { deep: true })),
      deepCommonWord: time(() => store.matchTitles([{ titles: ['Città'], year: 1962 }], { deep: true })),
    };
    console.log(`matchTitles on 30,000 rows (ms): ${JSON.stringify(ms)}`);
    expect(store.matchTitles([{ titles: ['Alba Notte della Città 10'], year: 1960 }], { deep: true })[0]).toEqual([{ source: 'src_a', idx: 10, sure: true }]);
    for (const v of Object.values(ms)) expect(v).toBeLessThan(2000);
  });
});
