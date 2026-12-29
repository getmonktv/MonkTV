/// <reference types="node" />
// Mock Jellyfin server: Node only, deterministic synthetic data, the few endpoints @monktv/sources uses for Jellyfin. It follows
// the server source (v12.4): the token is read from `Authorization: MediaBrowser … Token="…"` or `?ApiKey=`, never from
// `api_key`; a sign-in revokes the user's older tokens of the same DeviceId; image GETs need no token.
//   import { start } from './server.ts';  const jf = await start({ movies: 1200 });  …  await jf.close();
//   node tests/jellyfin-mock/server.ts [port]     GET /__stats answers the counters.
// With `emby` it answers as an Emby server does (4.10, checked against a real one): no product name, the older paths, the
// token in links as `api_key`, years only when asked, disc folders told by their container.
// `options` can be changed while it runs (see DEFAULTS).
import { createServer } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';

export const USER = 'mock user',
  PASSWORD = 'p"ä,ss=1';
const USER_ID = '00000000000000000000000000000001';

/** A film or a series as the server lists it. */
export interface JellyfinItem {
  Id: string;
  Name: string;
  Type: string;
  MediaType?: string;
  VideoType?: string;
  LocationType: string;
  ProductionYear: number;
  CommunityRating: number;
  DateCreated: string;
  DateLastMediaAdded?: string;
  Container?: string;
  ProviderIds: Record<string, string>;
  ImageTags: Record<string, string>;
  OfficialRating?: string;
}
/** What `onPage` may change while the mock runs. */
export interface JellyfinState {
  movies: JellyfinItem[];
  series: JellyfinItem[];
}
export type PageKind = 'movies' | 'series' | 'episodes';
export interface JellyfinOptions {
  port: number;
  /** An Emby server. */
  emby: boolean;
  /** Sub-path of the server ('/jellyfin'). */
  base: string;
  movies: number;
  series: number;
  /** Answers CORS headers and preflights. */
  cors: boolean;
  /** Delay of every API answer (ms). */
  delayMs: number;
  /** An account without a password also signs in with ''. */
  emptyPassword: boolean;
  /** Every library request answers 401, like a revoked token. */
  revoked: boolean;
  /** A library without items. */
  empty: boolean;
  /** The server ignores StartIndex. */
  ignoreStart: boolean;
  /** Largest page the server gives (0: what was asked). */
  maxPage: number;
  /** Total to answer instead of the real one. */
  total: ((startIndex: number, kind: PageKind) => number) | undefined;
  /** Before a page is cut: can change `state`. */
  onPage: ((startIndex: number, kind: PageKind, state: JellyfinState) => void) | undefined;
  /** Status to answer instead of the page. */
  failPage: ((startIndex: number, kind: PageKind) => number | undefined) | undefined;
  /** Media file for the streams; without one a 64 KiB pattern is sent. */
  file: string | undefined;
}
const DEFAULTS: JellyfinOptions = {
  port: 0,
  /** An Emby server. */
  emby: false,
  /** Sub-path of the server ('/jellyfin'). */
  base: '',
  movies: 120,
  series: 6,
  /** Answers CORS headers and preflights. */
  cors: true,
  /** Delay of every API answer (ms). */
  delayMs: 0,
  /** An account without a password also signs in with ''. */
  emptyPassword: false,
  /** Every library request answers 401, like a revoked token. */
  revoked: false,
  /** A library without items. */
  empty: false,
  /** The server ignores StartIndex. */
  ignoreStart: false,
  /** Largest page the server gives (0: what was asked). */
  maxPage: 0,
  /** (startIndex, kind) => total to answer instead of the real one. */
  total: undefined,
  /** (startIndex, kind) => void, before a page is cut: can change `state`. */
  onPage: undefined,
  /** (startIndex, kind) => status to answer instead of the page. */
  failPage: undefined,
  /** Media file for the streams; without one a 64 KiB pattern is sent. */
  file: undefined,
};

const id = (prefix: string, n: number): string => prefix + n.toString(16).padStart(32 - prefix.length, '0');
export const movieId = (n: number): string => id('a', n);
export const seriesId = (n: number): string => id('b', n);
export const episodeId = (s: number, n: number): string => id('c', s * 1000 + n);
const iso = (n: number): string => new Date(Date.UTC(2024, 0, 1) + n * 60_000).toISOString().replace('Z', '0000Z');

