// Xtream Codes player_api.php shapes: the bare auth response, categories, bulk lists (streamed),
// get_vod_info and get_series_info. Field types mix strings and numbers as real panels do.
import { rng, mix, SALT, token } from './prng.ts';
import { type Catalog, plot, people } from './catalog.ts';
import { localString } from './time.ts';
import * as W from './words.ts';
import { shortEpg, simpleDataTable } from './epg.ts';

/** The panel's account and server as player_api.php reports them, and the mock's toggles (playerApi). */
export interface AuthCtx {
  user: string;
  pass: string;
  now: number;
  auth?: number;
  status?: string;
  /** 'empty': no output formats; 'lying': m3u8 only. */
  outputs?: string;
  maxConnections?: number;
  activeCons?: number;
  host?: string;
  port?: string | number;
  httpsPort?: string | number;
  protocol?: string;
  /** player_api ignores category_id. */
  ignorecat?: boolean;
  /** Comma-separated kinds whose lists come back empty (live, movie or vod, series). */
  empty?: string;
}
type Kind = 'live' | 'movie' | 'series';

/** Bare player_api.php. */
export function authResponse(cat: Catalog, ctx: AuthCtx) {
  if (ctx.auth === 0) return { user_info: { auth: 0 } };
  const outputs = ctx.outputs === 'empty' ? [] : ctx.outputs === 'lying' ? ['m3u8'] : ['m3u8', 'ts'];
  return {
    user_info: {
      username: ctx.user,
      password: ctx.pass,
      message: '',
      auth: 1,
      status: ctx.status ?? 'Active',
      exp_date: ctx.status === 'Expired' ? String(ctx.now - 86400 * 3) : String(ctx.now + 86400 * 120),
      is_trial: '0',
      active_cons: String(ctx.activeCons ?? 0),
      created_at: '1600000000',
      max_connections: String(ctx.maxConnections ?? 3),
      allowed_output_formats: outputs,
    },
    server_info: {
      xui: true,
      version: '1.5.12',
      revision: 2,
      url: ctx.host ?? 'localhost',
      port: String(ctx.port ?? 4100),
      https_port: String(ctx.httpsPort ?? 4543),
      server_protocol: ctx.protocol ?? 'http',
      rtmp_port: '8880',
      timestamp_now: ctx.now,
      time_now: localString(ctx.now),
      timezone: 'Europe/Rome',
    },
  };
}

export function categories(cat: Catalog, kind: Kind) {
  const names = kind === 'live' ? cat.live.catNames : kind === 'movie' ? cat.vod.catNames : cat.series.catNames;
  return names.map((n, c) => ({ category_id: String(c + 1), category_name: n, parent_id: 0 }));
}

/**
 * Bulk list as string chunks. `categoryId` filters (string compare after normalization); null = all.
 * Adult fixture rows come last. `limit` truncates the row count (used by the huge scale's capped views).
 */
export function* streams(cat: Catalog, kind: Kind, { categoryId = null as string | null } = {}) {
  const want = categoryId == null || categoryId === '' ? null : Number(categoryId);
  let buf = '[';
  let first = true;
  const emit = (row: object) => {
    buf += (first ? '' : ',') + JSON.stringify(row);
    first = false;
  };
  if (kind === 'live') {
    const L = cat.live;
    for (let i = 0; i < L.count; i++) {
      if (want !== null) {
        const c = i < cat.S.live ? L.catOf[i]! + 1 : L.catNames.length - (i % 2);
        if (c !== want) continue;
      }
      emit(cat.liveRow(i));
      if (buf.length > 65536) {
        yield buf;
        buf = '';
      }
    }
  } else if (kind === 'movie') {
    const V = cat.vod;
    for (let j = 0; j < V.unique; j++) {
      if (want !== null) {
        const cs = cat.vodCats(j);
        const k = cs.indexOf(want - 1);
        if (k >= 0) emit(cat.vodRow(j, k));
      } else for (let k = 0; k < V.mult[j]!; k++) emit(cat.vodRow(j, k));
      if (buf.length > 65536) {
        yield buf;
        buf = '';
      }
    }
    for (let j = V.unique; j < V.unique + V.adultRows; j++) {
      const row = cat.vodRow(j, 0);
      if (want === null || row.category_id === want) emit(row);
    }
  } else {
    const SR = cat.series;
    for (let s = 0; s < SR.count; s++) {
      if (want !== null) {
        const row = cat.seriesRow(s);
        if (row.category_id !== String(want)) continue;
        emit(row);
      } else emit(cat.seriesRow(s));
      if (buf.length > 65536) {
        yield buf;
        buf = '';
      }
    }
  }
  yield buf + ']';
}

