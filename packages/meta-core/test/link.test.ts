import { describe, expect, it, vi } from 'vitest';
import {
  cleanTitle, failedResult, linkMeta, MATCH_NEGATIVE_TTL_MS, MATCH_TTL_MS, matchKey, metaCacheCap, parseMetaId, recordKey, tmdbId,
} from '../src/index';
import type { MatchCacheLike, MetaContext, MetaMatch, MetaProvider, MetaQuery } from '../src/index';

const ctx = (): MetaContext => ({
  http: { for: () => { throw new Error('no network in this test'); } },
  signal: { aborted: false, addEventListener: () => undefined, removeEventListener: () => undefined }, lang: 'it', deviceClass: 'tv',
});
const query = (raw: string, ids: MetaQuery['ids'] = {}, kind: 'movie' | 'series' = 'movie'): MetaQuery => {
  const t = cleanTitle(raw);
  const q: MetaQuery = { kind, ids, title: t, lang: 'it' };
  if (t.year) q.year = t.year;
  return q;
};
function provider(id: string, ids: ('tmdb' | 'imdb')[], lookup: MetaProvider['lookup']): MetaProvider & { lookup: ReturnType<typeof vi.fn> } {
  return { id, apiVersion: 1, needsKey: false, languages: 'any', provides: [], ids, lookup: vi.fn(lookup), fetch: async () => ({}) } as never;
}
function memCache(): MatchCacheLike & { sets: [string, MetaMatch | null, number | undefined][]; data: Map<string, MetaMatch | null> } {
  const data = new Map<string, MetaMatch | null>();
  const sets: [string, MetaMatch | null, number | undefined][] = [];
  return { data, sets, get: async (k) => data.get(k), set: async (k, v, ttl) => { sets.push([k, v, ttl]); data.set(k, v); } };
}