/** Film n. Fixed oddities: 3 no provider ids, 4 a comma-list container, 5 an unknown one, 6 none, 7 a DVD folder,
 *  8 a Blu-ray folder, 9 rated XXX, 10 no image, 11 a virtual item, 14 a media source whose id is not the item's.
 *  Every 7th after 20 has two versions. */
function movie(n: number): JellyfinItem {
  const m: JellyfinItem = {
    Id: movieId(n),
    Name: `Mock Film ${n}`,
    Type: 'Movie',
    MediaType: 'Video',
    VideoType: 'VideoFile',
    LocationType: 'FileSystem',
    ProductionYear: 1950 + (n % 70),
    CommunityRating: 5 + (n % 5),
    DateCreated: iso(n),
    Container: n % 2 ? 'mkv' : 'mp4',
    ProviderIds: { Tmdb: String(100000 + n), Imdb: `tt${1000000 + n}` },
    ImageTags: { Primary: `tag${n}` },
    OfficialRating: 'PG',
  };
  if (n === 3) m.ProviderIds = {};
  if (n === 4) m.Container = 'mov,mp4,m4a,3gp,3g2,mj2';
  if (n === 5) m.Container = 'wtv';
  if (n === 6) delete m.Container;
  if (n === 7) m.VideoType = 'Dvd';
  if (n === 8) m.VideoType = 'BluRay';
  if (n === 9) m.OfficialRating = 'XXX';
  if (n === 10) m.ImageTags = {};
  if (n === 11) m.LocationType = 'Virtual';
  return m;
}
const serie = (n: number): JellyfinItem => ({
  Id: seriesId(n),
  Name: `Mock Series ${n}`,
  Type: 'Series',
  LocationType: 'FileSystem',
  ProductionYear: 2000 + n,
  CommunityRating: 8.25,
  DateCreated: iso(n),
  DateLastMediaAdded: iso(n + 1000),
  ProviderIds: n === 2 ? {} : { Tmdb: String(5000 + n), Imdb: `tt${7000 + n}` },
  ImageTags: { Primary: `stag${n}` },
});
/** Season 0 (2 specials), season 1 (3, the last one missing), season 2 (a DVD folder, an mkv); series 1 has 450 in season 1. */
function episodes(s: number): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const add = (season: number, ep: number, more: Record<string, unknown> = {}) =>
    out.push({
      Id: episodeId(s, out.length + 1),
      Name: `S${season}E${ep}`,
      Type: 'Episode',
      ParentIndexNumber: season,
      IndexNumber: ep,
      VideoType: 'VideoFile',
      LocationType: 'FileSystem',
      Container: ep % 2 ? 'mkv' : 'mp4',
      RunTimeTicks: 25_200_000_000,
      PremiereDate: '2020-02-03T00:00:00.0000000Z',
      Overview: `Plot ${season}.${ep}`,
      ImageTags: { Primary: `e${out.length}` },
      ...more,
    });
  const n = s === 1 ? 450 : 3;
  for (let i = 1; i <= n; i++) add(1, i, i === n && s !== 1 ? { LocationType: 'Virtual', Container: undefined } : {});
  add(2, 1, { VideoType: 'Dvd', Container: undefined });
  add(2, 2, { Container: 'avi' });
  add(0, 1);
  add(0, 2);
  return out;
}

export interface JellyfinStats {
  signIn: number;
  signInRejected: number;
  me: number;
  views: number;
  items: number;
  item: number;
  seasons: number;
  episodes: number;
  image: number;
  stream: number;
  subtitle: number;
  preflight: number;
  unauthorized: number;
  legacyToken: number;
  unknown: number;
  transcode: number;
  apiConcurrent: number;
  maxApiConcurrent: number;
}
export interface JellyfinMock {
  url: string;
  /** Can be changed while it runs. */
  options: JellyfinOptions;
  stats: JellyfinStats;
  /** Every request, without its query values. */
  requests: string[];
  /** Transcode URLs asked (there must be none). */
  transcodeUrls: string[];
  state: JellyfinState;
  /** Forgets every token, like an administrator who signs all devices out. */
  revokeAll(): void;
  close(): Promise<void>;
}

