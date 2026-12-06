// Ministra/Stalker portal responses (load.php?type=..&action=..). Channels and movies are the first rows of
// the same catalog. Pages hold 14 items. Two series shapes: (a) classic VOD items with is_series=1 and a
// `series` array of episode numbers; (b) type=series with movie_id/season_id drill-down.
import type { Catalog } from './catalog.ts';
import { mix, token } from './prng.ts';

export const STALKER_MAC = '00:1A:79:12:34:56';
export const PAGE = 14;
export const AUTH_FAILED = 'Authorization failed.';

export function stalkerToken(cat: Pick<Catalog, 'seed'>) {
  return token(mix(cat.seed, 51, 0), 32).toUpperCase();
}

function page<T>(items: T[], p: string | null) {
  const n = Math.max(1, Number(p) || 1);
  return {
    js: {
      total_items: items.length,
      max_page_items: PAGE,
      selected_item: 0,
      cur_page: n,
      data: items.slice((n - 1) * PAGE, n * PAGE),
    },
  };
}

function channels(cat: Catalog, base: string) {
  const out = [];
  const n = Math.min(cat.S.stalkerChannels, cat.S.live);
  for (let i = 0; i < n; i++) {
    const row = cat.liveRow(i);
    if (cat.live.isSep[i]) continue;
    const xui = i % 3 === 0;
    out.push({
      id: String(row.stream_id),
      name: row.name,
      number: String(row.num),
      logo: row.stream_icon,
      tv_genre_id: String(row.category_id ?? '0'),
      xmltv_id: row.epg_channel_id ?? '',
      archive: row.tv_archive,
      censored: 0,
      use_http_tmp_link: xui ? '0' : '1',
      cmd: xui
        ? `ffmpeg ${base}/play/live.php?mac=${STALKER_MAC}&stream=${row.stream_id}&extension=ts&play_token=${token(mix(cat.seed, 52, i), 10)}`
        : `ffmpeg http://localhost/ch/${row.stream_id}_`,
    });
  }
  return out;
}

function movies(cat: Catalog) {
  const out = [];
  const n = Math.min(cat.S.stalkerChannels, cat.vod.unique);
  for (let j = 0; j < n; j++) {
    const row = cat.vodRow(j, 0);
    out.push({
      id: String(row.stream_id),
      name: row.name,
      o_name: row.title,
      year: row.year,
      category_id: String(row.category_id),
      screenshot_uri: row.stream_icon,
      cmd: `/media/${row.stream_id}.${row.container_extension}`,
      is_series: 0,
      rating_imdb: row.rating,
      tmdb_id: String(row.tmdb),
    });
  }
  // shape (a): series inside the VOD list
  for (let s = 0; s < Math.min(10, cat.series.count); s++) {
    const n2 = cat.series.epCount[s];
    if (!n2) continue;
    const row = cat.seriesRow(s);
    out.push({
      id: `s${row.series_id}`,
      name: row.name,
      category_id: 'series',
      is_series: 1,
      series: Array.from({ length: Math.min(n2, 30) }, (_, k) => k + 1),
      cmd: `/media/series/${row.series_id}.mkv`,
      screenshot_uri: row.cover,
    });
  }
  return out;
}

/**
 * One load.php request. q: URLSearchParams; h: {authorization, cookie}; o: {base, profileStatus}.
 * Returns {json} or {text} (the 'Authorization failed.' body is plain text with status 200).
 */
