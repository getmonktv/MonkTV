import { describe, expect, it } from 'vitest';
import { cleanTitle, pickMatch, scoreMatch } from '../src/index';
import type { MetaMatch, MetaQuery } from '../src/index';

/** Query as the app builds it from a provider row: cleaned name, year from the name or the row. */
const q = (raw: string, year?: number, kind: 'movie' | 'series' = 'movie'): MetaQuery => {
  const t = cleanTitle(raw);
  const out: MetaQuery = { kind, ids: {}, title: t, lang: 'it' };
  const y = year ?? t.year;
  if (y !== undefined) out.year = y;
  return out;
};

// [provider name, provider year, candidate title (TMDB/Cinemeta), candidate year, expectation]
// expectation: 'accept' (≥ 65), 'reject' (< 65), or an exact score.
type Row = [string, number | undefined, string, number | undefined, 'accept' | 'reject' | number];
const TABLE: Row[] = [
  // exact titles, year same / ±1 / off
  ['Inception (2010)', undefined, 'Inception', 2010, 120],
  ['Inception (2010)', undefined, 'Inception', 2011, 108],
  ['Inception (2010)', undefined, 'Inception', 2009, 108],
  ['Inception (2010)', undefined, 'Inception', 2014, 75],
  ['Inception', undefined, 'Inception', 2010, 100],
  ['Inception (2010)', undefined, 'Inception', undefined, 100],
  // quality / version tags after the year (R-data §4)
  ['Dune (2021) FHD', undefined, 'Dune', 2021, 120],
  ['Dune (2021) 4K', undefined, 'Dune', 2021, 120],
  ['Dune (2021) SUB ITA', undefined, 'Dune', 2021, 120],
  ['Dune (2021) SUB-ITA', undefined, 'Dune', 2021, 120],
  ['Avatar (2009) 3D', undefined, 'Avatar', 2009, 120],
  ['Oppenheimer (2023) HEVC', undefined, 'Oppenheimer', 2023, 120],
  ['Barbie [K] (2023)', undefined, 'Barbie', 2023, 120],
  ['Matrix (1999) 1080p', undefined, 'Matrix', 1999, 120],
  ['Wake Up Dead Man - Knives Out (2025) FHD', undefined, 'Wake Up Dead Man: A Knives Out Mystery', 2025, 'accept'],
  // the IT:/SAS:/DOA: traps: real titles, not language prefixes
  ['IT: Chapter Two (2019)', undefined, 'It Chapter Two', 2019, 120],
  ['IT (2017)', undefined, 'It', 2017, 120],
  ['SAS: Red Notice (2021)', undefined, 'SAS: Red Notice', 2021, 120],
  ['DOA: Dead or Alive (2006)', undefined, 'DOA: Dead or Alive', 2006, 120],
  ['IT: Chapter Two (2019)', undefined, 'Chapter Two', 2019, 100], // loses to 'It Chapter Two' (120) by 20, see scenarios
  // genuine language prefixes are stripped
  ['DE: Der Untergang (2004)', undefined, 'Der Untergang', 2004, 120],
  ['EN| The Batman (2022)', undefined, 'The Batman', 2022, 120],
  ['|IT|HD| La vita è bella (1997)', undefined, 'La vita è bella', 1997, 120],
  ['ITA: La grande bellezza (2013)', undefined, 'La grande bellezza', 2013, 120],
  // folding, punctuation, apostrophes
  ['Amélie (2001)', undefined, 'Amelie', 2001, 120],
  ["Ocean's Eleven (2001)", undefined, "Ocean's Eleven", 2001, 120],
  ['Léon (1994)', undefined, 'Leon: The Professional', 1994, 'accept'],
  ['Spider-Man: No Way Home (2021)', undefined, 'Spider-Man: No Way Home', 2021, 120],
  ['Mission: Impossible (1996)', undefined, 'Mission Impossible', 1996, 120],
  ['Smørrebrød (2020)', undefined, 'Smorrebrod', 2020, 120],
  // casing and spacing noise (ALL CAPS 38%, double spaces 3.5%, trailing " - ")
  ['THE GODFATHER (1972)', undefined, 'The Godfather', 1972, 120],
  ['The  Godfather   (1972) - ', undefined, 'The Godfather', 1972, 120],
  // near titles: sequels and different films must not win on title alone
  ['The Godfather (1972)', undefined, 'The Godfather Part II', 1974, 67.4],
  ['Alien (1979)', undefined, 'Aliens', 1986, 71.7],
  ['Frozen (2013)', undefined, 'Frozen II', 2019, 68.3],
  ['Heat (1995)', undefined, 'Cold', 1995, 'reject'],
  ['Il Padrino (1972)', undefined, 'The Godfather', 1972, 68.6], // a translated title is TMDB's job (localized search)
  // remakes: the year decides
  ['The Lion King (2019)', undefined, 'The Lion King', 1994, 75],
  ['The Lion King (2019)', undefined, 'The Lion King', 2019, 120],
  // series ranges and episode tokens
  ['Breaking Bad (2008-2013)', undefined, 'Breaking Bad', 2008, 120],
  ['Dark S01E01 (2017)', undefined, 'Dark', 2017, 120],
  ['Stranger Things (2016) SUB ITA', undefined, 'Stranger Things', 2016, 120],
  // year passed by the row, not in the name
  ['Interstellar', 2014, 'Interstellar', 2014, 120],
  ['Interstellar', 2014, 'Interstellar', 2013, 108],
  // year only in the candidate title
  ['Gladiator (2000)', undefined, 'Gladiator (2000)', undefined, 120],
  ['Gladiator (2000)', undefined, 'Gladiator II (2024)', undefined, 70],
];

