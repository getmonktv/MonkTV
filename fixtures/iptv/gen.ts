#!/usr/bin/env node
// Synthetic IPTV fixture generator. Deterministic for a given seed; nothing comes from a real
// provider. `generate({seed, scale})` returns lazy writers (each file is a generator of string chunks) plus
// the route functions the mock server uses. CLI:
//   node fixtures/iptv/gen.ts --seed 1 --scale small|user|huge --out fixtures/iptv/out/<scale>
import { createHash } from 'node:crypto';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildCatalog, type Catalog, SCALES, type ScaleName } from './lib/catalog.ts';
import { type AuthCtx, playerApi, authResponse, categories, streams, vodInfo, seriesInfo } from './lib/xtream.ts';
import { m3u, m3uCounts, type M3uOptions } from './lib/m3u.ts';
import { xmltv, xmltvCounts, channelTable, shortEpg, simpleDataTable } from './lib/epg.ts';
import { stalkerApi, stalkerToken, STALKER_MAC, AUTH_FAILED } from './lib/stalker.ts';
import { tmdb, cinemeta, mdblist, TMDB_KEY, imdbMovie, imdbSeries } from './lib/meta.ts';
import { ANCHOR } from './lib/time.ts';

export { SCALES, ANCHOR, STALKER_MAC, TMDB_KEY, AUTH_FAILED };
export const DEFAULT_CREDS = Object.freeze({ user: 'u1', pass: 'p@ss/1' });

const one = (v: unknown) =>
  function* () {
    yield typeof v === 'string' ? v : JSON.stringify(v);
  };
type Query = Pick<URLSearchParams, 'get'>;
const qp = (o: Record<string, string | number | undefined>): Query => ({
  get: (k) => (o[k] === undefined ? null : String(o[k])),
});
/** One fixture file: its bytes as a lazy generator of string chunks. */
interface FixtureFile {
  path: string;
  type: string;
  chunks: () => Iterable<string>;
  gzip?: boolean;
}

