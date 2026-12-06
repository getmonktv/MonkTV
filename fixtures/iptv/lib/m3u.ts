// M3U_plus export of the same catalog (what get.php?type=m3u_plus returns). Live uses mostly the short
// /U/P/ID form (as the real panel does) and sometimes /live/U/P/ID.ts; movies /movie/U/P/ID.ext; episodes
// /series/U/P/EPISODE_ID.ext. Extra entries at the end carry the attribute zoo: tvg-shift, tvg-rec,
// timeshift=, tvg-chno, catchup*, #EXTVLCOPT, #KODIPROP, url|User-Agent= and plain non-Xtream URLs.
import type { Catalog } from './catalog.ts';
import { mix } from './prng.ts';

const q = (s: unknown) => String(s ?? '').replace(/"/g, "'");
const enc = encodeURIComponent;

export interface M3uOptions {
  base?: string;
  user?: string;
  pass?: string;
  /** A byte-order mark and CRLF line ends. */
  bomCrlf?: boolean;
  header?: 'bare' | 'tvg';
  output?: 'ts' | 'm3u8';
}

/** The catalog's credentials are put into URLs path-encoded, so 'p@ss/1' becomes 'p%40ss%2F1'. */
export function* m3u(cat: Catalog, o: M3uOptions = {}) {
  const base = o.base ?? cat.base;
  const U = enc(o.user ?? 'u1'),
    P = enc(o.pass ?? 'p@ss/1');
  const nl = o.bomCrlf ? '\r\n' : '\n';
  const lim = cat.S.m3u;
  // Query values stay raw ('@' and '/' are legal in a query and URLSearchParams decodes them exactly).
  const epg = `${base}/xmltv.php?username=${o.user ?? 'u1'}&password=${o.pass ?? 'p@ss/1'}`;
  let buf =
    (o.bomCrlf ? '\uFEFF' : '') + (o.header === 'tvg' ? `#EXTM3U url-tvg="${epg}" x-tvg-url="${epg}"` : '#EXTM3U') + nl;
  const flush = function* () {
    if (buf.length > 65536) {
      yield buf;
      buf = '';
    }
  };

  // Live (same order as the API list, i.e. `num`).
  const L = cat.live;
  const nLive = Math.min(L.count, lim.live);
  for (let i = 0; i < nLive; i++) {
    const row = cat.liveRow(i);
    const g = row.category_id == null ? '' : L.catNames[Number(row.category_id) - 1];
    let attrs = `tvg-id="${q(row.epg_channel_id)}" tvg-name="${q(row.name)}" tvg-logo="${q(row.stream_icon)}" group-title="${q(g)}"`;
    if (row.tv_archive) attrs += ` catchup="xc" catchup-days="${row.tv_archive_duration}"`;
    const out = o.output ?? 'ts';
    const url =
      mix(cat.seed, 77, i) % 5 === 0
        ? `${base}/live/${U}/${P}/${row.stream_id}.${out}`
        : `${base}/${U}/${P}/${row.stream_id}`;
    buf += `#EXTINF:-1 ${attrs},${row.name}${nl}${url}${nl}`;
    yield* flush();
  }
  // Movies: one entry per unique stream; group-title is one of its categories.
  const V = cat.vod;
  const nVod = Math.min(V.unique, lim.vod);
  for (let j = 0; j < nVod; j++) {
    const k = V.mult[j]! > 1 ? mix(cat.seed, 78, j) % V.mult[j]! : 0;
    const row = cat.vodRow(j, k);
    buf += `#EXTINF:-1 tvg-id="" tvg-name="${q(row.name)}" tvg-logo="${q(row.stream_icon)}" group-title="${q(V.catNames[row.category_id - 1])}",${row.name}${nl}${base}/movie/${U}/${P}/${row.stream_id}.${row.container_extension}${nl}`;
    yield* flush();
  }
  // Episodes: 'Series Name S01 E01' titles, the episode id in the URL.
  const SR = cat.series;
  for (let s = 0; s < SR.count; s++) {
    const n = SR.epCount[s];
    if (!n) continue;
    const row = cat.seriesRow(s);
    const g = row.category_id == null ? '' : SR.catNames[Number(row.category_id) - 1];
    for (let e = 0; e < n; e++) {
      const { season, ep } = cat.episodeAt(s, e);
      const t = `${row.name} S${String(season).padStart(2, '0')} E${String(ep).padStart(2, '0')}`;
      buf += `#EXTINF:-1 tvg-id="" tvg-name="${q(t)}" tvg-logo="${q(row.cover)}" group-title="${q(g)}",${t}${nl}${base}/series/${U}/${P}/${cat.ids.episodeId(s, e)}.${cat.episodeExt(s, e)}${nl}`;
      yield* flush();
    }
  }
  // Attribute zoo (not in the API catalog; plain URLs on the mock's /media route).
  buf +=
    [
      `#EXTINF:-1 tvg-id="zoo.shift" tvg-name="Zoo Shift" tvg-shift="-2" tvg-chno="901" group-title="Zoo",Zoo Shift`,
      `${base}/media/live.ts`,
      `#EXTINF:-1 tvg-id="zoo.rec" tvg-rec="3" timeshift="2" tvg-chno="902" group-title="Zoo",Zoo Rec`,
      `${base}/media/live.ts`,
      `#EXTINF:-1 tvg-id="zoo.catchup" catchup="default" catchup-days="5" catchup-source="${base}/media/catchup.ts?utc={utc}&lutc={lutc}" group-title="Zoo",Zoo Catchup`,
      `${base}/media/live.ts`,
      `#EXTINF:-1 tvg-id="zoo.append" catchup="append" catchup-days="1" catchup-source="?start={utc}&end={utcend}" group-title="Zoo",Zoo Append`,
      `${base}/media/hls/index.m3u8`,
      `#EXTINF:-1 tvg-id="zoo.vlc" group-title="Zoo",Zoo VLC Opts`,
      '#EXTVLCOPT:http-user-agent=TuoFixture/1.0',
      '#EXTVLCOPT:http-referrer=http://referrer.example.invalid/',
      `${base}/media/live.ts`,
      `#EXTINF:-1 tvg-id="zoo.kodi" group-title="Zoo",Zoo Kodi`,
      '#KODIPROP:inputstream.adaptive.manifest_type=hls',
      `${base}/media/hls/index.m3u8`,
      `#EXTINF:-1 tvg-id="zoo.pipe" group-title="Zoo",Zoo Pipe Headers`,
      `${base}/media/live.ts|User-Agent=TuoFixture%2F1.0&Referer=http://referrer.example.invalid/`,
      `#EXTINF:-1 tvg-id="zoo.plain" tvg-logo="" group-title="Zoo",Zoo Plain MP4`,
      `${base}/media/movie.mp4`,
      `#EXTINF:-1 group-title="Zoo",Zoo UDP`,
      'udp://@239.1.1.1:1234',
      `#EXTINF:-1 group-title="Zoo",Zoo RTMP`,
      'rtmp://rtmp.example.invalid/live/zoo',
    ].join(nl) + nl;
  yield buf;
}

/** Entry counts of the m3u for a catalog (without rendering). */
export function m3uCounts(cat: Catalog) {
  const live = Math.min(cat.live.count, cat.S.m3u.live),
    vod = Math.min(cat.vod.unique, cat.S.m3u.vod);
  const episodes = cat.series.episodes;
  return {
    live,
    vod,
    episodes,
    zoo: 10,
    entries: live + vod + episodes + 10,
    episodeShare: episodes / (live + vod + episodes + 10),
  };
}
