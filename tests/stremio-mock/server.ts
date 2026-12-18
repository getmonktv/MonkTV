/// <reference types="node" />
// Mock of Stremio add-ons (docs: github.com/Stremio/stremio-addon-sdk/docs): Node only, deterministic synthetic data.
//   import { start } from './server.ts';  const m = await start();  m.manifest('simple')  …  await m.close();
//   node tests/stremio-mock/server.ts [port]     GET /__stats answers the log and the counters.
// Every add-on is at /<name>/manifest.json, or /<name>/<configuration>/manifest.json (kept as it is, also its query).
// The media is at /media/<file>: the repo's test-streams when they are there, else a pattern. `media` counts those
// requests: it must stay 0 until Play. The other stream URLs are example.org and are never to be opened.
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STREAMS } from '../test-streams.ts';

const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
  vtt: 'text/vtt',
  srt: 'application/x-subrip',
};

export const HASH = '0123456789abcdef0123456789abcdef01234567';
const base = (name: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: `org.example.${name}`,
  version: '1.0.0',
  name: `Mock ${name}`,
  description: `Synthetic add-on "${name}"`,
  types: ['movie', 'series'],
  resources: ['stream'],
  catalogs: [],
  ...more,
});

type Manifest = Record<string, unknown>;
/** name → manifest, or (configuration) → manifest. */
export const MANIFESTS: Record<string, Manifest | ((configuration?: string) => Manifest)> = {
  simple: base('simple', { idPrefixes: ['tt'], logo: 'https://example.org/logo.png' }),
  object: base('object', {
    types: ['movie'],
    resources: ['meta', { name: 'stream', types: ['series'], idPrefixes: ['tt'] }],
    idPrefixes: ['other:'],
  }),
  prefixes: base('prefixes', { idPrefixes: ['mock:'] }),
  tmdb: base('tmdb', { idPrefixes: ['tmdb:'] }),
  // Titles of its own (mock: ids): channels with videos (searchable), and live channels.
  own: base('own', {
    types: ['channel', 'tv'],
    idPrefixes: ['mock:'],
    resources: ['catalog', 'meta', 'stream'],
    catalogs: [
      { type: 'channel', id: 'channels', name: 'Channels', extra: [{ name: 'search' }] },
      { type: 'tv', id: 'live', name: 'Live' },
      { type: 'channel', id: 'find', name: 'Find', extra: [{ name: 'search', isRequired: true }] },
    ],
  }),
  // Anime only, by Kitsu id, under its own type.
  anime: base('anime', { types: ['anime'], idPrefixes: ['kitsu'] }),
  // As the SDK does: the configured manifest no longer says that it needs a configuration.
  config: (configuration?: string) =>
    base('config', {
      idPrefixes: ['tt'],
      behaviorHints: configuration ? {} : { configurable: true, configurationRequired: true },
    }),
  adult: base('adult', { idPrefixes: ['tt'], behaviorHints: { adult: true } }),
  p2p: base('p2p', { idPrefixes: ['tt'], behaviorHints: { p2p: true } }),
  // Through a download service, as such add-ons name its state: ready, to download first; and a torrent's seeders.
  debrid: base('debrid', { idPrefixes: ['tt'] }),
  kinds: base('kinds'),
  headers: base('headers'),
  subtitles: base('subtitles'),
  // A stream named by its release: the opensubs English files of that release fit it.
  releases: base('releases'),
  malformed: base('malformed'),
  cache: base('cache'),
  temporary: base('temporary'),
  stale: base('stale'),
  header: base('header'),
  nostore: base('nostore'),
  slow: base('slow'),
  fail: base('fail'),
  denied: base('denied'),
  nocors: base('nocors'),
  empty: base('empty'),
  notjson: base('notjson'),
  bigstreams: base('bigstreams'),
  redirect: base('redirect'),
  catalog: base('catalog', {
    resources: ['catalog'],
    catalogs: [
      { type: 'movie', id: 'all films/è', name: 'All', extra: [{ name: 'skip' }, { name: 'search' }] },
      {
        type: 'movie',
        id: 'genre',
        name: 'By genre',
        extra: [
          { name: 'genre', isRequired: true, options: ['Action & more', 'Drama'] },
          { name: 'skip', isRequired: true },
        ],
      },
      { type: 'series', id: 'search', name: 'Search only', extraSupported: ['search'], extraRequired: ['search'] },
    ],
  }),
  // Subtitles only, as OpenSubtitles v3.
  opensubs: base('opensubs', { resources: ['subtitles'], idPrefixes: ['tt'] }),
  // Subtitles only, one file in each of many languages, as OpenSubtitles answers for a popular film: a list longer
  // than the player's panel, whose rows mount only in view.
  polyglot: base('polyglot', { resources: ['subtitles'], idPrefixes: ['tt'] }),
  invalid: { id: 'org.example.invalid', name: 'No resources' },
  huge: base('huge', { description: 'x'.repeat(2 * 1024 * 1024) }),
};

