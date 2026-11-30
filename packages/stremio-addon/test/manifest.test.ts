// Sources: stremio-addon-sdk docs/api/responses/manifest.md, docs/protocol.md, docs/api/requests/define*Handler.md;
// stremio-core src/types/addon/manifest.rs (is_resource_supported, ManifestCatalog, ManifestExtra).
import { describe, expect, it } from 'vitest';
import { catalogRequest, parseManifest, streamId, supportsResource } from '../src/index';
import type { AddonManifest } from '../src/index';

const base = { id: 'org.example.a', name: 'A', version: '1.0.0', description: 'd', types: ['movie', 'series'], resources: ['stream'], catalogs: [] as unknown[] };
const parse = (more: object = {}): AddonManifest => {
  const r = parseManifest(Object.assign({}, base, more));
  if (!r.ok) throw new Error(r.field);
  return r.manifest;
};
const wrong = (json: unknown) => { const r = parseManifest(json); return r.ok ? undefined : r.field; };

describe('parseManifest', () => {
  it('keeps the known fields only', () => {
    const m = parse({ logo: 'https://example.org/l.png', contactEmail: 'x@example.org', config: [{ key: 'k' }], behaviorHints: { adult: true, p2p: 'yes', configurable: 1, other: true } });
    expect(m).toEqual({
      id: 'org.example.a', name: 'A', version: '1.0.0', description: 'd', logo: 'https://example.org/l.png', types: ['movie', 'series'],
      resources: [{ name: 'stream', types: ['movie', 'series'] }], catalogs: [],
      behaviorHints: { adult: true, p2p: false, configurable: false, configurationRequired: false },
    });
  });

  it('a logo is http(s) only', () => {
    for (const logo of ['javascript:alert(1)', 'data:image/png;base64,AA', 'ipfs://x', 5, '//example.org/l.png']) expect(parse({ logo }).logo).toBeUndefined();
  });

  it('names the first wrong field', () => {
    for (const x of [null, [], 'x', 3]) expect(wrong(x)).toBe('manifest');
    expect(wrong({})).toBe('id');
    expect(wrong({ ...base, name: ' ' })).toBe('name');
    expect(wrong({ ...base, resources: undefined })).toBe('resources');
    expect(wrong({ ...base, resources: [1, {}] })).toBe('resources');
    expect(wrong({ ...base, idPrefixes: 'tt' })).toBe('idPrefixes');
    expect(wrong({ ...base, idPrefixes: [1] })).toBe('idPrefixes');
  });

  it('never reads or sets a prototype', () => {
    const json = JSON.parse('{"__proto__":{"id":"p","name":"p","resources":["stream"],"polluted":1},"constructor":{"prototype":{"polluted":1}}}') as object;
    expect(wrong(json)).toBe('id');
    expect(wrong(Object.create(base))).toBe('id');
    const m = parse({ behaviorHints: JSON.parse('{"__proto__":{"adult":true}}') as object });
    expect(m.behaviorHints.adult).toBe(false);
    expect(({} as { polluted?: number }).polluted).toBeUndefined();
  });

  it('drops a resource of unreadable idPrefixes instead of asking it for everything', () => {
    const m = parse({ resources: [{ name: 'stream', types: ['movie'], idPrefixes: 'tt' }, { name: 'stream', types: ['movie'] }] });
    expect(supportsResource(m, 'stream', 'movie', 'tt1')).toBe(false);
  });
});

describe('supportsResource', () => {
  it('docs/protocol.md: the minimal example', () => {
    const m = parse({ types: ['movie'], catalogs: [{ type: 'movie', id: 'bbbcatalog' }], resources: ['catalog', { name: 'stream', types: ['movie'], idPrefixes: ['tt'] }] });
    expect(supportsResource(m, 'stream', 'movie', 'tt1254207')).toBe(true);
    expect(supportsResource(m, 'stream', 'movie', 'exampleid1')).toBe(false);
    expect(supportsResource(m, 'stream', 'series', 'tt1254207:1:1')).toBe(false);
    expect(supportsResource(m, 'meta', 'movie', 'tt1254207')).toBe(false);
  });

  it('a short resource has the types and idPrefixes of the manifest', () => {
    const m = parse({ types: ['movie'], idPrefixes: ['yt_id:', 'tt'] });
    expect(supportsResource(m, 'stream', 'movie', 'tt1')).toBe(true);
    expect(supportsResource(m, 'stream', 'movie', 'yt_id:1')).toBe(true);
    expect(supportsResource(m, 'stream', 'movie', 'kitsu:1')).toBe(false);
    expect(supportsResource(m, 'stream', 'series', 'tt1')).toBe(false);
  });

  it('an object has only its own: no idPrefixes = all ids, no types = nothing (manifest.rs)', () => {
    const m = parse({ idPrefixes: ['other:'], resources: [{ name: 'stream', types: ['movie'] }, { name: 'meta', idPrefixes: ['tt'] }] });
    expect(supportsResource(m, 'stream', 'movie', 'tt1')).toBe(true);
    expect(supportsResource(m, 'stream', 'series', 'tt1')).toBe(false);
    expect(supportsResource(m, 'meta', 'movie', 'tt1')).toBe(false);
  });

  it('empty or null idPrefixes = all ids; empty types = nothing; the first resource of a name counts (manifest.rs)', () => {
    expect(supportsResource(parse({ idPrefixes: [] }), 'stream', 'movie', 'x')).toBe(true);
    expect(supportsResource(parse({ idPrefixes: null }), 'stream', 'movie', 'x')).toBe(true);
    expect(supportsResource(parse({ types: [] }), 'stream', 'movie', 'x')).toBe(false);
    const m = parse({ resources: [{ name: 'stream', types: ['series'] }, 'stream'] });
    expect(supportsResource(m, 'stream', 'movie', 'tt1')).toBe(false);
    expect(supportsResource(m, 'stream', 'series', 'tt1')).toBe(true);
  });
});

