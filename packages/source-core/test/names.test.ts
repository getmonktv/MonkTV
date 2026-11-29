import { describe, expect, it } from 'vitest';
import { cleanTitle, foldAscii, isSeparatorName, jaroWinkler, normalizeChannelName, titlesAgree, tokenDice, variantKey } from '../src/index';

// [raw, title, year?, tags?, lang?]. Patterns from R-data §4 (synthetic names, no provider data).
type Row = [string, string, number?, string[]?, string?];
const TITLES: Row[] = [
  // years and versions
  ['Wake Up Dead Man - Knives Out (2025)', 'wake up dead man knives out', 2025, []],
  ['Wake Up Dead Man - Knives Out (2025) FHD', 'wake up dead man knives out', 2025, ['FHD']],
  ['Wake Up Dead Man - Knives Out (2025) 4K', 'wake up dead man knives out', 2025, ['4K']],
  ['Il Gladiatore (2000) SUB ITA', 'il gladiatore', 2000, ['SUB ITA']],
  ['Il Gladiatore (2000) SUB-ITA', 'il gladiatore', 2000, ['SUB ITA']],
  ['Il Gladiatore (2000) SubIta', 'il gladiatore', 2000, ['SUB ITA']],
  ['Avatar 3D (2009)', 'avatar', 2009, ['3D']],
  ['Dune: Part Two (2024) 2160p HDR', 'dune part two', 2024, ['4K', 'HDR']],
  ['The Office (2005-2013)', 'the office', 2005, []],
  ['Serie Nuova (2024-)', 'serie nuova', 2024, []],
  ['Blade Runner 2049 (2017)', 'blade runner 2049', 2017, []],
  ['1917 (2019)', '1917', 2019, []],
  ['Film senza anno FHD', 'film senza anno', undefined, ['FHD']],
  ['Titolo (1999) Full HD', 'titolo', 1999, ['FHD']],
  ['Titolo (1999) HEVC', 'titolo', 1999, ['HEVC']],
  ['Titolo (1999) H265', 'titolo', 1999, ['HEVC']],
  ['Titolo (1999) x265', 'titolo', 1999, ['HEVC']],
  ['Titolo (1999) UHD', 'titolo', 1999, ['4K']],
  ['Titolo (1999) 1080p', 'titolo', 1999, ['FHD']],
  ['Titolo (1999) 720p', 'titolo', 1999, ['720P']],
  ['Titolo [2018]', 'titolo', 2018, []],
  ['Titolo (Extended Cut) (2001)', 'titolo', 2001, ['EXTENDED CUT']],
  // karaoke and bracket tags
  ['[K] La Sirenetta (1989)', 'la sirenetta', 1989, ['K']],
  ['La Sirenetta [K] (1989)', 'la sirenetta', 1989, ['K']],
  ['4K Movie Title (2023) [MULTI-SUB]', 'movie title', 2023, ['MULTI SUB', '4K']],
  // language prefixes: explicit list; IT:/SAS:/DOA: are titles
  ['IT: Chapter Two (2019)', 'it chapter two', 2019, []],
  ['SAS: Rise of the Black Swan (2021)', 'sas rise of the black swan', 2021, []],
  ['DOA: Dead or Alive (2006)', 'doa dead or alive', 2006, []],
  ['EN: The Matrix (1999)', 'the matrix', 1999, [], 'EN'],
  ['GER - Das Boot (1981)', 'das boot', 1981, [], 'GER'],
  ['FR: Amélie (2001)', 'amelie', 2001, [], 'FR'],
  ['ES| La Casa de Papel', 'la casa de papel', undefined, [], 'ES'],
  ['MULTI: Something (2010)', 'something', 2010, [], 'MULTI'],
  ['US: Not A Prefix', 'us not a prefix', undefined, []],
  ['NO: Time To Die (2021)', 'no time to die', 2021, []],
  // pipe tags
  ['|IT|HD| Rai Fiction', 'rai fiction', undefined, ['HD'], 'IT'],
  ['|DE| Der Schuh des Manitu (2001)', 'der schuh des manitu', 2001, [], 'DE'],
  ['|EN|4K| Big Film (2020)', 'big film', 2020, ['4K'], 'EN'],
  ['┃IT┃ Gomorra (2014)', 'gomorra', 2014, [], 'IT'],
  ['IT| Canale Cinema', 'canale cinema', undefined, [], 'IT'],
  // Unicode folding
  ['Straße der Sehnsucht (1975)', 'strasse der sehnsucht', 1975, []],
  ['Søren Kierkegaard (2020)', 'soren kierkegaard', 2020, []],
  ['Æon Flux (2005)', 'aeon flux', 2005, []],
  ['Amélie (2001) HEVC', 'amelie', 2001, ['HEVC']],
  ['Doğu (2019)', 'dogu', 2019, []],
  ['Łódź Story', 'lodz story', undefined, []],
  ['Þór (2011)', 'thor', 2011, []],
  ['Città di Notte (1988)', 'citta di notte', 1988, []],
  // punctuation, spacing, episodes
  ['Ocean’s Eleven (2001)', 'oceans eleven', 2001, []],
  ["Schindler's List (1993)", 'schindlers list', 1993, []],
  ['  Double  Space   Title  (2010) - ', 'double space title', 2010, []],
  ['Trailing Dash - ', 'trailing dash', undefined, []],
  ['Breaking Bad S01 E01', 'breaking bad', undefined, []],
  ['Breaking Bad S01E02', 'breaking bad', undefined, []],
  ['ALL CAPS TITLE (2015)', 'all caps title', 2015, []],
  ['🇮🇹 Flag Title', 'flag title', undefined, []],
  // never empty
  ['Raw (2016)', 'raw', 2016, []],
  ['HD', 'hd', undefined, ['HD']],
  ['(2012)', '2012', 2012, []],
];