export function generate(
  o: {
    seed?: number;
    scale?: ScaleName;
    adult?: boolean;
    base?: string;
    anchor?: number;
    user?: string;
    pass?: string;
  } = {},
) {
  const seed = o.seed ?? 1,
    scale = o.scale ?? 'small';
  const base = o.base ?? 'http://localhost:4100';
  const anchor = o.anchor ?? ANCHOR;
  const creds = { user: o.user ?? DEFAULT_CREDS.user, pass: o.pass ?? DEFAULT_CREDS.pass };
  const cat = buildCatalog({ seed, scale, adult: !!o.adult, base, anchor });
  let adultCat;
  const adult = () => (adultCat ??= buildCatalog({ seed, scale, adult: true, base, anchor }));
  const authCtx = { ...creds, now: anchor, host: new URL(base).hostname, port: new URL(base).port || '80' };

  const files: FixtureFile[] = [];
  const add = (path: string, type: string, chunks: () => Iterable<string>, extra: { gzip?: boolean } = {}) =>
    files.push({ path, type, chunks, ...extra });
  const J = 'application/json';

  // Xtream player_api
  add('player_api/auth.json', J, one(authResponse(cat, authCtx)));
  add('player_api/auth-expired.json', J, one(authResponse(cat, { ...authCtx, status: 'Expired' })));
  add('player_api/auth-banned.json', J, one(authResponse(cat, { ...authCtx, status: 'Banned' })));
  add('player_api/auth-0.json', J, one(authResponse(cat, { ...authCtx, auth: 0 })));
  add('player_api/auth-outputs-empty.json', J, one(authResponse(cat, { ...authCtx, outputs: 'empty' })));
  add(
    'player_api/auth-outputs-lying.json',
    J,
    one(authResponse(cat, { ...authCtx, outputs: 'lying', maxConnections: 1 })),
  );
  for (const [k, a] of [
    ['live', 'get_live_categories'],
    ['movie', 'get_vod_categories'],
    ['series', 'get_series_categories'],
  ] as const)
    add(`player_api/${a}.json`, J, one(categories(cat, k)));
  add('player_api/get_live_streams.json', J, () => streams(cat, 'live'));
  add('player_api/get_vod_streams.json', J, () => streams(cat, 'movie'));
  add('player_api/get_series.json', J, () => streams(cat, 'series'));
  const samples = sampleIds(cat);
  for (const id of samples.vod) add(`player_api/get_vod_info/${id}.json`, J, () => one(vodInfo(cat, id))());
  for (const id of samples.series) add(`player_api/get_series_info/${id}.json`, J, () => one(seriesInfo(cat, id))());
  for (const id of samples.epg) add(`player_api/get_short_epg/${id}.json`, J, () => one(shortEpg(cat, id, anchor))());
  for (const id of samples.archive)
    add(`player_api/get_simple_data_table/${id}.json`, J, () => one(simpleDataTable(cat, id, anchor))());
  add('player_api/adult/get_live_categories.json', J, () => one(categories(adult(), 'live'))());
  add('player_api/adult/get_vod_categories.json', J, () => one(categories(adult(), 'movie'))());
  add('player_api/adult/get_live_streams.json', J, () => streams(adult(), 'live'));
  add('player_api/adult/get_vod_streams.json', J, () => streams(adult(), 'movie'));

  // get.php (m3u_plus) and inputs
  const M = 'audio/x-mpegurl';
  add('get.php/m3u_plus.m3u', M, () => m3u(cat, { base, ...creds }));
  if (scale !== 'huge')
    add('get.php/m3u_plus-bom-crlf.m3u', M, () => m3u(cat, { base, ...creds, bomCrlf: true, header: 'tvg' }));
  add('inputs.json', J, one(inputs(base, creds)));

  // XMLTV
  const X = 'application/xml';
  add('xmltv/xmltv.xml', X, () => xmltv(cat));
  add('xmltv/xmltv.xml.gz', 'application/gzip', () => xmltv(cat), { gzip: true });
  const dstCh = [0, 1, 2].map((k) => k);
  add('xmltv/xmltv-dst-oct.xml', X, () =>
    xmltv(buildCatalog({ seed, scale: 'small', base, anchor: Date.UTC(2026, 9, 25, 1) / 1000 }), {
      days: [-3, 4],
      channels: dstCh,
    }),
  );
  add('xmltv/xmltv-dst-mar.xml', X, () =>
    xmltv(buildCatalog({ seed, scale: 'small', base, anchor: Date.UTC(2027, 2, 28, 1) / 1000 }), {
      days: [-3, 4],
      channels: dstCh,
    }),
  );

  // Stalker
  const st =
    (
      q: Record<string, string | number>,
      h: { cookie?: string; authorization?: string } = {},
      so: { profileStatus?: number } = {},
    ) =>
    () => {
      const r = stalkerApi(cat, qp(q), h, { base, ...so });
      return one(r.json ?? r.text)();
    };
  const auth = {
    cookie: `mac=${encodeURIComponent(STALKER_MAC)}; stb_lang=en; timezone=Europe%2FRome`,
    authorization: `Bearer ${stalkerToken(cat)}`,
  };
  add('stalker/handshake.json', J, st({ type: 'stb', action: 'handshake' }, { cookie: auth.cookie }));
  for (const s of [0, 1, 2])
    add(`stalker/get_profile-${s}.json`, J, st({ type: 'stb', action: 'get_profile' }, auth, { profileStatus: s }));
  add('stalker/itv-get_genres.json', J, st({ type: 'itv', action: 'get_genres' }, auth));
  add(
    'stalker/itv-get_ordered_list-p1.json',
    J,
    st({ type: 'itv', action: 'get_ordered_list', genre: '*', p: 1 }, auth),
  );
  add(
    'stalker/itv-get_ordered_list-p2.json',
    J,
    st({ type: 'itv', action: 'get_ordered_list', genre: '*', p: 2 }, auth),
  );
  add(
    'stalker/itv-create_link-ch.json',
    J,
    st({ type: 'itv', action: 'create_link', cmd: `ffmpeg http://localhost/ch/${cat.ids.liveId(1)}_` }, auth),
  );
  add('stalker/vod-get_ordered_list-p1.json', J, st({ type: 'vod', action: 'get_ordered_list', p: 1 }, auth));
  add(
    'stalker/vod-series-shape-a.json',
    J,
    st({ type: 'vod', action: 'get_ordered_list', category: 'series', p: 1 }, auth),
  );
  add('stalker/series-shape-b-seasons.json', J, st({ type: 'series', action: 'get_ordered_list', movie_id: 1 }, auth));
  add(
    'stalker/series-shape-b-episodes.json',
    J,
    st({ type: 'series', action: 'get_ordered_list', movie_id: 1, season_id: '1:1' }, auth),
  );
  add(
    'stalker/vod-create_link.json',
    J,
    st({ type: 'vod', action: 'create_link', cmd: `/media/${cat.ids.vodId(0)}.mp4` }, auth),
  );
  add('stalker/auth-failed.txt', 'text/plain', st({ type: 'itv', action: 'get_genres' }, { cookie: auth.cookie }));

  // Metadata subset
  const mt = (path: string, q: Record<string, string | number>) => () =>
    one(tmdb(cat, path, qp({ api_key: TMDB_KEY, ...q })).json)();
  for (const w of samples.works)
    add(
      `meta/tmdb/movie/${cat.tmdbOfWork(w)}.json`,
      J,
      mt(`movie/${cat.tmdbOfWork(w)}`, { language: 'it-IT', append_to_response: 'credits,images,external_ids,videos' }),
    );
  for (const s of [0, 1, 3])
    add(
      `meta/tmdb/tv/${cat.tmdbOfSeries(s)}.json`,
      J,
      mt(`tv/${cat.tmdbOfSeries(s)}`, { language: 'it-IT', append_to_response: 'credits,images,external_ids,videos' }),
    );
  add('meta/tmdb/search-movie.json', J, mt('search/movie', { query: cat.titleOf(0).title, year: cat.titleOf(0).year }));
  for (const w of samples.works)
    add(`meta/cinemeta/movie/${imdbMovie(w)}.json`, J, () =>
      one(cinemeta(cat, `meta/movie/${imdbMovie(w)}.json`).json)(),
    );
  add(`meta/cinemeta/series/${imdbSeries(0)}.json`, J, () =>
    one(cinemeta(cat, `meta/series/${imdbSeries(0)}.json`).json)(),
  );

  return {
    seed,
    scale,
    base,
    anchor,
    creds,
    catalog: cat,
    files,
    samples,
    adultCatalog: adult,
    playerApi: (params: Query, ctx?: Partial<AuthCtx> & { adult?: boolean }) =>
      playerApi(ctx?.adult ? adult() : cat, params, { ...authCtx, ...ctx }),
    m3u: (mo: M3uOptions & { adult?: boolean } = {}) => m3u(mo.adult ? adult() : cat, { base, ...creds, ...mo }),
    xmltv: (xo: Parameters<typeof xmltv>[1] = {}) => xmltv(cat, xo),
    stalker: (q: Query, h: Parameters<typeof stalkerApi>[2], so: { profileStatus?: number } = {}) =>
      stalkerApi(cat, q, h, { base, ...so }),
    tmdb: (path: string, q: Query) => tmdb(cat, path, q),
    cinemeta: (path: string) => cinemeta(cat, path),
    mdblist: (path: string, q: Query) => mdblist(cat, path, q),
    counts: () => counts(cat),
    /** sha256 over sorted (path, sha256(file)) pairs of every non-gzip file (gzip bytes depend on the zlib build). */
    digest() {
      const per = new Map<string, string>();
      for (const f of files) {
        if (f.gzip) continue;
        const h = createHash('sha256');
        for (const c of f.chunks()) h.update(c);
        per.set(f.path, h.digest('hex'));
      }
      return combine(per);
    },
    async write(outDir: string) {
      const t0 = performance.now();
      const out: { path: string; bytes: number }[] = [];
      const per = new Map<string, string>();
      for (const f of files) {
        const p = join(outDir, f.path);
        mkdirSync(dirname(p), { recursive: true });
        const ws = createWriteStream(p);
        const h = f.gzip ? null : createHash('sha256');
        const tap = function* () {
          for (const c of f.chunks()) {
            h?.update(c);
            yield c;
          }
        };
        if (f.gzip) await pipeline(Readable.from(tap()), createGzip({ level: 6 }), ws);
        else await pipeline(Readable.from(tap()), ws);
        if (h) per.set(f.path, h.digest('hex'));
        out.push({ path: f.path, bytes: ws.bytesWritten });
      }
      const manifest = {
        seed,
        scale,
        anchor,
        generatedBy: 'fixtures/iptv/gen.ts',
        counts: counts(cat),
        files: out,
        digest: combine(per),
      };
      const mp = join(outDir, 'manifest.json');
      await pipeline(Readable.from([JSON.stringify(manifest, null, 2)]), createWriteStream(mp));
      return {
        ms: Math.round(performance.now() - t0),
        bytes: out.reduce((a, f) => a + f.bytes, 0),
        files: out.length + 1,
        manifest,
      };
    },
  };
}

