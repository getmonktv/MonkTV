// linkMeta (DESIGN §4.2): provider TMDB id → provider IMDb id (TMDB /find through a 'tmdb'-space provider, or the
// imdb: id directly for an 'imdb'-space provider) → cleaned title + year search, providers in the given order.
// Match cache: positive 30 d, negative 24 h; a pass in which any provider failed is never cached.
import { isFailedResult, MATCH_NEGATIVE_TTL_MS, MATCH_TTL_MS, tmdbId } from './cache';
import { pickMatch } from './score';
import type { MetaContext, MetaMatch, MetaProvider, MetaQuery } from './types';

/** The subset of catalog-store's TtlCache that linkMeta uses (`TtlCache<ItemKey, MetaMatch | null>`). */
export interface MatchCacheLike {
  get(k: string): Promise<MetaMatch | null | undefined>;
  set(k: string, v: MetaMatch | null, ttlMs?: number): Promise<void>;
}
export interface LinkCaches {
  /** Match cache; omitted = no caching. */
  match?: MatchCacheLike;
  /** Cache key, normally the item's ItemKey (or `matchKey(itemKey)` in a shared cache). */
  key: string;
}

/** Object spread is ES2018 (lowered with helpers for the es2017 target), so copy with Object.assign. */
const withIds = (q: MetaQuery, ids: MetaQuery['ids']): MetaQuery => Object.assign({}, q, { ids });
const has = (p: MetaProvider, space: 'tmdb' | 'imdb'): boolean => !!p.ids && p.ids.indexOf(space) >= 0;

export async function linkMeta(query: MetaQuery, providers: readonly MetaProvider[], caches: LinkCaches, ctx: MetaContext): Promise<MetaMatch | null> {
  // Step 1: O(1), no cache read, no network.
  if (query.ids.tmdb && providers.some((p) => has(p, 'tmdb'))) return { id: tmdbId(query.kind, query.ids.tmdb), score: 100, via: 'provider-id' };

  const cache = caches.match;
  if (cache) {
    try {
      const hit = await cache.get(caches.key);
      if (hit !== undefined) return hit;
    } catch (_e) { /* a cache failure is a miss */ }
  }

  let failed = false;
  const ask = async (p: MetaProvider, q: MetaQuery): Promise<MetaMatch | null> => {
    let r: MetaMatch[];
    try { r = await p.lookup(q, ctx); } catch (_e) { failed = true; return null; }
    if (isFailedResult(r)) failed = true;
    return pickMatch(r);
  };

  let match: MetaMatch | null = null;
  // Step 2: provider IMDb id.
  const imdb = query.ids.imdb;
  let rest: MetaQuery = query;
  if (imdb) {
    const viaFind = providers.filter((p) => has(p, 'tmdb'));
    for (const p of viaFind) { match = await ask(p, withIds(query, { imdb })); if (match) break; }
    if (!match && providers.some((p) => has(p, 'imdb'))) match = { id: `imdb:${imdb}`, score: 100, via: 'provider-id' };
    const ids: MetaQuery['ids'] = {};
    if (query.ids.tmdb) ids.tmdb = query.ids.tmdb;
    rest = withIds(query, ids);
  }
  // Step 3: cleaned title + year.
  if (!match && query.title.title) {
    for (const p of providers) { match = await ask(p, rest); if (match) break; }
  }
  if (ctx.signal.aborted) failed = true;
  if (cache && (match || !failed)) {
    try { await cache.set(caches.key, match, match ? MATCH_TTL_MS : MATCH_NEGATIVE_TTL_MS); } catch (_e) { /* not fatal */ }
  }
  return match;
}

