// Titles of an add-on's own ('addon:<source>:<type>:<id>': ids the public catalogs do not know, from an add-on's list
// or search): their page and episodes come from that add-on (Source.meta). Every other id goes to the catalog as it is.
import { lru } from '@monktv/platform';
import { CatalogError, type Catalog, type Episode, type TitleDetail } from '@monktv/catalog';
import type { AddonMeta, OwnId, Source } from '@monktv/sources';

const PREFIX = 'addon:';
const ID_RE = /^addon:([^:]+):([^:]+):(.+)$/;
/** As the catalog keeps its own: the pages a Back returns to. */
const KEPT = 30;

export const addonTitleId = (own: OwnId): string => `${PREFIX}${own.source}:${own.type}:${own.id}`;

/** The add-on's name for a title id of this form. */
export function ownOf(id: string): OwnId | undefined {
  const m = id.indexOf(PREFIX) === 0 ? ID_RE.exec(id) : null;
  return m ? { source: m[1]!, type: m[2]!, id: m[3]! } : undefined;
}

function detailOf(id: string, m: AddonMeta): TitleDetail {
  const sizes = new Map<number, number>();
  for (const v of m.videos) sizes.set(v.season, (sizes.get(v.season) ?? 0) + 1);
  return {
    id,
    type: m.type,
    name: m.name,
    ...(m.poster ? { poster: m.poster } : {}),
    ...(m.background ? { backdrop: m.background } : {}),
    ...(m.logo ? { logo: m.logo } : {}),
    ...(m.description ? { overview: m.description } : {}),
    ...(m.year ? { year: m.year } : {}),
    ...(m.genres ? { genres: m.genres } : {}),
    ...(m.runtime ? { runtime: m.runtime } : {}),
    ...(m.rating ? { rating: m.rating } : {}),
    ...(m.type === 'series'
      ? { seasons: Array.from(sizes, ([number, episodeCount]) => ({ number, name: '', episodeCount })) }
      : {}),
  };
}

const episodesOf = (m: AddonMeta, season: number): Episode[] =>
  m.videos
    .filter((v) => v.season === season)
    .map((v) => ({
      season,
      episode: v.episode,
      name: v.name,
      ...(v.overview ? { overview: v.overview } : {}),
      ...(v.still ? { still: v.still } : {}),
      ...(v.released ? { airDate: v.released } : {}),
    }));

/** `catalog`, with the pages of add-ons' own titles from `source` (an opened source by id; undefined once removed). */
export function withAddonTitles(catalog: Catalog, source: (id: string) => Promise<Source | undefined>): Catalog {
  const metas = lru<string, AddonMeta>(KEPT);
  async function meta(id: string, own: OwnId, signal: AbortSignal): Promise<AddonMeta> {
    const known = metas.get(id);
    if (known) return known;
    const s = await source(own.source);
    if (!s?.meta) throw new CatalogError('The add-on of this title is no longer there.', 404);
    const m = await s.meta(own.type, own.id, signal).catch((e: unknown) => {
      if (signal.aborted) throw e;
      throw new CatalogError('The add-on has no page for this title.', 404);
    });
    metas.set(id, m);
    return m;
  }
  return {
    ...catalog,
    async title(id, signal) {
      const own = ownOf(id);
      return own ? detailOf(id, await meta(id, own, signal)) : catalog.title(id, signal);
    },
    knownTitle(id) {
      const m = ownOf(id) && metas.get(id);
      return m ? detailOf(id, m) : catalog.knownTitle(id);
    },
    async episodes(id, season, signal) {
      const own = ownOf(id);
      return own ? episodesOf(await meta(id, own, signal), season) : catalog.episodes(id, season, signal);
    },
    knownEpisodes(id, season) {
      const m = ownOf(id) && metas.get(id);
      return m ? episodesOf(m, season) : catalog.knownEpisodes(id, season);
    },
    async logo(id, signal) {
      const own = ownOf(id);
      return own ? (await meta(id, own, signal)).logo : catalog.logo(id, signal);
    },
    knownLogo(id) {
      const m = ownOf(id) && metas.get(id);
      return m ? (m.logo ?? '') : catalog.knownLogo(id);
    },
    // IMDb knows only its own titles.
    imdbRating: (t, signal) => (ownOf(t.id) ? Promise.resolve(undefined) : catalog.imdbRating(t, signal)),
  };
}