function combine(per: Map<string, string>) {
  const h = createHash('sha256');
  for (const k of [...per.keys()].sort()) h.update(`${k}\0${per.get(k)}\n`);
  return h.digest('hex');
}

function sampleIds(cat: Catalog) {
  const V = cat.vod,
    L = cat.live,
    SR = cat.series;
  const find = (n: number, pred: (k: number) => boolean) => {
    for (let k = 0; k < n; k++) if (pred(k)) return k;
    return -1;
  };
  const vodJ = [
    0,
    1,
    find(V.unique, (j) => V.tm[j] === 0 && j % 3 === 0),
    find(V.unique, (j) => V.tm[j] === 2),
    find(V.unique, (j) => V.tag[j] === 2),
  ].filter((j) => j >= 0);
  const ch = channelTable(cat);
  const withProg = find(L.count, (i) => L.epgIdx[i]! >= 0 && ch.hasProg(ch.ofEpg(L.epgIdx[i]!)));
  const noEpg = find(L.count, (i) => L.epgIdx[i]! < 0 && !L.isSep[i]);
  const arch = [...L.archRows].sort((a, b) => a - b)[0] ?? -1;
  const emptySeries = find(SR.count, (s) => SR.epCount[s] === 0);
  return {
    vod: [...new Set(vodJ)].map((j) => cat.ids.vodId(j)),
    series: [...new Set([0, 1, 2, 3, 5, emptySeries].filter((s) => s >= 0 && s < SR.count))].map((s) =>
      cat.ids.seriesId(s),
    ),
    epg: [withProg, noEpg, arch].filter((i) => i >= 0).map((i) => cat.ids.liveId(i)),
    archive: arch >= 0 ? [cat.ids.liveId(arch)] : [],
    works: [0, 1, 2, 17].filter((w) => w < V.works),
  };
}

