// Mock of Stremio add-ons (docs: github.com/Stremio/stremio-addon-sdk/docs): Node only, deterministic synthetic data.
//   import { start } from './server.mjs';  const m = await start();  m.manifest('simple')  …  await m.close();
//   node tests/stremio-mock/server.mjs [port]     GET /__stats answers the log and the counters.
// Every add-on is at /<name>/manifest.json, or /<name>/<configuration>/manifest.json (kept as it is, also its query).
// The media is at /media/<file>: the repo's test-streams when they are there, else a pattern. `media` counts those
// requests: it must stay 0 until Play. The other stream URLs are example.org and are never to be opened.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STREAMS } from '../test-streams.mjs';

const TYPES = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
  vtt: 'text/vtt',
  srt: 'application/x-subrip',
};

export const HASH = '0123456789abcdef0123456789abcdef01234567';
const base = (name, more = {}) => ({
  id: `org.example.${name}`,
  version: '1.0.0',
  name: `Mock ${name}`,
  description: `Synthetic add-on "${name}"`,
  types: ['movie', 'series'],
  resources: ['stream'],
  catalogs: [],
  ...more,
});

/** name → manifest, or (configuration) → manifest. */
export const MANIFESTS = {
  simple: base('simple', { idPrefixes: ['tt'], logo: 'https://example.org/logo.png' }),
  object: base('object', {
    types: ['movie'],
    resources: ['meta', { name: 'stream', types: ['series'], idPrefixes: ['tt'] }],
    idPrefixes: ['other:'],
  }),
  prefixes: base('prefixes', { idPrefixes: ['mock:'] }),
  tmdb: base('tmdb', { idPrefixes: ['tmdb:'] }),
  // As the SDK does: the configured manifest no longer says that it needs a configuration.
  config: (configuration) =>
    base('config', {
      idPrefixes: ['tt'],
      behaviorHints: configuration ? {} : { configurable: true, configurationRequired: true },
    }),
  adult: base('adult', { idPrefixes: ['tt'], behaviorHints: { adult: true } }),
  p2p: base('p2p', { idPrefixes: ['tt'], behaviorHints: { p2p: true } }),
  kinds: base('kinds'),
  headers: base('headers'),
  subtitles: base('subtitles'),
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
  invalid: { id: 'org.example.invalid', name: 'No resources' },
  huge: base('huge', { description: 'x'.repeat(2 * 1024 * 1024) }),
};

function answer(name, origin, n) {
  const file = {
    name: 'Mock 360p',
    description: `Mock answer ${n}`,
    url: `${origin}/media/mp4_h264_aac.mp4`,
    behaviorHints: { filename: 'Mock.Film.mp4', videoSize: 123456, bingeGroup: `${name}-360p` },
  };
  const one = [file];
  switch (name) {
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

function catalogPage(id, extra) {
  if (extra.search)
    return { metas: extra.search === 'a & b=c/è' ? [{ id: 'tt0000009', type: 'movie', name: 'Found' }] : [] };
  const skip = Number(extra.skip ?? 0),
    total = id === 'genre' ? 30 : 130;
  const metas = [];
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

export async function start(options = {}) {
  /** Can be changed while it runs. `down`: these add-ons answer 500 to every request but the manifest. */
  const state = { slowMs: 60_000, down: new Set(), ...options };
  /** Every request: {method, name, path (with its query), resource, headers}. Media requests are counted apart too. */
  let log = [],
    media = 0,
    aborted = 0;
  let origin = '';
  const timers = new Set();

  const server = createServer((req, res) => {
    const [path, query] = req.url.split('?');
    if (path === '/__stats') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(stats()));
      return;
    }
    if (path.startsWith('/media/')) {
      media++;
      log.push({ method: req.method, name: 'media', path: req.url, resource: 'media', headers: req.headers });
      sendMedia(req, res, path.slice('/media/'.length));
      return;
    }
    const seg = path.split('/').slice(1),
      name = seg[0];
    const entry = Object.prototype.hasOwnProperty.call(MANIFESTS, name) ? MANIFESTS[name] : undefined;
    const last = seg[seg.length - 1];
    const at = seg.findIndex(
      (s, i) => i > 0 && (s === 'stream' || s === 'catalog' || s === 'subtitles') && seg.length - i >= 3,
    );
    const resource =
      last === 'manifest.json' ? 'manifest' : at > 0 ? seg[at] : last === 'configure' ? 'configure' : 'unknown';
    log.push({ method: req.method, name, path: req.url, resource, headers: req.headers });
    if (name !== 'nocors') res.setHeader('Access-Control-Allow-Origin', '*'); // "each route must serve CORS headers that allow all origins"
    res.on('close', () => {
      if (!res.writableFinished) aborted++;
    });
    const json = (o, status = 200) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(o));
    };
    if (!entry) {
      json({ err: 'not found' }, 404);
      return;
    }
    if (resource === 'manifest') {
      json(typeof entry === 'function' ? entry(seg.length > 2 ? seg[1] : undefined, query) : entry);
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
      json(catalogPage(decodeURIComponent(seg[at + 2].replace(/\.json$/, '')), extra));
      return;
    }
    if (resource === 'subtitles') {
      const vid = decodeURIComponent(seg[at + 2].replace(/\.json$/, ''));
      json({
        subtitles: [
          { id: 'a', url: `${origin}/media/subs.vtt`, lang: 'ita' },
          { id: 'b', url: `${origin}/media/subs.srt`, lang: 'eng' },
          { id: 'c', url: `${origin}/media/subs.srt?x`, lang: 'deu' },
          { id: 'd', url: `${origin}/media/subs.srt?for=${encodeURIComponent(vid)}`, lang: 'pob' },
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

  function sendMedia(req, res, file) {
    const ext = file.slice(file.lastIndexOf('.') + 1);
    const root = STREAMS && resolve(STREAMS),
      full = root && resolve(root, file);
    const real =
      full && full.startsWith(join(root, '/')) && existsSync(full) && statSync(full).isFile() ? full : undefined;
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
  const stats = () => ({ requests: log, media, aborted, preflights: log.filter((l) => l.method === 'OPTIONS').length });
  await new Promise((ok, bad) => {
    server.once('error', bad);
    server.listen(options.port ?? 0, '127.0.0.1', ok);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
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
      new Promise((ok) => {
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