/** The public anime id map (/arm/…) and Kitsu (/kitsu/<id>), as packages/sources/src/stremio/anime.ts asks them: a
 *  series whose third TMDB season aired as two Kitsu entries, one numbered from its first episode, and a film. */
const ANIME_MAP: Record<string, unknown[]> = {
  'themoviedb?id=1429': [
    { kitsu: 7442, 'themoviedb-season': 1, media: 'TV' },
    { kitsu: 7694, 'themoviedb-season': 0, media: 'OVA' },
    { kitsu: 8671, 'themoviedb-season': 2, media: 'TV' },
    { kitsu: 13569, 'themoviedb-season': 3, media: 'TV' },
    { kitsu: 41487, 'themoviedb-season': 0, media: 'MOVIE' },
    { kitsu: 41982, 'themoviedb-season': 3, media: 'TV' },
  ],
  'themoviedb?id=37854': [{ kitsu: 12, 'themoviedb-season': null, media: 'TV' }],
  'imdb?id=tt0245429': [{ kitsu: 176, media: 'MOVIE' }],
};
const KITSU_EPISODES: Record<string, number | null> = { '7442': 25, '13569': 12, '41982': 10 };

/** The 'releases' add-on's stream, and the release each opensubs English file (e0…e3) was made for. */
const RELEASE = 'Mock.Film.2024.1080p.BluRay.x264-MOCKRG';
const SUB_RELEASES = [
  'Mock.Film.2024.720p.WEB-DL.x264-OTHER',
  `${RELEASE}-HI`,
  RELEASE,
  'Mock.Film.2024.HDTV.x264-TVGRP',
];

/** The 'polyglot' add-on's languages, in OpenSubtitles' codes: 40 languages, English and Italian among them. */
const POLYGLOT = (
  'ara bul cze dan dut ell eng est fin fre ger heb hrv hun ind ita jpn kor lit lav ' +
  'nor pol por pob rum rus slo slv spa srp swe tha tur ukr vie chi zht may per hin'
).split(' ');

