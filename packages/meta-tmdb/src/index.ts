// @tuo/meta-tmdb: TMDB v3 MetaProvider over plain GETs with the user's key (DESIGN §4.1, §4.3). Skeleton (w0-scaffold).
// No bundled key. tmdb-ts is a root devDependency for type tests only and is never imported here.
import type { MetaProvider, MetaProviderEntry } from '@tuo/meta-core';

export interface TmdbOptions { apiKey: string; baseUrl?: string }

export function createTmdb(o: TmdbOptions): MetaProvider {
  void o;
  throw new Error('not implemented: createTmdb');
}

export const tmdbEntry: MetaProviderEntry = {
  id: 'tmdb',
  descriptor: { label: 'TMDB', needsKey: true, settings: [{ key: 'apiKey', kind: 'secret', label: 'TMDB API key (v3)', required: true }], secrets: ['apiKey'] },
  load(): Promise<MetaProvider> {
    throw new Error('not implemented: tmdbEntry.load');
  },
};