describe('scoreMatch table', () => {
  it('has at least 40 cases', () => { expect(TABLE.length).toBeGreaterThanOrEqual(40); });
  for (const [name, year, cand, cy, want] of TABLE) {
    it(`${name} vs ${cand} (${cy ?? '-'})`, () => {
      const s = scoreMatch(cy !== undefined ? { title: cand, year: cy } : { title: cand }, q(name, year));
      if (want === 'accept') expect(s).toBeGreaterThanOrEqual(65);
      else if (want === 'reject') expect(s).toBeLessThan(65);
      else expect(s).toBe(want);
    });
  }
  it('empty titles score 0 and scores never go below 0', () => {
    expect(scoreMatch({ title: '' }, q('Dune (2021)'))).toBe(0);
    expect(scoreMatch({ title: 'Zzz', year: 1950 }, q('Dune (2021)'))).toBeGreaterThanOrEqual(0);
  });
});

describe('scoreMatch + pickMatch scenarios (search result lists)', () => {
  const run = (name: string, cands: [string, number][]): string | null => {
    const qq = q(name);
    const r = pickMatch(cands.map(([t, y], i) => ({ id: `tmdb:movie:${i + 1}` as const, score: scoreMatch({ title: t, year: y }, qq), via: 'title-year' as const })));
    if (!r) return null;
    const c = cands[Number(r.id.split(':')[2]) - 1] as [string, number];
    return `${c[0]} ${c[1]}`;
  };
  it('the real film beats its sequel and same-titled remakes', () => {
    expect(run('The Godfather (1972)', [['The Godfather Part II', 1974], ['The Godfather', 1972], ['The Godfather Part III', 1990]])).toBe('The Godfather 1972');
    expect(run('Alien (1979)', [['Aliens', 1986], ['Alien', 1979], ['Alien 3', 1992]])).toBe('Alien 1979');
    expect(run('The Lion King (2019)', [['The Lion King', 1994], ['The Lion King', 2019]])).toBe('The Lion King 2019');
    expect(run('Frozen (2013) FHD', [['Frozen II', 2019], ['Frozen', 2013], ['Frozen', 2010]])).toBe('Frozen 2013');
  });
  it('the IT: trap: "IT: Chapter Two" finds "It Chapter Two", not "Chapter Two"', () => {
    expect(run('IT: Chapter Two (2019)', [['Chapter Two', 2019], ['It Chapter Two', 2019]])).toBe('It Chapter Two 2019');
  });
  it('year ±1 still wins alone, two same-score candidates are ambiguous', () => {
    expect(run('Inception (2010)', [['Inception', 2011]])).toBe('Inception 2011');
    expect(run('The Lion King', [['The Lion King', 1994], ['The Lion King', 2019]])).toBeNull();
  });
  it('only sequels found: none accepted when they are close to each other', () => {
    expect(run('Gladiator (2000)', [['Gladiator II', 2024], ['Gladiator III', 2026]])).toBeNull();
  });
});

describe('pickMatch', () => {
  const m = (id: string, score: number, via: MetaMatch['via'] = 'title-year'): MetaMatch => ({ id: id as MetaMatch['id'], score, via });
  it('accepts ≥ 65 and ≥ 8 ahead of the runner-up', () => {
    expect(pickMatch([m('tmdb:movie:1', 120), m('tmdb:movie:2', 75)])?.id).toBe('tmdb:movie:1');
    expect(pickMatch([m('tmdb:movie:1', 70), m('tmdb:movie:2', 63)])).toBeNull();
    expect(pickMatch([m('tmdb:movie:1', 71), m('tmdb:movie:2', 63)])?.id).toBe('tmdb:movie:1');
    expect(pickMatch([m('tmdb:movie:1', 64)])).toBeNull();
    expect(pickMatch([m('tmdb:movie:1', 65)])?.id).toBe('tmdb:movie:1');
    expect(pickMatch([])).toBeNull();
  });
  it('ignores duplicate ids when measuring the lead and lets id matches win', () => {
    expect(pickMatch([m('tmdb:movie:1', 100), m('tmdb:movie:1', 98)])?.id).toBe('tmdb:movie:1');
    expect(pickMatch([m('tmdb:movie:2', 120), m('tmdb:movie:3', 120), m('imdb:tt1', 100, 'external-id')])?.id).toBe('imdb:tt1');
    expect(pickMatch([m('tmdb:movie:2', 120), m('tmdb:movie:3', 115)])).toBeNull();
  });
  it('duplicate ids in both orders and ties: the original object of the best score, the first one on a tie', () => {
    const a100 = m('tmdb:movie:1', 100), a98 = m('tmdb:movie:1', 98), a100b = m('tmdb:movie:1', 100), b92 = m('tmdb:movie:2', 92), b93 = m('tmdb:movie:2', 93);
    expect(pickMatch([a100, a98])).toBe(a100);
    expect(pickMatch([a98, a100])).toBe(a100);
    expect(pickMatch([a100, a100b])).toBe(a100);
    expect(pickMatch([a98, a100b, a100])).toBe(a100b);
    for (const list of [[b92, a98, a100], [a98, b92, a100], [a100, a98, b92], [b92, a100, b92]]) expect(pickMatch(list)).toBe(a100);
    for (const list of [[b93, a98, a100], [a98, b93, a100], [a100, b92, b93], [a100, m('tmdb:movie:2', 100)], [a98, m('tmdb:movie:2', 100), a100]]) expect(pickMatch(list)).toBeNull();
    const id = m('imdb:tt1', 0, 'provider-id'), other = m('imdb:tt2', 100, 'external-id');
    expect(pickMatch([a100, id, other])).toBe(id);
  });
});