function answer(name: string, origin: string, n: number): Record<string, unknown> {
  const file = {
    name: 'Mock 360p',
    description: `Mock answer ${n}`,
    url: `${origin}/media/mp4_h264_aac.mp4`,
    behaviorHints: { filename: 'Mock.Film.mp4', videoSize: 123456, bingeGroup: `${name}-360p` },
  };
  const one = [file];
  switch (name) {
    case 'releases':
      return {
        streams: [
          {
            ...file,
            name: 'Mock 1080p',
            description: `${RELEASE}\nMock answer ${n}`,
            behaviorHints: { ...file.behaviorHints, filename: `${RELEASE}.mp4`, videoHash: 'ABCDEF0123456789' },
          },
        ],
      };
    case 'debrid':
      return {
        streams: [
          { ...file, name: '[RD download] Mock\n4k', description: 'Mock.2160p.mkv\n👤 40 💾 20 GB' },
          { ...file, name: '[RD+] Mock\n1080p', description: 'Mock.1080p.mkv\n👤 12 💾 9 GB' },
          {
            ...file,
            name: 'Mock\n720p',
            description: 'Mock.720p.mkv',
            behaviorHints: { ...file.behaviorHints, cached: true },
          },
          { name: 'Mock\n1080p', description: 'Mock.1080p.mkv\n👤 1,234 💾 2 GB', infoHash: HASH },
          { name: 'Mock\n720p', description: 'Mock.720p.mkv\n🔗 Torrentio (ThePirateBay) 👥 78', infoHash: HASH },
        ],
      };
    case 'p2p':
      return { streams: [1, 2, 3].map((i) => ({ name: `Torrent ${i}`, infoHash: HASH, fileIdx: i })) };
    case 'kinds':
      return {
        streams: [
          file,
          { title: 'Old title only', url: 'https://media.example.org/film.mkv', behaviorHints: { notWebReady: true } },
          { url: 'http://media.example.org/http-only.mp4' },
          { infoHash: HASH, sources: ['tracker:udp://tracker.example.org:80'] },
          { url: `magnet:?xt=urn:btih:${HASH}` },
          { ytId: 'mockmockmoc' },
          { externalUrl: 'https://www.example.org/watch' },
          { externalUrl: 'https://media.example.org/external.m3u8' },
          { url: 'https://github.com/example/addon' },
          { playerFrameUrl: 'https://www.example.org/frame' },
          { nzbUrl: 'https://example.org/a.nzb', servers: [] },
          { rarUrls: [{ url: 'https://example.org/a.rar' }] },
          { zipUrls: [] },
          { '7zipUrls': [] },
          { tgzUrls: [] },
          { tarUrls: [] },
          { url: 'ftp://example.org/a.mkv' },
          { url: 'rtmp://example.org/live' },
          { url: 'javascript:alert(1)' },
          { url: 'https://media.example.org/eu.mp4', behaviorHints: { countryWhitelist: ['ita', 'FRA'] } },
        ],
      };
    case 'headers':
      return {
        streams: [
          {
            url: 'https://media.example.org/referer.mp4',
            behaviorHints: {
              notWebReady: true,
              proxyHeaders: {
                request: { Referer: 'https://www.example.org/', 'X-Mock': '1' },
                response: { 'Content-Type': 'video/mp4' },
              },
            },
          },
          {
            url: 'https://media.example.org/custom',
            behaviorHints: {
              notWebReady: true,
              proxyHeaders: {
                request: { Authorization: 'Bearer mock-secret' },
                response: { 'content-type': 'Video/MP4; codecs=x' },
              },
            },
          },
          {
            url: 'https://media.example.org/elsewhere.mp4',
            headers: { 'User-Agent': 'MockAgent/1', referer: 'https://old.example.org/' },
            behaviorHints: {
              headers: { Origin: 'https://www.example.org' },
              proxyHeaders: {
                request: { Referer: 'https://www.example.org/', 'X-Bad': 'two\r\nlines', 'X-Città': '1' },
              },
            },
          },
        ],
      };
    case 'subtitles':
      return {
        streams: [
          {
            ...file,
            subtitles: [
              { id: '1', url: `${origin}/media/subs.vtt`, lang: 'eng', label: 'English [CC]' },
              { id: '2', url: `${origin}/media/subs.srt?x=.ass`, lang: 'ita' },
              { id: '3', url: 'https://example.org/subtitle/3', lang: 'fra' },
              { id: '4', url: 'ftp://example.org/4.srt', lang: 'deu' },
              { id: '5', lang: 'spa' },
              null,
            ],
          },
        ],
      };
    case 'malformed':
      return {
        streams: [
          null,
          3,
          [],
          'x',
          {},
          { url: 5 },
          { url: 'https://' },
          { url: 'https://a\\b.example.org/x' },
          { url: '/relative.mp4' },
          { url: 'https://media.example.org/ok.mp4', name: 7, behaviorHints: 'x', subtitles: 'x' },
        ],
      };
    case 'cache':
      return { streams: one, cacheMaxAge: 120 };
    case 'temporary':
      return { streams: [{ url: 'https://media.example.org/a.mp4?token=mock' }], cacheMaxAge: 3600 };
    case 'stale':
      return { streams: one, cacheMaxAge: 10, staleRevalidate: 50, staleError: 200 };
    case 'empty':
      return { streams: [] };
    case 'bigstreams':
      return { streams: one, padding: 'x'.repeat(2 * 1024 * 1024) };
    default:
      return { streams: one };
  }
}

/** The 'own' add-on's titles: a channel whose videos have no seasons (newest first, as channels list them), a series
 *  with seasons, a live channel, and an IMDb title. */