/** Add-source inputs: Xtream get.php forms, the Stalker get.php export (conjunction) and a stray mac=. */
function inputs(base: string, { user, pass }: { user: string; pass: string }) {
  const u = user,
    p = pass; // raw in the query: '@' and '/' are legal there and URLSearchParams decodes them exactly
  const host = new URL(base).host;
  return [
    { kind: 'xtream-get', url: `${base}/get.php?username=${u}&password=${p}&type=m3u_plus&output=ts` },
    {
      kind: 'xtream-get-encoded',
      url: `${base}/get.php?username=${encodeURIComponent(u)}&password=${encodeURIComponent(p)}&type=m3u_plus&output=mpegts`,
    },
    {
      kind: 'xtream-get-amp',
      url: `${base}/get.php?username=${u}&amp;password=${p}&amp;type=m3u_plus&amp;output=m3u8`,
    },
    { kind: 'xtream-get-subpath', url: `${base}/panel/get.php?username=${u}&password=${p}&type=m3u_plus` },
    { kind: 'xtream-player-api', url: `${base}/player_api.php?username=${u}&password=${p}` },
    { kind: 'xtream-triplet', text: `${base}\n${u}\n${p}` },
    { kind: 'xtream-prefix', text: `xtream://${host}?username=${u}&password=${p}` },
    { kind: 'xtream-stream-url', url: `${base}/live/${encodeURIComponent(u)}/${encodeURIComponent(p)}/10001.ts` },
    {
      kind: 'xtream-base64',
      text: Buffer.from(`${base}/get.php?username=${u}&password=${p}&type=m3u_plus`).toString('base64'),
    },
    {
      kind: 'stalker-get-export',
      url: `${base}/get.php?username=${STALKER_MAC}&password=live.php?mac=${STALKER_MAC}&stream=10001&extension=ts&type=m3u_plus`,
    },
    { kind: 'stalker-play-live', url: `${base}/play/live.php?mac=${STALKER_MAC}&stream=10001&extension=ts` },
    { kind: 'stalker-portal', url: `${base}/stalker_portal/c/`, fields: { mac: STALKER_MAC } },
    {
      kind: 'xtream-get-stray-mac',
      url: `${base}/get.php?username=${u}&password=${p}&type=m3u_plus&output=ts&mac=00:1A:79:AA:BB:CC`,
    },
    { kind: 'plain-m3u', url: `${base}/lists/plain.m3u` },
    { kind: 'plain-m3u-bom-crlf', url: `${base}/lists/bom-crlf.m3u` },
  ];
}

