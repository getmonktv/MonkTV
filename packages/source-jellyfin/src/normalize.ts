// BaseItemDto (PascalCase JSON) → rows and details. Image URLs never carry a token: the GET image routes of
// ImageController have no [Authorize].
import { Ext, RowFlag, extFromString } from '@monktv/source-core';
import type { Episode, ItemRef, MovieDetail, MovieRow, Season, SeriesDetail, SeriesRow } from '@monktv/source-core';
import type { J } from './api';
import { enc } from './resolver';

const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? v as J : {});
const list = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : []);
export const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && isFinite(v) ? v : undefined);
const put = (o: object, k: string, v: unknown): void => { if (v !== undefined) (o as J)[k] = v; };
const epoch = (v: unknown): number | undefined => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return t > 0 ? Math.floor(t / 1000) : undefined;
};
const day = (v: unknown): string | undefined => { const s = str(v); return s && /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 10) : undefined; };
const seconds = (ticks: unknown): number | undefined => { const n = num(ticks); return n && n > 0 ? Math.round(n / 1e7) : undefined; };
const strings = (v: unknown): string[] | undefined => {
  const out = Array.isArray(v) ? v.map(str).filter((s): s is string => !!s) : [];
  return out.length ? out : undefined;
};
const tmdbOf = (o: J): number | undefined => {
  const n = Number(str(obj(o.ProviderIds).Tmdb));
  return n > 0 && Number.isSafeInteger(n) ? n : undefined;
};

/** One name → `Ext`; a comma list ("mov,mp4,m4a,…") does not say which file it is, so it is `other`, never a guess. */
export const extOf = (container: unknown): number => {
  const c = str(container);
  return c && c.indexOf(',') >= 0 ? Ext.other : extFromString(c);
};

/**
 * True when the server can send the original file. Never for a DVD or Blu-ray folder: `/Videos/{id}/stream` starts ffmpeg
 * for those even with `static=true` (VideosController.cs). Never without a file (virtual items, placeholders).
 */
export const playable = (o: J): boolean =>
  o.VideoType !== 'Dvd' && o.VideoType !== 'BluRay' && o.LocationType !== 'Virtual' && o.IsPlaceHolder !== true;

/** Public image URL; `tag` changes with the image, so caches stay right. */
function image(base: string, id: string, type: string, tag: unknown, maxWidth: number): string | undefined {
  const t = str(tag);
  return t ? `${base}/Items/${enc(id)}/Images/${type}?maxWidth=${maxWidth}&quality=90&tag=${enc(t)}` : undefined;
}
const primary = (base: string, o: J, w: number): string | undefined => image(base, String(o.Id), 'Primary', obj(o.ImageTags).Primary, w);
const backdrops = (base: string, o: J): string[] | undefined => {
  const tags = Array.isArray(o.BackdropImageTags) ? o.BackdropImageTags : [];
  return strings(tags.map((t, i) => image(base, String(o.Id), `Backdrop/${i}`, t, 1280)));
};

function common<T extends MovieRow | SeriesRow>(row: T, o: J): T {
  const y = num(o.ProductionYear), r = num(o.CommunityRating), imdb = str(obj(o.ProviderIds).Imdb);
  if (y !== undefined && y >= 1870 && y <= 2100) row.year = y;
  if (r !== undefined && r > 0 && r <= 10) row.rating10 = Math.round(r * 10);
  put(row, 'tmdb', tmdbOf(o));
  if (imdb && /^tt\d+$/.test(imdb)) row.imdb = imdb;
  // Only what the server says: the XXX rating. Nothing is read from names, genres or other ratings.
  if (/^XXX$/i.test(str(o.OfficialRating) || '')) row.flags = RowFlag.adult;
  return row;
}

/** Undefined for items without an id or a name, and for films whose own file cannot be played as it is. */
export function movieRow(o: J, cats: number[], base: string): MovieRow | undefined {
  const rid = str(o.Id), name = str(o.Name);
  if (!rid || !name || !playable(o)) return undefined;
  const row = common<MovieRow>({ rid, name, cats, ext: extOf(o.Container) }, o);
  put(row, 'poster', primary(base, o, 400));
  put(row, 'added', epoch(o.DateCreated));
  return row;
}

export function seriesRow(o: J, cats: number[], base: string): SeriesRow | undefined {
  const rid = str(o.Id), name = str(o.Name);
  if (!rid || !name) return undefined;
  const row = common<SeriesRow>({ rid, name, cats }, o);
  put(row, 'cover', primary(base, o, 400));
  put(row, 'updated', epoch(o.DateLastMediaAdded) || epoch(o.DateCreated));
  return row;
}

const people = (o: J, type: string): string[] | undefined =>
  strings(list(o.People).filter((p) => p.Type === type).map((p) => p.Name));

function facts(d: MovieDetail | SeriesDetail, o: J, base: string): void {
  put(d, 'plot', str(o.Overview));
  const cast = people(o, 'Actor');
  if (cast) d.cast = cast.slice(0, 20);
  put(d, 'genres', strings(o.Genres));
  put(d, 'backdrops', backdrops(base, o));
  put(d, 'tmdb', tmdbOf(o));
}

export function movieDetail(ref: ItemRef, o: J, base: string): MovieDetail {
  const d: MovieDetail = { ref };
  facts(d, o, base);
  const directors = people(o, 'Director');
  if (directors) d.director = directors.join(', ');
  put(d, 'runtimeSec', seconds(o.RunTimeTicks));
  put(d, 'released', day(o.PremiereDate));
  // The version this row plays has the item's own id (BaseItem.GetVersionInfo); its Container is already one name there.
  const own = list(o.MediaSources).find((m) => m.Id === ref.rid);
  const ext = extOf(own && own.Container) || extOf(o.Container);
  if (ext) d.containerExt = ext;
  const bps = num(own && own.Bitrate);
  if (bps) d.bitrateKbps = Math.round(bps / 1000);
  return d;
}

/** Season 0 = specials. An episode without a season number also goes there, and one without a number gets 0. */
export function seriesDetail(ref: ItemRef, o: J, seasonDtos: readonly J[], episodeDtos: readonly J[], base: string): SeriesDetail {
  const episodes: Episode[] = [];
  const count = new Map<number, number>();
  for (const e of episodeDtos) {
    const rid = str(e.Id);
    if (!rid || !playable(e)) continue;
    const season = num(e.ParentIndexNumber) || 0;
    const ep: Episode = { rid, season, ep: num(e.IndexNumber) || 0, ext: extOf(e.Container) };
    put(ep, 'title', str(e.Name));
    put(ep, 'durationSec', seconds(e.RunTimeTicks));
    put(ep, 'airDate', day(e.PremiereDate));
    put(ep, 'still', primary(base, e, 480));
    put(ep, 'plot', str(e.Overview));
    episodes.push(ep);
    count.set(season, (count.get(season) || 0) + 1);
  }
  episodes.sort((a, b) => a.season - b.season || a.ep - b.ep);
  const seasons: Season[] = [];
  count.forEach((n, season) => {
    const s = seasonDtos.find((x) => num(x.IndexNumber) === season);
    const out: Season = { n: season, count: n };
    if (s) {
      put(out, 'name', str(s.Name));
      put(out, 'cover', primary(base, s, 400));
      put(out, 'airDate', day(s.PremiereDate));
    }
    seasons.push(out);
  });
  seasons.sort((a, b) => a.n - b.n);
  const d: SeriesDetail = { ref, seasons, episodes };
  facts(d, o, base);
  return d;
}