describe('linkMeta order', () => {
  it('1. provider TMDB id: O(1), no lookup, no cache read', async () => {
    const tm = provider('tmdb', ['tmdb'], async () => []);
    const cache = memCache();
    const get = vi.spyOn(cache, 'get');
    const m = await linkMeta(query('Matrix (1999)', { tmdb: 603, imdb: 'tt0133093' }), [tm], { match: cache, key: 'k' }, ctx());
    expect(m).toEqual({ id: 'tmdb:movie:603', score: 100, via: 'provider-id' });
    expect(tm.lookup).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('2. provider IMDb id: TMDB /find through the tmdb-space provider, before any title search', async () => {
    const tm = provider('tmdb', ['tmdb'], async (q) => (q.ids.imdb ? [{ id: 'tmdb:movie:603', score: 100, via: 'external-id' }] : []));
    const cm = provider('cinemeta', ['imdb'], async () => []);
    const m = await linkMeta(query('Matrix (1999)', { imdb: 'tt0133093' }), [cm, tm], { key: 'k' }, ctx());
    expect(m?.via).toBe('external-id');
    expect(tm.lookup).toHaveBeenCalledTimes(1);
    expect(tm.lookup.mock.calls[0]![0].ids).toEqual({ imdb: 'tt0133093' });
    expect(cm.lookup).not.toHaveBeenCalled();
  });

  it('2. keyless: an imdb id goes to Cinemeta directly', async () => {
    const cm = provider('cinemeta', ['imdb'], async () => []);
    const m = await linkMeta(query('Matrix (1999)', { imdb: 'tt0133093', tmdb: 603 }), [cm], { key: 'k' }, ctx());
    expect(m).toEqual({ id: 'imdb:tt0133093', score: 100, via: 'provider-id' });
    expect(cm.lookup).not.toHaveBeenCalled();
  });

  it('3. title + year search in provider order; the tmdb id is kept for Cinemeta\'s moviedb_id check', async () => {
    const tm = provider('tmdb', ['tmdb'], async () => []);
    const cm = provider('cinemeta', ['imdb'], async (q) => [{ id: 'imdb:tt1', score: q.ids.tmdb === 603 ? 100 : 0, via: 'external-id' }]);
    // keyless with a provider tmdb id: no TMDB provider, so step 1 does not apply
    const m = await linkMeta(query('Matrix (1999)', { tmdb: 603 }), [cm], { key: 'k' }, ctx());
    expect(m?.id).toBe('imdb:tt1');
    expect(cm.lookup.mock.calls[0]![0].ids).toEqual({ tmdb: 603 });
    // imdb not found by /find → title search, without the imdb id
    const tm2 = provider('tmdb', ['tmdb'], async (q) => (q.ids.imdb ? [] : [{ id: 'tmdb:movie:9', score: 120, via: 'title-year' }]));
    const m2 = await linkMeta(query('Matrix (1999)', { imdb: 'tt9' }), [tm2], { key: 'k' }, ctx());
    expect(m2?.id).toBe('tmdb:movie:9');
    expect(tm2.lookup.mock.calls.map((c) => c[0].ids)).toEqual([{ imdb: 'tt9' }, {}]);
    void tm;
  });

  it('applies the acceptance rule and falls through to the next provider', async () => {
    const a = provider('a', [], async () => [{ id: 'tmdb:movie:1', score: 70, via: 'title-year' }, { id: 'tmdb:movie:2', score: 66, via: 'title-year' }]);
    const b = provider('b', [], async () => [{ id: 'imdb:tt2', score: 90, via: 'title-year' }]);
    const m = await linkMeta(query('Film (2001)'), [a, b], { key: 'k' }, ctx());
    expect(m?.id).toBe('imdb:tt2');
  });
});

describe('linkMeta cache', () => {
  it('positive 30 d, negative 24 h, hits served from the cache', async () => {
    const cache = memCache();
    const tm = provider('tmdb', ['tmdb'], async () => [{ id: 'tmdb:movie:5', score: 120, via: 'title-year' }]);
    await linkMeta(query('Film (2001)'), [tm], { match: cache, key: 'src|movie|1' }, ctx());
    expect(cache.sets).toEqual([['src|movie|1', { id: 'tmdb:movie:5', score: 120, via: 'title-year' }, MATCH_TTL_MS]]);
    await linkMeta(query('Film (2001)'), [tm], { match: cache, key: 'src|movie|1' }, ctx());
    expect(tm.lookup).toHaveBeenCalledTimes(1);

    const none = provider('tmdb', ['tmdb'], async () => []);
    expect(await linkMeta(query('Nothing (2001)'), [none], { match: cache, key: 'src|movie|2' }, ctx())).toBeNull();
    expect(cache.sets[1]).toEqual(['src|movie|2', null, MATCH_NEGATIVE_TTL_MS]);
    expect(await linkMeta(query('Nothing (2001)'), [none], { match: cache, key: 'src|movie|2' }, ctx())).toBeNull();
    expect(none.lookup).toHaveBeenCalledTimes(1);
  });

  it('never caches when a provider failed (marked result or throw)', async () => {
    const cache = memCache();
    const marked = provider('tmdb', ['tmdb'], async () => failedResult([]));
    const throws = provider('cinemeta', ['imdb'], async () => { throw new Error('down'); });
    expect(await linkMeta(query('Film (2001)'), [marked, throws], { match: cache, key: 'k' }, ctx())).toBeNull();
    expect(cache.sets).toEqual([]);
    // but a match found despite a failed earlier provider is cached
    const ok = provider('cinemeta', ['imdb'], async () => [{ id: 'imdb:tt3', score: 110, via: 'title-year' }]);
    expect((await linkMeta(query('Film (2001)'), [marked, ok], { match: cache, key: 'k' }, ctx()))?.id).toBe('imdb:tt3');
    expect(cache.sets.length).toBe(1);
  });

  it('a failing cache is a miss, never an error', async () => {
    const tm = provider('tmdb', ['tmdb'], async () => [{ id: 'tmdb:movie:5', score: 120, via: 'title-year' }]);
    const bad: MatchCacheLike = { get: async () => { throw new Error('idb'); }, set: async () => { throw new Error('quota'); } };
    expect((await linkMeta(query('Film (2001)'), [tm], { match: bad, key: 'k' }, ctx()))?.id).toBe('tmdb:movie:5');
  });
});

describe('cache keys and ids', () => {
  it('builders', () => {
    expect(matchKey('src_a|movie|12')).toBe('match:src_a|movie|12');
    expect(recordKey('tmdb:movie:603', 'it')).toBe('meta:tmdb:movie:603:it');
    expect(tmdbId('series', 1399)).toBe('tmdb:tv:1399');
    expect(parseMetaId('tmdb:tv:1399')).toEqual({ space: 'tmdb', kind: 'series', tmdb: 1399 });
    expect(parseMetaId('imdb:tt0133093')).toEqual({ space: 'imdb', imdb: 'tt0133093' });
    expect(parseMetaId('imdb:')).toBeNull();
    expect(metaCacheCap('tv-low')).toBe(3000);
    expect(metaCacheCap('desktop')).toBe(20000);
  });
});
