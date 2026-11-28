// Normalizers for player_api.php JSON (DESIGN §2.1, R-data §3): Xtream mixes strings and numbers for the same field,
// uses "0" / "" / null for "absent", carries junk container extensions and separator channels. Everything here is
// defensive and allocation-light: one pass per row, no regex per field except the separator check on live names.
import { RowFlag, decodeBase64Utf8, extFromString, isSeparatorName, serverOffsetMin } from '@tuo/source-core';
import type {
  AccountInfo, Category, EpgProgram, Episode, ItemRef, LiveRow, MovieDetail, MovieRow, RemoteId, Season, SeriesDetail, SeriesRow,
} from '@tuo/source-core';

export type J = Record<string, unknown>;
/** category_id (string) → index into the Category[] handed to `sink.categories()`. */
export type CatIndex = Map<string, number>;

const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? v as J : {});

/** Number from a number or numeric string; 0, "0", "", null, NaN → undefined. */
export function num(v: unknown): number | undefined {
  if (typeof v !== 'number' && typeof v !== 'string') return undefined;
  const n = typeof v === 'number' ? v : v.trim() ? Number(v) : NaN;
  return n === n && isFinite(n) && n !== 0 ? n : undefined;
}
/** Like num() but keeps 0 (counters such as active_cons). */
const num0 = (v: unknown): number | undefined => (v === 0 || v === '0' ? 0 : num(v));
/** Trimmed string; "", "0", "null" → undefined. */
export function str(v: unknown): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).trim();
  return s && s !== '0' && s !== 'null' ? s : undefined;
}
/** Positive safe integer id, else a non-blank string id. */
export function ridOf(v: unknown): RemoteId | undefined {
  const n = num(v);
  return n !== undefined && n > 0 && Number.isSafeInteger(n) ? n : str(v);
}
const int = (v: unknown): number | undefined => { const n = num(v); return n !== undefined && n > 0 && Number.isSafeInteger(n) ? n : undefined; };
const put = (o: object, k: string, v: unknown): void => { if (v !== undefined) (o as J)[k] = v; };
const yearOf = (v: unknown): number | undefined => {
  const n = num(typeof v === 'string' ? v.slice(0, 4) : v);
  return n !== undefined && n >= 1870 && n <= 2100 ? Math.floor(n) : undefined;
};
/** 0-100 (rating × 10); `rating_5based` × 2 when `rating` is absent. */
const rating10 = (o: J): number | undefined => {
  const r = num(o.rating);
  const v = r !== undefined ? r : (num(o.rating_5based) || 0) * 2;
  return v > 0 && v <= 10 ? Math.round(v * 10) : undefined;
};
const name = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

export function categoriesOf(list: unknown): { cats: Category[]; index: CatIndex } {
  const cats: Category[] = [];
  const index: CatIndex = new Map();
  if (Array.isArray(list)) {
    for (const v of list) {
      const o = obj(v);
      const rid = str(o.category_id);
      if (rid === undefined || index.has(rid)) continue;
      index.set(rid, cats.length);
      cats.push({ rid, name: name(o.category_name), order: cats.length });
    }
  }
  return { cats, index };
}

/** Category indices of a row: `category_id` plus every `category_ids` entry, unknown ids dropped. */
export function catsOf(o: J, index: CatIndex): number[] {
  const out: number[] = [];
  const add = (v: unknown): void => {
    const s = str(v);
    const i = s === undefined ? undefined : index.get(s);
    if (i !== undefined && out.indexOf(i) < 0) out.push(i);
  };
  add(o.category_id);
  if (Array.isArray(o.category_ids)) for (const v of o.category_ids) add(v);
  return out;
}

/** True when the row names any category (`category_id` or a non-empty `category_ids`). */
export function hasCategory(o: J): boolean {
  return str(o.category_id) !== undefined || (Array.isArray(o.category_ids) && o.category_ids.some((v) => str(v) !== undefined));
}

/** True when the row belongs to category `rid` (used by the loop guard: a panel that ignores category_id). */
export function inCategory(o: J, rid: string): boolean {
  if (str(o.category_id) === rid) return true;
  return Array.isArray(o.category_ids) && o.category_ids.some((v) => str(v) === rid);
}

