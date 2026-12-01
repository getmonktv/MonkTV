// @monktv/meta-tmdb/descriptor: the registry entry of the TMDB provider (DESIGN §4.3). Pure and tiny: the client loads only
// through `load()` (a dynamic import of the root entry), so a build that lists TMDB pays nothing until it is used.
import type { MetaProviderDescriptor, MetaProviderEntry } from '@monktv/meta-core';

/** Notice required by the TMDB terms; shown on About and on detail screens that display TMDB data. */
export const TMDB_ATTRIBUTION = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';

export const tmdbDescriptor: MetaProviderDescriptor = {
  label: 'TMDB', needsKey: true, settings: [{ key: 'apiKey', kind: 'secret', label: 'TMDB API key (v3)', required: true }], secrets: ['apiKey'],
  attribution: TMDB_ATTRIBUTION,
};

/** Registry entry: the provider reads the key from `ctx.secrets.apiKey` (the app fills it from the secure store). */
export const tmdbEntry: MetaProviderEntry = {
  id: 'tmdb',
  descriptor: tmdbDescriptor,
  load: () => import('./index').then((m) => m.createTmdb()),
};