function counts(cat: Catalog) {
  const L = cat.live,
    V = cat.vod,
    SR = cat.series;
  let seps = 0,
    nullCat = 0,
    epgRows = 0;
  const epg = new Set<number>();
  for (let i = 0; i < cat.S.live; i++) {
    if (L.isSep[i]) seps++;
    if (L.catOf[i]! < 0) nullCat++;
    if (L.epgIdx[i]! >= 0) {
      epgRows++;
      epg.add(L.epgIdx[i]!);
    }
  }
  const tmdbIds = new Set<number>();
  let tagged = 0;
  for (let j = 0; j < V.unique; j++)
    if (V.tm[j] === 1 || V.tm[j] === 2) {
      tagged++;
      tmdbIds.add(V.tm[j]! === 2 ? -1 - j : V.work[j]!);
    }
  return {
    live: {
      rows: L.count,
      categories: L.catNames.length,
      separators: seps,
      nullCategory: nullCat,
      epgRows,
      epgIds: epg.size,
      archive: L.archRows.size,
    },
    vod: {
      rows: V.rows + V.adultRows,
      unique: V.unique + V.adultRows,
      categories: V.catNames.length,
      works: V.works,
      tmdbTagged: tagged,
      tmdbShare: tagged / V.unique,
    },
    series: {
      rows: SR.count,
      categories: SR.catNames.length,
      episodes: SR.episodes,
      maxEpisodes: Math.max(...SR.epCount),
    },
    m3u: m3uCounts(cat),
    xmltv: xmltvCounts(cat),
  };
}

// ---------- CLI ----------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = (k: string, d: string) => {
    const i = args.indexOf(`--${k}`);
    return (i >= 0 ? args[i + 1] : undefined) ?? d;
  };
  const scale = arg('scale', 'small');
  const isScale = (x: string): x is ScaleName => x in SCALES;
  if (!isScale(scale)) throw new Error(`--scale: ${Object.keys(SCALES).join(', ')}`);
  const seed = Number(arg('seed', '1'));
  const here = dirname(fileURLToPath(import.meta.url));
  const out = resolve(arg('out', join(here, 'out', scale)));
  const fx = generate({ seed, scale, adult: args.includes('--adult') });
  const r = await fx.write(out);
  console.log(
    JSON.stringify(
      { scale, seed, out, ms: r.ms, files: r.files, mb: +(r.bytes / 1048576).toFixed(1), counts: r.manifest.counts },
      null,
      1,
    ),
  );
}
