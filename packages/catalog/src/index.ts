import { createCinemeta } from './cinemeta';
import { createTmdb } from './tmdb';
import type { Catalog, CatalogOptions } from './types';

export type * from './types';

export function createCatalog(options: CatalogOptions): Catalog {
  return options.tmdbKey ? createTmdb(options.tmdbKey, options.language) : createCinemeta();
}