export function stalkerApi(
  cat: Catalog,
  q: Pick<URLSearchParams, 'get'>,
  h: { authorization?: string; cookie?: string },
  o: { base?: string; profileStatus?: number } = {},
) {
  const type = q.get('type') ?? '',
    action = q.get('action') ?? '';
  const base = o.base ?? cat.base;
  const tok = stalkerToken(cat);
  const mac = /(?:^|;\s*)mac=([^;]+)/.exec(h.cookie ?? '')?.[1];
  const macOk = mac && decodeURIComponent(mac).toUpperCase() === STALKER_MAC;
  if (type === 'stb' && action === 'handshake') {
    if (!macOk) return { text: AUTH_FAILED };
    return { json: { js: { token: tok, random: token(mix(cat.seed, 53, 0), 40) } } };
  }
  if (!macOk || (h.authorization ?? '') !== `Bearer ${tok}`) return { text: AUTH_FAILED };
  if (type === 'stb' && action === 'get_profile') {
    const st = Number(o.profileStatus ?? 0);
    return {
      json: {
        js: {
          id: '1',
          name: 'stb-1',
          mac: STALKER_MAC,
          status: st,
          blocked: st === 2 ? '1' : '0',
          expire_billing_date: '2027-03-01 00:00:00',
          tariff_plan_id: '1',
          play_in_preview_by_ok: null,
          msg: st === 1 ? 'Account not active' : '',
          fname: '',
          phone: '',
          ls: '',
          watchdog_timeout: 120,
        },
      },
    };
  }
  if (type === 'account_info' && action === 'get_main_info')
    return { json: { js: { mac: STALKER_MAC, phone: '2027-03-01', fname: 'synthetic' } } };
  if (type === 'itv' && action === 'get_genres') {
    return {
      json: {
        js: [
          { id: '*', title: 'All', alias: 'All' },
          ...cat.live.catNames.slice(0, 20).map((n, c) => ({ id: String(c + 1), title: n, alias: n })),
        ],
      },
    };
  }
  if (type === 'itv' && (action === 'get_ordered_list' || action === 'get_all_channels')) {
    const g = q.get('genre');
    const all = channels(cat, base);
    const list = !g || g === '*' ? all : all.filter((c) => c.tv_genre_id === g);
    return { json: action === 'get_all_channels' ? { js: { data: list } } : page(list, q.get('p')) };
  }
  if ((type === 'itv' || type === 'vod') && action === 'create_link') {
    const cmd = decodeURIComponent(q.get('cmd') ?? '');
    const m = /(?:\/ch\/(\d+)_|stream=(\d+)|\/media\/(?:series\/)?([\w]+)\.(\w+))/.exec(cmd);
    const id = m?.[1] ?? m?.[2] ?? m?.[3] ?? '0';
    const ext = m?.[4] ?? 'ts';
    const series = q.get('series');
    const path =
      type === 'itv'
        ? `live/stbuser/stbpass/${id}.ts`
        : `movie/stbuser/stbpass/${id}${series ? `-${series}` : ''}.${ext}`;
    return {
      json: {
        js: {
          id,
          cmd: `ffmpeg ${base}/${path}?play_token=${token(mix(cat.seed, 54, Number(id) || 0), 12)}`,
          streamer_id: 0,
          load: 0,
          error: '',
        },
      },
    };
  }
  if (type === 'vod' && action === 'get_categories') {
    return {
      json: {
        js: [
          { id: '*', title: 'All', alias: '*' },
          ...cat.vod.catNames.slice(0, 20).map((n, c) => ({ id: String(c + 1), title: n, alias: n })),
          { id: 'series', title: 'Serie', alias: 'series' },
        ],
      },
    };
  }
  if (type === 'vod' && action === 'get_ordered_list') {
    const c = q.get('category');
    const all = movies(cat);
    return { json: page(!c || c === '*' ? all : all.filter((m) => m.category_id === c), q.get('p')) };
  }
  // shape (b): type=series drill-down (movie_id → seasons → episodes)
  if (type === 'series' && action === 'get_categories')
    return { json: { js: cat.series.catNames.slice(0, 10).map((n, c) => ({ id: String(c + 1), title: n })) } };
  if (type === 'series' && action === 'get_ordered_list') {
    const movieId = q.get('movie_id'),
      seasonId = q.get('season_id');
    const list = [];
    if (!movieId) {
      for (let s = 0; s < Math.min(40, cat.series.count); s++) {
        const r = cat.seriesRow(s);
        list.push({
          id: String(r.series_id),
          name: r.name,
          category_id: r.category_id,
          screenshot_uri: r.cover,
          is_series: 1,
        });
      }
    } else {
      const s = cat.ids.seriesIndex(Number(movieId));
      if (s >= 0 && (!seasonId || seasonId === '0')) {
        for (let k = 1; k <= cat.series.seasons[s]!; k++)
          list.push({ id: `${movieId}:${k}`, name: `Stagione ${k}`, is_season: 1, season_number: k });
      } else if (s >= 0) {
        const want = Number(String(seasonId).split(':').pop());
        for (let e = 0; e < cat.series.epCount[s]!; e++) {
          const { season, ep } = cat.episodeAt(s, e);
          if (season !== want) continue;
          const id = cat.ids.episodeId(s, e);
          list.push({
            id: String(id),
            name: `Episodio ${ep}`,
            series_number: ep,
            is_episode: 1,
            cmd: `/media/series/${id}.${cat.episodeExt(s, e)}`,
          });
        }
      }
    }
    return { json: page(list, q.get('p')) };
  }
  return { json: { js: [] } };
}