const hms = (sec: number) =>
  [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');

function ffVideo(h: number, attachedPic: boolean) {
  if (attachedPic)
    return {
      index: 0,
      codec_name: 'png',
      codec_long_name: 'PNG (Portable Network Graphics) image',
      codec_type: 'video',
      width: 600,
      height: 900,
      pix_fmt: 'rgb24',
      disposition: { default: 0, attached_pic: 1 },
      tags: { mimetype: 'image/png', filename: 'cover.png' },
    };
  const hd = h % 3 !== 0;
  return {
    index: 0,
    codec_name: h % 11 === 0 ? 'hevc' : 'h264',
    profile: 'High',
    codec_type: 'video',
    width: hd ? 1920 : 1280,
    height: hd ? 1080 : 720,
    pix_fmt: 'yuv420p',
    r_frame_rate: '25/1',
    avg_frame_rate: '25/1',
    disposition: { default: 1, attached_pic: 0 },
    tags: { BPS: String(2000000 + (h % 6000000)), DURATION: '00:44:12.000000000' },
  };
}
function ffAudio(h: number) {
  return {
    index: 1,
    codec_name: h % 4 === 0 ? 'ac3' : 'aac',
    codec_type: 'audio',
    sample_rate: '48000',
    channels: h % 4 === 0 ? 6 : 2,
    channel_layout: h % 4 === 0 ? '5.1(side)' : 'stereo',
    disposition: { default: 1 },
    tags: { language: h % 2 ? 'ita' : 'und' },
  };
}

export function vodInfo(cat: Catalog, vodId: string | number | null) {
  const j = cat.ids.vodIndex(Number(vodId));
  if (j < 0) return { info: [], movie_data: [] };
  const row = cat.vodRow(j, 0);
  const h = mix(cat.seed, SALT.vod, j);
  const secs = 3600 + (h % 5400);
  const movie_data = {
    stream_id: row.stream_id,
    name: row.name,
    title: row.title,
    year: row.year,
    added: row.added,
    category_id: String(row.category_id),
    category_ids: row.category_ids,
    container_extension: row.container_extension,
    custom_sid: row.custom_sid,
    direct_source: '',
  };
  if (j < cat.vod.unique && cat.vod.tm[j] === 0 && j % 3 === 0) {
    // sports-event style: no tmdb, empty name
    return {
      info: { name: '', description: plot(h, 8), duration_secs: secs, duration: hms(secs), tmdb_id: '' },
      movie_data,
    };
  }
  const people4 = people(h, 4).join(', ');
  return {
    info: {
      kinopoisk_url: '',
      tmdb_id: row.tmdb === '0' ? '' : String(row.tmdb),
      name: row.title,
      o_name: row.title,
      cover_big: row.stream_icon,
      movie_image: row.stream_icon,
      releasedate: `${row.year}-05-1${h % 10}`,
      episode_run_time: '',
      youtube_trailer: row.trailer,
      director: people(h + 1, 1)[0],
      actors: people4,
      cast: people4,
      description: plot(h, 40),
      plot: plot(h, 40),
      age: '',
      mpaa_rating: '',
      rating_count_kinopoisk: 0,
      country: 'English',
      genre: `${W.GENRES[h % 8]}, ${W.GENRES[(h >>> 3) % 8]}`,
      backdrop_path: [cat.icon(h + 3, 'backdrop')],
      duration_secs: secs,
      duration: hms(secs),
      bitrate: row.container_extension === 'mkv' && row.name.includes('4K') ? 19200 : 4400,
      // ffprobe's view of the file, as panels send it: a 4K name is a 4K HEVC file with 5.1 audio.
      video: row.name.includes('4K')
        ? { ...ffVideo(h, false), codec_name: 'hevc', width: 3840, height: 2160, color_transfer: 'smpte2084' }
        : ffVideo(h, false),
      audio: row.name.includes('4K') ? { ...ffAudio(h), codec_name: 'eac3', channels: 6 } : ffAudio(h),
      rating: row.rating,
      runtime: String(Math.round(secs / 60)),
      status: 'Released',
    },
    movie_data,
  };
}

export function seriesInfo(cat: Catalog, seriesId: string | number | null) {
  const s = cat.ids.seriesIndex(Number(seriesId));
  if (s < 0) return { seasons: [], info: [], episodes: [] };
  const row = cat.seriesRow(s);
  const n = cat.series.epCount[s]!;
  const seasonsN = cat.series.seasons[s]!;
  const h0 = mix(cat.seed, SALT.series, s);
  const { year } = cat.seriesName(s);
  const episodes: Record<string, ReturnType<typeof entry>[]> = {};
  function entry(e: number) {
    const { season, ep } = cat.episodeAt(s, e);
    const h = mix(cat.seed, SALT.episode, cat.series.epStart[s]! + e);
    const r = rng(cat.seed, SALT.episode, cat.series.epStart[s]! + e);
    const epTitle = `${W.TITLE_W[h % W.TITLE_W.length]} ${W.TITLE_C[(h >>> 4) % W.TITLE_C.length]}`;
    const title =
      s % 2
        ? `${row.name} ${season}x${String(ep).padStart(2, '0')} ${epTitle}`
        : `${row.name.replace(/ \(.*\)$/, '')} (${year}) - S${String(season).padStart(2, '0')}E${String(ep).padStart(2, '0')} - ${epTitle}`;
    const secs = 1500 + (h % 2400);
    const rich = e % 10 === 0;
    const info = {
      duration_secs: secs,
      duration: hms(secs),
      bitrate: 1800 + (h % 4000),
      video: ffVideo(h, s % 4 === 1 && e === 0),
      audio: ffAudio(h),
    };
    if (rich)
      Object.assign(info, {
        air_date: `${year}-0${1 + (e % 9)}-1${e % 10}`,
        rating: r.int(50, 90) / 10,
        movie_image: `https://image.tmdb.org/t/p/w185/${token(h, 24)}.jpg`,
        plot: plot(h, 20),
        id: typeof row.tmdb === 'number' ? row.tmdb : Number(row.tmdb) || 0,
      });
    if (e % 37 === 5) Object.assign(info, { page: 1, results: [], total_pages: 0, total_results: 0 });
    return {
      id: String(cat.ids.episodeId(s, e)),
      episode_num: e % 3 ? ep : String(ep),
      title,
      container_extension: cat.episodeExt(s, e),
      info,
      custom_sid: '',
      added: String(1600000000 + (h % 190000000)),
      season,
      direct_source: '',
    };
  }
  for (let e = 0; e < n; e++) {
    const ep = entry(e);
    (episodes[String(ep.season)] ??= []).push(ep);
  }
  const seasons =
    s % 3 !== 0
      ? []
      : Array.from({ length: seasonsN }, (_, k) => ({
          air_date: `${year + k}-09-01`,
          episode_count: (episodes[String(k + 1)] ?? []).length,
          id: 900000 + s * 30 + k,
          name: `Stagione ${k + 1}`,
          overview: k === 0 && s % 2 ? `https://image.tmdb.org/t/p/w500/${token(h0 + k, 20)}.jpg` : plot(h0 + k, 12),
          season_number: k + 1,
          vote_average: 0,
          cover: `https://image.tmdb.org/t/p/w300/${token(h0 + k, 18)}.jpg`,
          cover_big: `https://image.tmdb.org/t/p/w500/${token(h0 + k, 18)}.jpg`,
          cover_tmdb: `https://image.tmdb.org/t/p/w300/${token(h0 + k, 18)}.jpg`,
        }));
  const { num, series_id, category_ids, ...info } = row;
  return { seasons, info: { ...info, category_id: row.category_id, category_ids }, episodes: n ? episodes : [] };
}

/** Route one player_api.php request. Returns {json} (object) or {chunks} (string iterable). */
export function playerApi(cat: Catalog, params: Pick<URLSearchParams, 'get'>, ctx: AuthCtx) {
  const action = params.get('action') ?? '';
  const empty = new Set(
    String(ctx.empty ?? '')
      .split(',')
      .filter(Boolean),
  );
  const cid = ctx.ignorecat ? null : params.get('category_id');
  switch (action) {
    case '':
      return { json: authResponse(cat, ctx) };
    case 'get_live_categories':
      return { json: categories(cat, 'live') };
    case 'get_vod_categories':
      return { json: categories(cat, 'movie') };
    case 'get_series_categories':
      return { json: categories(cat, 'series') };
    case 'get_live_streams':
      return empty.has('live') ? { json: [] } : { chunks: streams(cat, 'live', { categoryId: cid }) };
    case 'get_vod_streams':
      return empty.has('movie') || empty.has('vod')
        ? { json: [] }
        : { chunks: streams(cat, 'movie', { categoryId: cid }) };
    case 'get_series':
      return empty.has('series') ? { json: [] } : { chunks: streams(cat, 'series', { categoryId: cid }) };
    case 'get_vod_info':
      return { json: vodInfo(cat, params.get('vod_id')) };
    case 'get_series_info':
      return { json: seriesInfo(cat, params.get('series_id')) };
    case 'get_short_epg':
      return { json: shortEpg(cat, Number(params.get('stream_id')), ctx.now, params.get('limit')) };
    case 'get_simple_data_table':
      return { json: simpleDataTable(cat, Number(params.get('stream_id')), ctx.now) };
    default:
      return { json: [] };
  }
}