const adult = (o: J): number => (num(o.is_adult) === 1 ? RowFlag.adult : 0);

export function liveRow(o: J, index: CatIndex): LiveRow | undefined {
  const rid = ridOf(o.stream_id);
  if (rid === undefined) return undefined;
  const n = name(o.name);
  const row: LiveRow = { rid, name: n, cats: catsOf(o, index) };
  let flags = adult(o);
  if (isSeparatorName(n)) flags |= RowFlag.separator;
  if (o.stream_type === 'radio_streams') flags |= RowFlag.radio;
  if (num(o.tv_archive) === 1) {
    flags |= RowFlag.archive;
    const d = int(o.tv_archive_duration);
    if (d) row.archiveDays = d;
  }
  put(row, 'num', int(o.num));
  put(row, 'logo', str(o.stream_icon));
  put(row, 'epgId', str(o.epg_channel_id));
  if (flags) row.flags = flags;
  return row;
}

export function movieRow(o: J, index: CatIndex): MovieRow | undefined {
  const rid = ridOf(o.stream_id);
  if (rid === undefined) return undefined;
  const row: MovieRow = { rid, name: name(o.name), cats: catsOf(o, index), ext: extFromString(str(o.container_extension)) };
  put(row, 'poster', str(o.stream_icon));
  put(row, 'year', yearOf(o.year));
  put(row, 'rating10', rating10(o));
  put(row, 'tmdb', int(o.tmdb));
  put(row, 'added', int(o.added));
  const f = adult(o);
  if (f) row.flags = f;
  return row;
}

export function seriesRow(o: J, index: CatIndex): SeriesRow | undefined {
  const rid = ridOf(o.series_id);
  if (rid === undefined) return undefined;
  const row: SeriesRow = { rid, name: name(o.name), cats: catsOf(o, index) };
  put(row, 'cover', str(o.cover));
  put(row, 'year', yearOf(o.year) || yearOf(o.releaseDate) || yearOf(o.release_date));
  put(row, 'rating10', rating10(o));
  put(row, 'tmdb', int(o.tmdb));
  put(row, 'updated', int(o.last_modified));
  const f = adult(o);
  if (f) row.flags = f;
  return row;
}

// ── account ─────────────────────────────────────────────────────────────────

/** Bare player_api.php → AccountInfo; 'rejected' for auth != 1; undefined when it is not an Xtream answer. */
export function accountOf(j: unknown): AccountInfo | 'rejected' | undefined {
  const top = obj(j);
  if (!top.user_info || typeof top.user_info !== 'object') return undefined;
  const ui = obj(top.user_info), si = obj(top.server_info);
  if (num(ui.auth) !== 1) return 'rejected';
  const a: AccountInfo = {};
  const st = str(ui.status);
  put(a, 'status', st && st.toLowerCase());
  put(a, 'expiresAt', int(ui.exp_date));
  put(a, 'maxConnections', int(ui.max_connections));
  put(a, 'activeConnections', num0(ui.active_cons));
  if (Array.isArray(ui.allowed_output_formats)) a.outputs = ui.allowed_output_formats.map(String);
  put(a, 'serverTz', str(si.timezone));
  const now = int(si.timestamp_now);
  put(a, 'serverNow', now);
  if (now && typeof si.time_now === 'string') put(a, 'serverOffsetMin', serverOffsetMin(si.time_now, now));
  return a;
}

// ── detail ──────────────────────────────────────────────────────────────────

const list = (v: unknown): string[] | undefined => {
  const s = str(v);
  if (!s) return undefined;
  const out = s.split(',').map((x) => x.trim()).filter(Boolean);
  return out.length ? out : undefined;
};
const strs = (v: unknown): string[] | undefined => {
  const out: string[] = [];
  if (Array.isArray(v)) for (const x of v) { const s = str(x); if (s) out.push(s); } else { const s = str(v); if (s) out.push(s); }
  return out.length ? out : undefined;
};