describe('cleanTitle', () => {
  it.each(TITLES)('%s', (raw, title, year, tags, lang) => {
    const c = cleanTitle(raw);
    expect(c.title).toBe(title);
    expect(c.year).toBe(year);
    if (tags) expect([...c.tags].sort()).toEqual([...tags].sort());
    expect(c.lang).toBe(lang);
  });
  it('mixed [..] and (..) groups: brackets first, then parentheses, then release tags; the first year wins', () => {
    expect(cleanTitle('A (one) [two] B (2001) [1999] (three) [ ] () [web-dl] 4K')).toEqual({ title: 'a b', tags: ['TWO', 'WEB-DL', 'ONE', 'THREE', '4K'], year: 1999 });
    expect(cleanTitle('EN: C (2004-2008) (2010) [x (y] z)')).toEqual({ title: 'c z', tags: ['X (Y'], lang: 'EN', year: 2004 });
    expect(cleanTitle('|IT|HD| D [(1987)] (1990) (uhd)')).toEqual({ title: 'd', tags: ['HD', '(1987)', '4K'], lang: 'IT', year: 1990 });
  });
  it('has at least 60 table cases together with the live table', () => {
    expect(TITLES.length + LIVE.length + SEPARATORS.length).toBeGreaterThanOrEqual(60);
  });
  it('is fast enough for 40k rows', () => {
    const t = performance.now();
    for (let i = 0; i < 40_000; i++) cleanTitle(`|IT| Film titolo numero ${i} (20${i % 25}) FHD àèé`);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

// [name, variantKey, normalizeChannelName]
const LIVE: [string, string, string][] = [
  ['IT: Rai 1 FHD', 'it:rai 1', 'rai 1'],
  ['IT: Rai 1 HEVC', 'it:rai 1', 'rai 1'],
  ['IT: Rai 1 RAW', 'it:rai 1', 'rai 1'],
  ['IT: Rai 1 SD', 'it:rai 1', 'rai 1'],
  ['IT: Rai 1 +1', 'it:rai 1 +1', 'rai 1 +1'],
  ['IT: Rai 1 +1 HD', 'it:rai 1 +1', 'rai 1 +1'],
  ['[DVS] Sky Calcio 1', 'sky calcio 1', 'sky calcio 1'],
  ['[STEL] Sky Calcio 1', 'sky calcio 1', 'sky calcio 1'],
  ['Sky Calcio 1 (RAW)', 'sky calcio 1', 'sky calcio 1'],
  ['US: CNN HD', 'us:cnn', 'cnn'],
  ['Rai 2 4K', 'rai 2', 'rai 2'],
  ['Italia 1 FHD', 'italia 1', 'italia 1'],
  ['Italia 1 Full HD', 'italia 1', 'italia 1'],
  ['IT| Canale 5 HD', 'it:canale 5', 'canale 5'],
  ['US: Fox Sports 1', 'us:fox sports 1', 'fox sports 1'],
  ['AU: Fox Sports 1', 'au:fox sports 1', 'fox sports 1'],
  ['Rai 1 (D)', 'rai 1', 'rai 1'],
  ['EX YU: Kanal 1', 'ex yu:kanal 1', 'kanal 1'],
  ['Rai Movie H265', 'rai movie', 'rai movie'],
  ['Sky Sport HDR PLUS', 'sky sport', 'sky sport'],
];

describe('variantKey / normalizeChannelName', () => {
  it.each(LIVE)('%s', (name, key, norm) => {
    expect(variantKey(name)).toBe(key);
    expect(normalizeChannelName(name)).toBe(norm);
  });
});

const SEPARATORS: [string, boolean][] = [
  ['---Top Italia---', true],
  ['⭐ ----- SKY BAMBINI ----- ⭐', true],
  ['=== IT ===', true],
  ['##### SPORT #####', true],
  ['----------', true],
  ['IT: ---- CINEMA ----', true],
  ['#1 Hits', false],
  ['Rai 4', false],
  ['A-Team TV', false],
  ['Canale 5 - HD', false],
];

describe('isSeparatorName', () => {
  it.each(SEPARATORS)('%s → %s', (name, sep) => {
    expect(isSeparatorName(name)).toBe(sep);
    if (sep) expect(variantKey(name)).toBe('');
  });
});

describe('similarity', () => {
  it('foldAscii', () => {
    expect(foldAscii('ßøæ Élan')).toBe('ssoae Elan');
    expect(foldAscii('plain')).toBe('plain');
  });
  it('jaroWinkler', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('dixon', 'dicksonx')).toBeCloseTo(0.813, 3);
    expect(jaroWinkler('', 'a')).toBe(0);
    expect(jaroWinkler('same', 'same')).toBe(1);
  });
  it('tokenDice', () => {
    expect(tokenDice('a b c', 'a b c')).toBe(1);
    expect(tokenDice('a b c d', 'a b c e')).toBe(0.75);
    expect(tokenDice('', '')).toBe(1);
    expect(tokenDice('a', '')).toBe(0);
  });
  it('titlesAgree: Dice ≥ 0.8 or JW ≥ 0.92', () => {
    expect(titlesAgree('wake up dead man knives out', 'wake up dead man knives out')).toBe(true);
    expect(titlesAgree('the matrix', 'the matrix reloaded')).toBe(true); // JW ≥ 0.92 (shared prefix)
    expect(titlesAgree('il gladiatore', 'la sirenetta')).toBe(false);
    expect(titlesAgree('dune part two', 'dune part one')).toBe(true); // JW prefix bonus: versions of a saga are guarded by tmdb ids
    expect(titlesAgree('avatar', 'alien')).toBe(false);
  });
});