describe('streamId', () => {
  it('tt… for a film, tt…:season:episode for an episode (defineStreamHandler.md)', () => {
    expect(streamId(parse({ idPrefixes: ['tt'] }), { type: 'movie', imdb: 'tt1254207', tmdb: 10378 })).toBe('tt1254207');
    expect(streamId(parse(), { type: 'series', imdb: 'tt0898266', season: 9, episode: 17 })).toBe('tt0898266:9:17');
    expect(streamId(parse(), { type: 'series', imdb: 'tt0898266', season: 0, episode: 1 })).toBe('tt0898266:0:1');
  });

  it('tmdb: only for an add-on that names a tmdb prefix, and only when it does not take the IMDb id', () => {
    const q = { type: 'movie', imdb: 'tt1', tmdb: 603 } as const;
    expect(streamId(parse({ idPrefixes: ['tmdb:'] }), q)).toBe('tmdb:603');
    expect(streamId(parse({ idPrefixes: ['tmdb'] }), { type: 'series', tmdb: 603, season: 1, episode: 2 })).toBe('tmdb:603:1:2');
    expect(streamId(parse({ idPrefixes: ['tmdb:', 'tt'] }), q)).toBe('tt1');
    expect(streamId(parse(), { type: 'movie', tmdb: 603 })).toBeUndefined();          // "all ids" does not say tmdb
    expect(streamId(parse({ idPrefixes: ['t'] }), { type: 'movie', tmdb: 603 })).toBeUndefined();
    expect(streamId(parse({ idPrefixes: ['kitsu:'] }), q)).toBeUndefined();
  });

  it('refuses bad ids and numbers, and an add-on that still needs its configuration', () => {
    expect(streamId(parse(), { type: 'movie', imdb: 'tt1/../x' })).toBeUndefined();
    expect(streamId(parse(), { type: 'movie' })).toBeUndefined();
    expect(streamId(parse(), { type: 'series', imdb: 'tt1', season: -1, episode: 1 })).toBeUndefined();
    expect(streamId(parse(), { type: 'series', imdb: 'tt1', season: 1, episode: 1.5 })).toBeUndefined();
    expect(streamId(parse({ behaviorHints: { configurationRequired: true } }), { type: 'movie', imdb: 'tt1' })).toBeUndefined();
  });
});

describe('catalogues', () => {
  const cat = (more: object) => parse({ catalogs: [{ type: 'movie', id: 'c', ...more }] }).catalogs[0]!;

  it('reads the full and the old short extra; `skip` is never required (ManifestExtra, ExtraPropValid)', () => {
    expect(cat({ extra: [{ name: 'genre', isRequired: true, options: ['A', 1], optionsLimit: 2 }, { name: 'genre' }, { name: 'skip', isRequired: true, options: ['5'] }, {}] }).extra).toEqual([
      { name: 'genre', isRequired: true, options: ['A'], optionsLimit: 2 }, { name: 'skip', isRequired: false, options: [], optionsLimit: 1 },
    ]);
    expect(cat({ extraSupported: ['search', 'skip'], extraRequired: ['search', 'x'] }).extra.map((e) => [e.name, e.isRequired])).toEqual([['search', true], ['skip', false]]);
  });

  it('keeps one catalogue per type and id', () => {
    expect(parse({ catalogs: [{ type: 'movie', id: 'a' }, { type: 'movie', id: 'a', name: 'again' }, { type: 'series', id: 'a' }, { id: 'x' }, null] }).catalogs.length).toBe(2);
  });

  it('needs every required extra and refuses the ones it does not support (is_extra_supported)', () => {
    const genre = cat({ extra: [{ name: 'genre', isRequired: true, options: ['Action', 'Drama'] }, { name: 'skip' }] });
    expect(catalogRequest(genre)).toEqual([['genre', 'Action']]);
    expect(catalogRequest(genre, { genre: 'Drama', skip: 100 })).toEqual([['genre', 'Drama'], ['skip', '100']]);
    expect(catalogRequest(genre, { skip: 0 })).toEqual([['genre', 'Action']]);
    expect(catalogRequest(genre, { search: 'x' })).toBeUndefined();
    const search = cat({ extra: [{ name: 'search', isRequired: true }] });
    expect(catalogRequest(search)).toBeUndefined();
    expect(catalogRequest(search, { search: 'x' })).toEqual([['search', 'x']]);
  });
});
