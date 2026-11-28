import { describe, expect, it } from 'vitest';
import { buildNameIndex } from '../src/index';

// The source's live channel names (provider style: country prefixes, quality tokens, flags, separators, +1).
const SRC = [
  'IT: Rai 1 FHD', 'IT: Rai 1 HEVC', 'IT: Rai 1 RAW', 'IT: Rai 2 HD', 'IT: Rai 3', 'IT| Canale 5 HD', 'IT| Canale 5 +1',
  'Italia 1 FHD', 'Rete 4', 'La7 HD', 'La7d', 'Sky Sport 24', 'Sky Sport Uno', 'Sky Cinema Action', 'Sky Cinema Comedy',
  'DE: Das Erste HD', 'DE: ZDF', 'UK: BBC One', 'UK: BBC Two HD', 'US: CNN', 'FR: TF1', 'FR: France 2', 'FR: France 24',
  '🇮🇹 Real Time', 'Discovery Channel', 'National Geographic', 'MTV', 'MTV Music', 'Cartoon Network', 'Boomerang +1',
  'Boomerang', '---Top Italia---', 'Rai Movie', 'Rai News 24', 'Eurosport 1', 'Eurosport 2', 'DAZN 1', 'TV8',
  'Food Network', 'Paramount Network', 'ES: La 1', '[DVS] IT: Rai Yoyo HEVC', '|IT|HD| Rai Premium', 'Mediaset Extra',
  'Sky Uno +1', 'Sky Uno',
];
const index = buildNameIndex((i) => SRC[i] as string, SRC.length);
const at = (name: string): number => SRC.indexOf(name);

// [xmltv display name, expected source name or null, expected kind]
const TABLE: [string, string | null, 'auto' | 'suggest' | 'not-auto' | null][] = [
  // exact after normalization, quality variants resolve to the first row of the group
  ['Rai 1', 'IT: Rai 1 FHD', 'auto'],
  ['Rai 1 HD', 'IT: Rai 1 FHD', 'auto'],
  ['RAI 1 RAW', 'IT: Rai 1 FHD', 'auto'],
  ['Rai 1 4K', 'IT: Rai 1 FHD', 'auto'],
  ['Rai Uno', 'IT: Rai 1 FHD', 'auto'],
  ['Rai1', 'IT: Rai 1 FHD', 'auto'],
  ['Rai 2', 'IT: Rai 2 HD', 'auto'],
  ['Rai 2 HEVC', 'IT: Rai 2 HD', 'auto'],
  ['Rai 3 HD', 'IT: Rai 3', 'auto'],
  ['Rai Tre', 'IT: Rai 3', 'auto'],
  ['Canale 5', 'IT| Canale 5 HD', 'auto'],
  ['Canale 5 FHD', 'IT| Canale 5 HD', 'auto'],
  ['Canale 5 +1', 'IT| Canale 5 +1', 'auto'],
  ['Canale 5 + 1', 'IT| Canale 5 +1', 'auto'],
  ['Italia 1', 'Italia 1 FHD', 'auto'],
  ['Italia Uno', 'Italia 1 FHD', 'auto'],
  ['Rete Quattro', 'Rete 4', 'auto'],
  ['La 7', 'La7 HD', 'auto'],
  ['LA7d HD', 'La7d', 'auto'],
  ['Sky Sport 24 HD', 'Sky Sport 24', 'auto'],
  ['Sky Sport 1', 'Sky Sport Uno', 'auto'],
  ['Sky Cinema Action HD', 'Sky Cinema Action', 'auto'],
  ['Das Erste', 'DE: Das Erste HD', 'auto'],
  ['ZDF HD', 'DE: ZDF', 'auto'],
  ['BBC 1', 'UK: BBC One', 'auto'],
  ['BBC Two', 'UK: BBC Two HD', 'auto'],
  ['TF1 HD', 'FR: TF1', 'auto'],
  ['France 2', 'FR: France 2', 'auto'],
  ['France 24', 'FR: France 24', 'auto'],
  ['Real Time', '🇮🇹 Real Time', 'auto'],
  ['Real Time HD IT', '🇮🇹 Real Time', 'auto'],
  ['🇮🇹 IT: Real Time', '🇮🇹 Real Time', 'auto'],
  ['MTV HD', 'MTV', 'auto'],
  ['Cartoon Network HD', 'Cartoon Network', 'auto'],
  ['Boomerang', 'Boomerang', 'auto'],
  ['Boomerang +1', 'Boomerang +1', 'auto'],
  ['Rai News 24', 'Rai News 24', 'auto'],
  ['RaiNews24', 'Rai News 24', 'auto'],
  ['Eurosport 2 HD', 'Eurosport 2', 'auto'],
  ['DAZN 1', 'DAZN 1', 'auto'],
  ['TV 8', 'TV8', 'auto'],
  ['La 1', 'ES: La 1', 'auto'],
  ['Rai Yoyo', '[DVS] IT: Rai Yoyo HEVC', 'auto'],
  ['Rai Premium', '|IT|HD| Rai Premium', 'auto'],
  ['Sky Uno', 'Sky Uno', 'auto'],
  ['Sky 1 +1', 'Sky Uno +1', 'auto'],
  // fuzzy
  ['Discovery Chanel', 'Discovery Channel', 'auto'],
  ['Nat Geo', 'National Geographic', 'suggest'],
  ['Sky Cinema Drama', null, 'not-auto'],
  ['CNN International', 'US: CNN', 'suggest'],
  ['MTV Hits', null, 'not-auto'],
  ['Paramount Channel', null, 'not-auto'],
  // number mismatch never matches
  ['Rai 2 +1', null, null],
  ['Rai 4', null, null],
  ['Italia 2', null, null],
  ['Sky Sport 2', null, null],
  ['BBC Three', null, null],
  ['France 3', null, null],
  ['Boomerang +2', null, null],
  ['Eurosport 3', null, null],
  ['DAZN 2', null, null],
  ['Real Time +1', null, null],
  ['Canale 5 +2', null, null],
  ['Mediaset Extra 2', null, null],
  ['Rai', null, 'not-auto'],
  // separators are never indexed
  ['Top Italia', null, null],
  ['', null, null],
];