export async function start(options: Partial<JellyfinOptions> = {}): Promise<JellyfinMock> {
  const o: JellyfinOptions = Object.assign({}, DEFAULTS, options);
  const stats: JellyfinStats = {
    signIn: 0,
    signInRejected: 0,
    me: 0,
    views: 0,
    items: 0,
    item: 0,
    seasons: 0,
    episodes: 0,
    image: 0,
    stream: 0,
    subtitle: 0,
    preflight: 0,
    unauthorized: 0,
    legacyToken: 0,
    unknown: 0,
    transcode: 0,
    apiConcurrent: 0,
    maxApiConcurrent: 0,
  };
  /** Every request, without its query values; transcode URLs are listed on their own. */
  const requests: string[] = [],
    transcodeUrls: string[] = [];
  const state: JellyfinState = {
    movies: Array.from({ length: o.movies }, (_, i) => movie(i + 1)),
    series: Array.from({ length: o.series }, (_, i) => serie(i + 1)),
  };
  const tokens = new Map<string | null, string | undefined>(); // token → device id
  let issued = 0;
  const pattern = Buffer.alloc(65_536, 'mock');

  const parts = (h: string | undefined): Record<string, string | undefined> =>
    Object.fromEntries(
      Array.from((h ?? '').matchAll(/(\w+)="([^"]*)"/g), (m) => [m[1], decodeURIComponent(m[2] ?? '')]),
    );
  const tokenOf = (req: IncomingMessage, q: URLSearchParams): string | null => {
    if (o.emby && q.has('api_key')) return q.get('api_key');
    if (q.has('api_key') || req.headers['x-emby-token'] || req.headers['x-mediabrowser-token']) stats.legacyToken++;
    const h = req.headers.authorization;
    return (h && /^MediaBrowser /i.test(h) && parts(h).Token) || (o.emby ? null : q.get('ApiKey'));
  };
  /** Only the untouched original file may be asked for (a subtitle file is not the video). */
  const transcodes = (path: string, q: URLSearchParams): boolean =>
    (!/\/Subtitles\//.test(path) &&
      /\.(m3u8|mpd)$|\/(hls\d?|live|master|main)\b|PlaybackInfo|\/stream\.|\/universal/i.test(path)) ||
    (/\/stream$/.test(path) &&
      (q.get('static') !== 'true' ||
        Array.from(q.keys()).some((k) => !['static', 'mediaSourceId', o.emby ? 'api_key' : 'ApiKey'].includes(k))));

  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://mock');
    const q = u.searchParams;
    const cors = o.cors ? { 'Access-Control-Allow-Origin': '*' } : {};
    const json = (status: number, body?: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...cors });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (u.pathname === '/__stats') return json(200, { ...stats, requests, transcodeUrls });
    requests.push(`${req.method} ${u.pathname}`);
    if (req.method === 'OPTIONS') {
      stats.preflight++;
      if (!o.cors) return json(405);
      res.writeHead(204, {
        ...cors,
        'Access-Control-Allow-Methods': req.headers['access-control-request-method'] ?? 'GET',
        'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '*',
      });
      return res.end();
    }
    if (o.base && !u.pathname.startsWith(`${o.base}/`)) {
      stats.unknown++;
      return json(404);
    }
    const path = u.pathname.slice(o.base.length);
    if (transcodes(path, q)) {
      stats.transcode++;
      transcodeUrls.push(path);
      return json(400);
    }

    let m = /^\/Items\/([0-9a-f]+)\/Images\/(Primary|Backdrop)(\/\d+)?$/.exec(path);
    if (m) {
      stats.image++;
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', ...cors });
      return res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"><rect width="2" height="3" fill="#456"/></svg>',
      );
    }
    m = /^\/Videos\/([0-9a-f]+)\/stream$/.exec(path);
    if (m) {
      stats.stream++;
      if (!tokens.has(tokenOf(req, q))) {
        stats.unauthorized++;
        return json(401);
      }
      const size = o.file ? statSync(o.file).size : pattern.length;
      const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      const from = r ? Number(r[1]) : 0,
        to = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
      if (from >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}`, ...cors });
        return res.end();
      }
      res.writeHead(r ? 206 : 200, {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': to - from + 1,
        ...(r ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}),
        ...cors,
      });
      if (req.method === 'HEAD') return res.end();
      if (o.file)
        return createReadStream(o.file, { start: from, end: to })
          .on('error', () => res.destroy())
          .pipe(res);
      return res.end(pattern.subarray(from, to + 1));
    }
    // The external subtitle file every film has (MediaStreams index 2), as SubRip or as WebVTT.
    m = /^\/Videos\/([0-9a-f]+)\/([0-9a-f]+)\/Subtitles\/(\d+)\/0\/Stream\.(srt|vtt)$/.exec(path);
    if (m) {
      stats.subtitle++;
      if (!tokens.has(tokenOf(req, q))) {
        stats.unauthorized++;
        return json(401);
      }
      if (m[3] !== '2') return json(404);
      const cues = [
        ['00:00:00', '00:01:00', 'Sottotitolo di prova'],
        ['00:01:00', '00:02:00', 'Secondo sottotitolo'],
      ];
      const srt = m[4] === 'srt';
      res.writeHead(200, { 'Content-Type': srt ? 'application/x-subrip' : 'text/vtt; charset=utf-8', ...cors });
      return res.end(
        (srt ? '' : 'WEBVTT\n\n') +
          cues
            .map(
              ([a, b, text], i) =>
                `${srt ? `${i + 1}\n` : ''}${a}${srt ? ',' : '.'}000 --> ${b}${srt ? ',' : '.'}000\n${text}\n`,
            )
            .join('\n'),
      );
    }

    stats.maxApiConcurrent = Math.max(stats.maxApiConcurrent, ++stats.apiConcurrent);
    let counted = true;
    res.on('close', () => {
      if (counted) {
        counted = false;
        stats.apiConcurrent--;
      }
    });
    if (o.delayMs)
      await new Promise<void>((r) => {
        setTimeout(r, o.delayMs);
      });

    // Public, before any sign-in: what a client asks first (Jellyfin 10.10 answers it without a token).
    if (path === '/System/Info/Public' && req.method === 'GET')
      return json(200, {
        Id: 'mockserver',
        ...(o.emby
          ? { ServerName: 'Mock Emby', Version: '4.10.3.0', LocalAddresses: [], RemoteAddresses: [] }
          : { ServerName: 'Mock JF', ProductName: 'Jellyfin Server', Version: '10.10.0', LocalAddress: '' }),
      });
    if (path === '/Users/AuthenticateByName' && req.method === 'POST') {
      let body = '';
      for await (const c of req) body += String(c);
      const h = parts(req.headers.authorization);
      if (
        !/^MediaBrowser /.test(req.headers.authorization ?? '') ||
        !h.DeviceId ||
        !h.Client ||
        !h.Device ||
        !h.Version
      )
        return json(400);
      const b: { Username?: string; Pw?: string } = JSON.parse(body);
      if (b.Username !== USER || !(b.Pw === PASSWORD || (o.emptyPassword && b.Pw === ''))) {
        stats.signInRejected++;
        return json(401);
      }
      stats.signIn++;
      for (const [t, d] of Array.from(tokens)) if (d === h.DeviceId) tokens.delete(t);
      const token = createHash('md5').update(`mock token ${++issued}`).digest('hex');
      tokens.set(token, h.DeviceId);
      return json(200, { User: { Id: USER_ID, Name: USER }, AccessToken: token, ServerId: 'mockserver' });
    }
    if (req.method !== 'GET') {
      stats.unknown++;
      return json(405);
    }
    if (o.revoked || !tokens.has(tokenOf(req, q))) {
      stats.unauthorized++;
      return json(401);
    }
    if (path === '/Users/Me') {
      stats.me++;
      return json(200, { Id: USER_ID, Name: USER });
    }
    if (path === (o.emby ? `/Users/${USER_ID}/Views` : '/UserViews')) {
      stats.views++;
      const items = [
        ['1', 'Films', 'movies'],
        ['2', 'Shows', 'tvshows'],
        ['3', 'Music', 'music'],
        ['4', 'Mixed', undefined],
      ].map(([n, Name, CollectionType]) => ({
        Id: id('f', Number(n)),
        Name,
        ...(CollectionType ? { CollectionType } : {}),
        Type: 'CollectionFolder',
      }));
      return json(200, { Items: items, TotalRecordCount: items.length, StartIndex: 0 });
    }
    const page = (all: readonly unknown[], kind: PageKind): void => {
      const start = Number(q.get('StartIndex') ?? 0);
      const bad = o.failPage && o.failPage(start, kind);
      if (bad) return json(bad);
      const asked = Number(q.get('Limit') ?? all.length);
      const limit = o.maxPage ? Math.min(o.maxPage, asked) : asked;
      const from = o.ignoreStart ? 0 : start;
      const total = o.total ? o.total(start, kind) : all.length;
      return json(200, { Items: all.slice(from, from + limit), TotalRecordCount: total, StartIndex: start });
    };
    if (path === '/Items') {
      stats.items++;
      const type = q.get('IncludeItemTypes');
      if (
        q.get('Recursive') !== 'true' ||
        q.get('SortBy') !== 'DateCreated,SortName' ||
        q.get('SortOrder') !== 'Ascending'
      )
        return json(400);
      const kind = type === 'Movie' ? 'movies' : type === 'Series' ? 'series' : undefined;
      if (!kind) return json(400);
      if (o.onPage) o.onPage(Number(q.get('StartIndex') ?? 0), kind, state);
      // Films and series are in their own libraries; the mixed library repeats film 1 and series 1.
      const own = id('f', kind === 'movies' ? 1 : 2),
        mixed = id('f', 4);
      const parent = q.get('ParentId');
      const all = o.empty ? [] : parent === own ? state[kind] : parent === mixed ? state[kind].slice(0, 1) : [];
      if (!o.emby) return page(all, kind);
      const years = (q.get('Fields') ?? '').split(',').includes('ProductionYear');
      const asEmby = all.map(({ VideoType, ProductionYear, ...x }) => ({
        ...x,
        ...(years ? { ProductionYear } : {}),
        ...(VideoType === 'Dvd' || VideoType === 'BluRay' ? { Container: VideoType.toLowerCase() } : {}),
      }));
      return page(asEmby, kind);
    }
    m = (o.emby ? /^\/Users\/0+1\/Items\/([0-9a-f]+)$/ : /^\/Items\/([0-9a-f]+)$/).exec(path);
    if (m) {
      stats.item++;
      const want = m[1];
      const film = state.movies.find((x) => x.Id === want);
      const item = film ?? state.series.find((x) => x.Id === want);
      if (!item) return json(404);
      return json(200, {
        ...item,
        Overview: `Plot of ${item.Name}`,
        Genres: ['Drama', 'Comedy'],
        BackdropImageTags: ['bd0', 'bd1'],
        People: [
          { Name: 'Actor One', Type: 'Actor' },
          { Name: 'Director One', Type: 'Director' },
          { Name: 'Actor Two', Type: 'Actor' },
        ],
        ...(film
          ? {
              RunTimeTicks: 72_000_000_000,
              PremiereDate: '1999-05-06T00:00:00.0000000Z',
              MediaSources: [
                {
                  Id: film.Id === movieId(14) ? id('d', 14) : film.Id,
                  Container: film.Container?.includes(',') ? 'mp4' : film.Container,
                  Bitrate: 8_000_000,
                  VideoType: film.VideoType,
                  MediaStreams: [
                    { Type: 'Video', Index: 0, Codec: 'h264', Height: 1080 },
                    { Type: 'Audio', Index: 1, Codec: 'aac', Language: 'eng' },
                    {
                      Type: 'Subtitle',
                      Index: 2,
                      IsExternal: true,
                      IsTextSubtitleStream: true,
                      Codec: 'srt',
                      Language: 'ita',
                      DisplayTitle: 'Italiano',
                    },
                    // Inside the file: the player lists it itself, never as a file of the server.
                    {
                      Type: 'Subtitle',
                      Index: 3,
                      IsExternal: false,
                      IsTextSubtitleStream: true,
                      Codec: 'subrip',
                      Language: 'eng',
                      DisplayTitle: 'English',
                    },
                  ],
                },
                { Id: id('d', 1), Container: 'avi', Bitrate: 1_000_000 },
              ],
            }
          : {}),
      });
    }
    m = /^\/Shows\/([0-9a-f]+)\/(Seasons|Episodes)$/.exec(path);
    const show = m?.[1];
    const index = show ? state.series.findIndex((x) => x.Id === show) : -1;
    if (m && index >= 0) {
      if (m[2] === 'Seasons') {
        stats.seasons++;
        const items = (
          [
            [0, 'Specials'],
            [1, 'Season 1'],
            [2, 'Season 2'],
          ] as const
        ).map(([n, Name]) => ({
          Id: id('e', index * 10 + n),
          Name,
          IndexNumber: n,
          ImageTags: { Primary: `season${n}` },
        }));
        return json(200, { Items: items, TotalRecordCount: items.length, StartIndex: 0 });
      }
      stats.episodes++;
      return page(episodes(index + 1), 'episodes');
    }
    stats.unknown++;
    return json(404);
  });
  await new Promise<void>((ok, bad) => {
    server.once('error', bad);
    server.listen(o.port, '127.0.0.1', ok);
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${o.base}`;
  return {
    url,
    options: o,
    stats,
    requests,
    transcodeUrls,
    state,
    /** Forgets every token, like an administrator who signs all devices out. */
    revokeAll: () => tokens.clear(),
    close: () =>
      new Promise<void>((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const jf = await start({ port: Number(process.argv[2] ?? 8097) });
  console.log(`mock Jellyfin: ${jf.url} (user "${USER}")`);
}