const OWN_METAS: Record<string, Record<string, unknown>> = {
  'mock:chan': {
    id: 'mock:chan',
    type: 'channel',
    name: 'Mock Channel',
    poster: 'https://example.org/chan.png',
    description: 'Videos of a channel.',
    videos: [
      { id: 'mock:chan:v3', title: 'Third', released: '2024-03-01T00:00:00.000Z' },
      { id: 'mock:chan:v2', title: 'Second', released: '2024-02-01T00:00:00.000Z' },
      {
        id: 'mock:chan:v1',
        title: 'First',
        released: '2024-01-01T00:00:00.000Z',
        thumbnail: 'https://example.org/v1.png',
      },
    ],
  },
  'mock:show': {
    id: 'mock:show',
    type: 'channel',
    name: 'Mock Show',
    releaseInfo: '2019-',
    genres: ['Drama'],
    runtime: '45 min',
    videos: [
      { id: 'mock:show:2:1', title: 'Two one', season: 2, episode: 1 },
      { id: 'mock:show:1:2', title: 'One two', season: 1, episode: 2 },
      { id: 'mock:show:1:1', title: 'One one', season: 1, episode: 1 },
    ],
  },
  'mock:live': { id: 'mock:live', type: 'tv', name: 'Mock Live', logo: 'https://example.org/live.png' },
};

function catalogPage(id: string, extra: Record<string, string>) {
  if (id === 'channels' || id === 'find') {
    const metas = [
      { id: 'mock:chan', type: 'channel', name: 'Mock Channel', poster: 'https://example.org/chan.png' },
      { id: 'mock:show', type: 'channel', name: 'Mock Show' },
      { id: 'other:x', type: 'channel', name: 'Not its own' },
      { id: 'tt0133093', type: 'channel', name: 'The Matrix' },
    ];
    return { metas: extra.search ? metas.filter((m) => m.name.toLowerCase().indexOf(extra.search!) >= 0) : metas };
  }
  if (id === 'live') return { metas: [{ id: 'mock:live', type: 'tv', name: 'Mock Live' }] };
  if (extra.search)
    return { metas: extra.search === 'a & b=c/è' ? [{ id: 'tt0000009', type: 'movie', name: 'Found' }] : [] };
  const skip = Number(extra.skip ?? 0),
    total = id === 'genre' ? 30 : 130;
  const metas: Record<string, string>[] = [];
  for (let i = skip; i < Math.min(skip + 100, total); i++) {
    metas.push({
      id: `tt${String(i + 1).padStart(7, '0')}`,
      type: 'movie',
      name: `${extra.genre ?? 'Mock'} Film ${i + 1}`,
      poster: `https://example.org/poster/${i + 1}.png`,
      releaseInfo: `${2000 + (i % 20)}`,
    });
  }
  return { metas };
}

/** A request the mock saw. */
export interface StremioRequest {
  method: string;
  /** The add-on, or 'media'. */
  name: string;
  /** With its query. */
  path: string;
  /** manifest, stream, catalog, subtitles, configure, media or unknown. */
  resource: string;
  headers: IncomingHttpHeaders;
}
/** What GET /__stats and stats() answer. `aborted`: add-on requests that the client ended before their answer. */
export interface StremioStats {
  requests: StremioRequest[];
  media: number;
  aborted: number;
  preflights: number;
}
export interface StremioOptions {
  port?: number;
  /** How long the 'slow' add-on takes to answer, ms. */
  slowMs?: number;
}
export interface StremioMock {
  url: string;
  /** Can be changed while it runs. `down`: these add-ons answer 500 to every request but the manifest. */
  state: { slowMs: number; down: Set<string> };
  stats(): StremioStats;
  /** The install URL of an add-on; `configuration` is put in its path as it is. */
  manifest(name: string, configuration?: string): string;
  /** Requests of one add-on for a resource. */
  count(name: string, resource?: string): number;
  reset(): void;
  close(): Promise<void>;
}

