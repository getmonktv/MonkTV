// mergeMeta (DESIGN §4.1, §4.3): per field, the first layer of `policy.order` that answers wins; `sources` records the
// winner of each MetaField. 'provider' in the order is the provider detail; the other order entries name the records
// positionally (records[i] belongs to the i-th non-'provider' entry; extra records follow under their MetaId space).
// The provider plot wins over every record when `preferProviderPlotWhenLang` is set (see README).
import type { MovieDetail, SeriesDetail } from '@tuo/source-core';
import { tmdbId } from './cache';
import type { ImageRef, MergePolicy, MetaField, MetaId, MetaRecord, MetaView } from './types';

type Layer = { name: string; r: Partial<MetaRecord> };
type Key = Exclude<keyof MetaRecord, 'id' | 'lang' | 'ratings'> | 'ratings.imdb' | 'ratings.tmdb';

/** Record keys and the MetaField they are reported under (keys without a field are merged but not reported). */
const KEYS: readonly (readonly [Key, MetaField | null])[] = [
  ['title', 'title'], ['overview', 'plot'], ['cast', 'cast'], ['director', null], ['poster', 'images'], ['backdrop', 'images'],
  ['logo', 'logo'], ['ratings.imdb', 'ratings.imdb'], ['ratings.tmdb', 'ratings.tmdb'], ['trailerYt', 'trailer'],
  ['episodes', 'episodes'], ['genres', 'genres'], ['year', null], ['runtimeMin', null], ['imdb', null], ['tmdb', null],
];

function get(r: Partial<MetaRecord>, k: Key): unknown {
  if (k === 'ratings.imdb') return r.ratings ? r.ratings.imdb : undefined;
  if (k === 'ratings.tmdb') return r.ratings ? r.ratings.tmdb : undefined;
  return (r as Record<string, unknown>)[k];
}
const present = (v: unknown): boolean =>
  v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0) && !(typeof v === 'number' && isNaN(v));

/** The provider detail as a record layer. */
function providerLayer(p: MovieDetail | SeriesDetail): Partial<MetaRecord> {
  const r: Partial<MetaRecord> = {};
  if (p.plot) r.overview = p.plot;
  if (p.cast && p.cast.length) r.cast = p.cast.map((name) => ({ name }));
  if ('director' in p && p.director) r.director = [p.director];
  if (p.genres && p.genres.length) r.genres = p.genres;
  if (p.backdrops && p.backdrops[0]) r.backdrop = { host: 'provider', path: p.backdrops[0] } as ImageRef;
  if ('trailerYt' in p && p.trailerYt) r.trailerYt = p.trailerYt;
  if ('runtimeSec' in p && p.runtimeSec) r.runtimeMin = Math.round(p.runtimeSec / 60);
  if ('released' in p && p.released) { const y = /^(\d{4})/.exec(p.released); if (y) r.year = Number(y[1]); }
  if (p.tmdb) r.tmdb = p.tmdb;
  return r;
}

export function mergeMeta(provider: MovieDetail | SeriesDetail, records: readonly Partial<MetaRecord>[], policy: MergePolicy): MetaView {
  const named = policy.order.filter((n) => n !== 'provider');
  const layers: Layer[] = [];
  const recLayer = (i: number): Layer | undefined => {
    const r = records[i];
    if (!r) return undefined;
    return { name: named[i] || (r.id ? r.id.split(':')[0] as string : `record${i}`), r };
  };
  const prov: Layer = { name: 'provider', r: providerLayer(provider) };
  let ri = 0, sawProvider = false;
  for (const n of policy.order) {
    if (n === 'provider') { if (!sawProvider) { layers.push(prov); sawProvider = true; } continue; }
    const l = recLayer(ri++);
    if (l) layers.push(l);
  }
  for (; ri < records.length; ri++) { const l = recLayer(ri); if (l) layers.push(l); }
  if (!sawProvider) layers.push(prov);

  const out: Record<string, unknown> = {};
  const sources: Partial<Record<MetaField, string>> = {};
  const ratings: { imdb?: number; tmdb?: number } = {};
  let overviewFrom: Layer | undefined;
  for (const [k, field] of KEYS) {
    let pick: Layer | undefined;
    if (k === 'overview' && policy.preferProviderPlotWhenLang && present(prov.r.overview)) pick = prov;
    else for (const l of layers) if (present(get(l.r, k))) { pick = l; break; }
    if (!pick) continue;
    const v = get(pick.r, k);
    if (k === 'ratings.imdb') ratings.imdb = v as number;
    else if (k === 'ratings.tmdb') ratings.tmdb = v as number;
    else out[k] = v;
    if (k === 'overview') overviewFrom = pick;
    if (field && !sources[field]) sources[field] = pick.name;
  }
  if (ratings.imdb !== undefined || ratings.tmdb !== undefined) out.ratings = ratings;

  let id: MetaId | undefined;
  for (const l of layers) if (l.r.id) { id = l.r.id; break; }
  if (!id && provider.tmdb) id = tmdbId(provider.ref.kind === 'movie' ? 'movie' : 'series', provider.tmdb);
  if (!id && typeof out.imdb === 'string') id = `imdb:${out.imdb}`;
  out.id = id || 'imdb:';
  out.lang = overviewFrom && overviewFrom !== prov && overviewFrom.r.lang ? overviewFrom.r.lang
    : policy.preferProviderPlotWhenLang || (records[0] && records[0].lang) || '';
  out.sources = sources;
  return out as unknown as MetaView;
}