describe('ChannelNameIndex', () => {
  it('table has at least 40 pairs', () => expect(TABLE.length).toBeGreaterThanOrEqual(40));
  it.each(TABLE)('%j → %j (%s)', (q, want, kind) => {
    const m = index.match([q]);
    if (kind === null) { expect(m).toBeUndefined(); return; }
    if (kind === 'not-auto') { expect(m?.kind).not.toBe('auto'); if (m) expect(m.score).toBeLessThan(0.92); return; }
    expect(m).toBeDefined();
    expect(m!.kind).toBe(kind);
    if (want !== null) expect(SRC[m!.idx]).toBe(want);
    if (kind === 'auto') expect(m!.score).toBeGreaterThanOrEqual(0.92);
    else expect(m!.score).toBeGreaterThanOrEqual(0.74);
  });

  it('quality variants match their base but numbers never cross: every Rai 1 variant → row 0, Rai 2 → its row', () => {
    for (const q of ['Rai 1 FHD', 'Rai 1 HEVC', 'Rai 1 RAW', 'Rai 1 SD', 'Rai 1 H.265']) expect(index.match([q])?.idx).toBe(at('IT: Rai 1 FHD'));
    for (const q of ['Rai 2 FHD', 'Rai 2 HEVC', 'Rai 2 RAW']) expect(index.match([q])?.idx).toBe(at('IT: Rai 2 HD'));
  });

  it('several display names: the best one wins, an exact one returns at once', () => {
    expect(index.match(['Qualcosa di diverso', 'Rai Uno'])).toEqual({ idx: at('IT: Rai 1 FHD'), score: 1, kind: 'auto' });
    expect(index.match(['Nat Geo', 'National Geographic HD'])?.kind).toBe('auto');
    expect(index.match([])).toBeUndefined();
  });

  it('builds over 9k names fast and answers 4k queries fast', () => {
    const names: string[] = [];
    const brands = ['Aurora', 'Pleiade', 'Zefiro', 'Duna', 'Granito', 'Nebbia', 'Orsa', 'Vespero', 'Sky', 'Rai', 'Canale', 'Sport'];
    for (let i = 0; i < 9086; i++) names.push(`IT: ${brands[i % brands.length]} ${['Uno', 'Due', 'Tre', 'Cinema', 'News', 'Kids'][i % 6]} ${Math.floor(i / 72)} ${['FHD', 'HD', 'RAW', ''][i % 4]}`);
    let t = performance.now();
    const idx = buildNameIndex((i) => names[i] as string, names.length);
    const build = performance.now() - t;
    t = performance.now();
    let hits = 0;
    for (let k = 0; k < 4448; k++) if (idx.match([`${brands[k % brands.length]} ${['Uno', 'Cinema', 'Notizie'][k % 3]} ${k % 130}`])) hits++;
    const query = performance.now() - t;
    console.log(`[report] name index: build 9,086 names ${build.toFixed(1)} ms, 4,448 queries ${query.toFixed(1)} ms, ${hits} hits`);
    expect(build).toBeLessThan(500);
    expect(query).toBeLessThan(1000);
  });
});