export async function start(options: StremioOptions = {}): Promise<StremioMock> {
  /** Can be changed while it runs. `down`: these add-ons answer 500 to every request but the manifest. */
  const state = { slowMs: 60_000, down: new Set<string>(), ...options };
  /** Every request: {method, name, path (with its query), resource, headers}. Media requests are counted apart too. */
  let log: StremioRequest[] = [],
    media = 0,
    aborted = 0;
  let origin = '';
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    const [path = ''] = url.split('?');
    if (path === '/__stats') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(stats()));
      return;
    }
    if (path.startsWith('/media/')) {
      media++;
      log.push({ method: req.method ?? '', name: 'media', path: url, resource: 'media', headers: req.headers });
      sendMedia(req, res, path.slice('/media/'.length));
      return;
    }
    const seg = path.split('/').slice(1),
      name = seg[0] ?? '';
    const entry = Object.prototype.hasOwnProperty.call(MANIFESTS, name) ? MANIFESTS[name] : undefined;
    const last = seg[seg.length - 1] ?? '';
    const at = seg.findIndex(
      (s, i) =>
        i > 0 && (s === 'stream' || s === 'catalog' || s === 'subtitles' || s === 'meta') && seg.length - i >= 3,
    );
    const resource =
      last === 'manifest.json' ? 'manifest' : at > 0 ? seg[at]! : last === 'configure' ? 'configure' : 'unknown';
    log.push({ method: req.method ?? '', name, path: url, resource, headers: req.headers });
    if (name !== 'nocors') res.setHeader('Access-Control-Allow-Origin', '*'); // "each route must serve CORS headers that allow all origins"
    res.on('close', () => {
      if (!res.writableFinished) aborted++;
    });
    const json = (o: unknown, status = 200): void => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(o));
    };
    // The community's add-on catalog: one to set up first, one in HTML, an adult one, one listed twice, one broken.
    if (name === 'community') {
      const m = (id: string, more: Record<string, unknown> = {}) => ({
        id,
        version: '1.0.0',
        name: `Mock ${id}`,
        ...more,
      });
      json({
        addons: [
          {
            transportUrl: `${origin}/config/manifest.json`,
            manifest: m('config', { behaviorHints: { configurationRequired: true } }),
          },
          {
            transportUrl: `${origin}/simple/manifest.json`,
            manifest: m('simple', { description: '<b>Films</b> and <i>series</i>', types: ['movie', 'series'] }),
          },
          { transportUrl: `${origin}/adult/manifest.json`, manifest: m('adult', { behaviorHints: { adult: true } }) },
          { transportUrl: `${origin}/simple/other/manifest.json`, manifest: m('simple') },
          { transportUrl: 'ftp://example.org/manifest.json', manifest: m('ftp') },
        ],
      });
      return;
    }
    if (name === 'arm') {
      json(ANIME_MAP[url.slice('/arm/'.length)] ?? []);
      return;
    }
    if (name === 'kitsu') {
      const n = KITSU_EPISODES[seg[1] ?? ''];
      json({ data: { id: seg[1], attributes: { episodeCount: n ?? null } } });
      return;
    }
    if (!entry) {
      json({ err: 'not found' }, 404);
      return;
    }
    if (resource === 'manifest') {
      json(typeof entry === 'function' ? entry(seg.length > 2 ? seg[1] : undefined) : entry);
      return;
    }
    if (state.down.has(name) || name === 'fail') {
      json({ err: 'handler error' }, 500);
      return;
    }
    if (name === 'denied') {
      json({ err: 'denied' }, 403);
      return;
    }
    if (resource === 'catalog') {
      const extra = seg.length - at > 3 ? Object.fromEntries(new URLSearchParams(last.slice(0, -5))) : {};
      json(catalogPage(decodeURIComponent(seg[at + 2]!.replace(/\.json$/, '')), extra));
      return;
    }
    if (resource === 'meta') {
      const meta = OWN_METAS[decodeURIComponent(seg[at + 2]!.replace(/\.json$/, ''))];
      json(meta ? { meta } : { meta: null }, meta ? 200 : 404);
      return;
    }
    if (resource === 'subtitles' && name === 'polyglot') {
      json({ subtitles: POLYGLOT.map((lang, i) => ({ id: `p${i}`, url: `${origin}/media/subs.srt?p=${i}`, lang })) });
      return;
    }
    // Asked with the file's hash (the protocol's extra): the file made for it, as OpenSubtitles marks it.
    if (resource === 'subtitles' && seg.length - at > 3 && last.indexOf('videoHash=') === 0) {
      json({ subtitles: [{ id: 'h', url: `${origin}/media/subs.srt?hash`, lang: 'eng', m: 'h' }] });
      return;
    }
    if (resource === 'subtitles') {
      const vid = decodeURIComponent(seg[at + 2]!.replace(/\.json$/, ''));
      json({
        subtitles: [
          { id: 'a', url: `${origin}/media/subs.vtt`, lang: 'ita' },
          { id: 'b', url: `${origin}/media/subs.srt`, lang: 'eng' },
          { id: 'c', url: `${origin}/media/subs.srt?x`, lang: 'deu' },
          { id: 'd', url: `${origin}/media/subs.srt?for=${encodeURIComponent(vid)}`, lang: 'pob' },
          // As OpenSubtitles answers: several files of a language, many languages, its own codes (spl: Latin
          // American Spanish) and languages only CLDR names (sin, urd, fas: Hermes has no Intl.DisplayNames); the
          // English ones say what release they were made for (two of them RELEASE's), as its own fields do.
          ...['eng', 'eng', 'eng', 'eng', 'fre', 'spa', 'spa', 'jpn', 'ara', 'sin', 'urd', 'fas', 'spl'].map(
            (lang, i) => ({
              id: `e${i}`,
              url: `${origin}/media/subs.srt?n=${i}`,
              lang,
              ...(SUB_RELEASES[i]
                ? {
                    SubEncoding: 'UTF-8',
                    m: 'i',
                    g: '50',
                    subtitleFileName: `${SUB_RELEASES[i]}.srt`,
                    movieReleaseName: SUB_RELEASES[i]!.replace(/-HI$/, ''),
                    fpsMilli: 23976,
                  }
                : {}),
            }),
          ),
        ],
      });
      return;
    }
    if (resource !== 'stream') {
      json({ err: 'not found' }, 404);
      return;
    }
    const n = log.filter((l) => l.name === name && l.resource === 'stream').length;
    if (name === 'notjson') {
      res.end('<html>not JSON</html>');
      return;
    }
    if (name === 'header') res.setHeader('Cache-Control', 'max-age=30, stale-if-error=60, public');
    if (name === 'nostore') res.setHeader('Cache-Control', 'no-store, max-age=100');
    if (name === 'redirect') {
      res.statusCode = 307;
      res.setHeader('Location', `${origin}/simple/stream/${seg.slice(at + 1).join('/')}`);
      res.end();
      return;
    }
    const send = () => json(answer(name, origin, n));
    if (name === 'slow') {
      const t = setTimeout(() => {
        timers.delete(t);
        send();
      }, state.slowMs);
      timers.add(t);
    } else send();
  });

  function sendMedia(req: IncomingMessage, res: ServerResponse, file: string): void {
    const ext = file.slice(file.lastIndexOf('.') + 1);
    const root = STREAMS && resolve(STREAMS),
      full = root && resolve(root, file);
    const real =
      root && full && full.startsWith(join(root, '/')) && existsSync(full) && statSync(full).isFile()
        ? full
        : undefined;
    const size = real ? statSync(real).size : 65536;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream');
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const from = m ? Number(m[1]) : 0,
      to = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (from > to) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${size}`);
      res.end();
      return;
    }
    if (m) {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${from}-${to}/${size}`);
    }
    res.setHeader('Content-Length', to - from + 1);
    if (req.method === 'HEAD') res.end();
    else if (real)
      createReadStream(real, { start: from, end: to })
        .on('error', () => res.destroy())
        .pipe(res);
    else res.end(Buffer.alloc(to - from + 1, 0x41));
  }

  /** `aborted`: add-on requests that the client ended before their answer. */
  const stats = (): StremioStats => ({
    requests: log,
    media,
    aborted,
    preflights: log.filter((l) => l.method === 'OPTIONS').length,
  });
  await new Promise<void>((ok, bad) => {
    server.once('error', bad);
    server.listen(options.port ?? 0, '127.0.0.1', ok);
  });
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: origin,
    state,
    stats,
    /** The install URL of an add-on; `configuration` is put in its path as it is. */
    manifest: (name, configuration) => `${origin}/${name}/${configuration ? `${configuration}/` : ''}manifest.json`,
    /** Requests of one add-on for a resource. */
    count: (name, resource = 'stream') => log.filter((l) => l.name === name && l.resource === resource).length,
    reset() {
      log = [];
      media = 0;
      aborted = 0;
      state.down.clear();
    },
    close: () =>
      new Promise<void>((ok) => {
        for (const t of timers) clearTimeout(t);
        timers.clear();
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const m = await start({ port: Number(process.argv[2] ?? 4200), slowMs: 15_000 });
  for (const name of Object.keys(MANIFESTS)) console.log(m.manifest(name));
}