export function movieDetail(ref: ItemRef, j: unknown): MovieDetail {
  const top = obj(j), info = obj(top.info), md = obj(top.movie_data);
  const d: MovieDetail = { ref };
  put(d, 'plot', str(info.plot) || str(info.description));
  put(d, 'cast', list(info.cast) || list(info.actors));
  put(d, 'director', str(info.director));
  put(d, 'genres', list(info.genre));
  const secs = int(info.duration_secs);
  const mins = int(info.runtime) || int(info.episode_run_time);
  put(d, 'runtimeSec', secs || (mins && mins * 60));
  put(d, 'backdrops', strs(info.backdrop_path));
  put(d, 'trailerYt', str(info.youtube_trailer));
  put(d, 'tmdb', int(info.tmdb_id));
  put(d, 'released', str(info.releasedate) || str(info.release_date));
  put(d, 'bitrateKbps', int(info.bitrate));
  const ext = str(md.container_extension);
  if (ext) d.containerExt = extFromString(ext);
  return d;
}

export function seriesDetail(ref: ItemRef, j: unknown): SeriesDetail {
  const top = obj(j), info = obj(top.info);
  const episodes: Episode[] = [];
  const eps = top.episodes;
  if (eps && typeof eps === 'object') {
    const groups = Array.isArray(eps) ? eps : Object.keys(eps).map((k) => (eps as J)[k]);
    for (const g of groups) {
      if (!Array.isArray(g)) continue;
      for (const v of g) {
        const o = obj(v), ei = obj(o.info);
        const rid = ridOf(o.id);
        if (rid === undefined) continue;
        const e: Episode = { rid, season: int(o.season) || 0, ep: int(o.episode_num) || 0, ext: extFromString(str(o.container_extension)) };
        put(e, 'title', str(o.title));
        put(e, 'durationSec', int(ei.duration_secs));
        put(e, 'airDate', str(ei.air_date) || str(ei.releasedate));
        put(e, 'still', str(ei.movie_image));
        put(e, 'plot', str(ei.plot));
        episodes.push(e);
      }
    }
  }
  episodes.sort((a, b) => a.season - b.season || a.ep - b.ep);
  const counts = new Map<number, number>();
  for (const e of episodes) counts.set(e.season, (counts.get(e.season) || 0) + 1);
  const seasons: Season[] = [];
  if (Array.isArray(top.seasons) && top.seasons.length) {
    for (const v of top.seasons) {
      const o = obj(v);
      const n = num0(o.season_number);
      if (n === undefined) continue;
      const s: Season = { n, count: counts.get(n) || int(o.episode_count) || 0 };
      put(s, 'name', str(o.name));
      put(s, 'cover', str(o.cover_big) || str(o.cover));
      put(s, 'airDate', str(o.air_date));
      seasons.push(s);
    }
  } else {
    // R-data §6: two thirds of the panels send an empty seasons[]; derive them from the episode keys.
    counts.forEach((count, n) => { seasons.push({ n, count }); });
  }
  seasons.sort((a, b) => a.n - b.n);
  const d: SeriesDetail = { ref, seasons, episodes };
  put(d, 'plot', str(info.plot));
  put(d, 'cast', list(info.cast));
  put(d, 'genres', list(info.genre));
  put(d, 'backdrops', strs(info.backdrop_path));
  put(d, 'tmdb', int(info.tmdb) || int(info.tmdb_id));
  return d;
}

// ── EPG ─────────────────────────────────────────────────────────────────────

const b64 = (v: unknown): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? (decodeBase64Utf8(s) ?? s) : '';
};

/**
 * get_short_epg / get_simple_data_table → EpgProgram[]. Titles and descriptions are base64; times come only from
 * start_timestamp / stop_timestamp (the local strings are in server time, R-data §7). `archivedOnly` keeps has_archive=1.
 */
export function programmesOf(j: unknown, ch: string, archivedOnly: boolean): EpgProgram[] {
  const l = obj(j).epg_listings;
  const out: EpgProgram[] = [];
  if (!Array.isArray(l)) return out;
  const c = ch.trim().toLowerCase();
  for (const v of l) {
    const o = obj(v);
    if (archivedOnly && num(o.has_archive) !== 1) continue;
    const start = int(o.start_timestamp), stop = int(o.stop_timestamp);
    if (!start || !stop || stop <= start) continue;
    const p: EpgProgram = { ch: c, start, stop, title: b64(o.title) };
    const desc = b64(o.description);
    if (desc) p.desc = desc;
    out.push(p);
  }
  return out;
}
