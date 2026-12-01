// @monktv/meta-mdblist: the public lists ARVIO's Home starts with (MediaRepository.kt:815-826), read as it reads them:
// mdblist.com/lists/{user}/{list}/json, without a key. The answer has TMDB ids, no posters or plots. See the README.
import type { ContentListId, ListSource } from '@monktv/meta-core';

export const MDBLIST_BASE_URL = 'https://mdblist.com';
const MAX_BYTES = 1024 * 1024;

const LISTS: Readonly<Record<'movie' | 'series', Partial<Record<ContentListId, string>>>> = {
  movie: {
    trending: 'snoak/trending-movies',
    imdb: 'snoak/top-10-movies-of-the-day', // its own heading: "Today's Most Popular Movies on iMDB"
    digital: 'snoak/latest-movies-digital-release',
    watched: 'linaspurinis/top-watched-movies-of-the-week',
    upcoming: 'snoak/upcoming-movies',
  },
  series: {
    trending: 'snoak/trakt-s-trending-shows',
    anime: 'snoak/trending-anime-shows',
    imdb: 'snoak/top-10-shows-of-the-day',
    kdrama: 'snoak/latest-kdrama-shows',
  },
};

interface Item { id?: unknown; mediatype?: unknown; adult?: unknown }

export interface MdblistOptions { baseUrl?: string; timeoutMs?: number }

export function createMdblist(o: MdblistOptions = {}): ListSource {
  return {
    id: 'mdblist',
    apiVersion: 1,
    async ids(kind, list, ctx) {
      const slug = LISTS[kind][list];
      if (!slug) return undefined;
      const url = `${(o.baseUrl || ctx.baseUrl || MDBLIST_BASE_URL).replace(/\/+$/, '')}/lists/${slug}/json`;
      try {
        const res = await ctx.http.for(url).get(url, {
          as: 'json', lane: 'background', signal: ctx.signal, timeoutMs: o.timeoutMs || 15_000, maxBytes: MAX_BYTES,
        });
        if (res.status < 200 || res.status >= 300 || !Array.isArray(res.json)) return undefined;
        const want = kind === 'movie' ? 'movie' : 'show', out: number[] = [];
        // The order of the answer is the order of the list.
        for (const x of res.json as (Item | null)[]) {
          if (x && x.mediatype === want && !x.adult && typeof x.id === 'number' && x.id > 0 && out.indexOf(x.id) < 0) out.push(x.id);
        }
        return out;
      } catch (_e) { return undefined; }
    },
  };
}
