/// <reference types="node" />
// Mock Plex: Node only, synthetic data, one process for plex.tv (/api/v2: the code sign-in and the account's servers) and
// for the server itself. The answers follow a real server (1.43) and plex.tv's own pins, asked by hand: XML unless JSON is
// asked for, `title=` matches names that contain it, another site's page is refused without a token in the link.
//   import { start } from './server.ts';  const plex = await start();  plex.signIn();  …  await plex.close();
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const ACCOUNT = 'mock account token',
  SERVER_TOKEN = 'mock server token',
  SERVER_ID = 'mockplex0001';

export interface PlexMock {
  url: string;
  /** Every request, without its query. */
  requests: string[];
  /** Codes given, plain requests to `/identity` that carried a token (there must be none), streams opened. */
  stats: { pins: number; leaked: number; stream: number };
  options: {
    /** What /resources lists, when not this server alone at its own address. */
    resources: unknown[] | undefined;
    /** Its address in /resources, when not its own: a page only reads a server at a secure one. */
    uri: string | undefined;
    /** The server's token now. */
    token: string;
    file: string | undefined;
  };
  /** The user types the code on plex.tv/link. */
  signIn(): void;
  resource(more?: Record<string, unknown>): Record<string, unknown>;
  close(): Promise<void>;
}

/** Film n. Fixed oddities: 3 no ids, 4 split in two files, 5 two versions, the second 4K HDR. */
const film = (n: number): Record<string, unknown> => ({
  ratingKey: String(n),
  type: 'movie',
  title: `Mock Film ${n}`,
  year: 1950 + n,
  Guid: n === 3 ? [] : [{ id: `imdb://tt${1000000 + n}` }, { id: `tmdb://${100000 + n}` }],
  Media: [media(n * 10, n === 4 ? 2 : 1), ...(n === 5 ? [media(51, 1, true)] : [])],
});
const media = (id: number, parts: number, uhd = false): Record<string, unknown> => ({
  id,
  width: uhd ? 3840 : 1920,
  height: uhd ? 2160 : 1080,
  bitrate: 8000,
  videoCodec: uhd ? 'hevc' : 'h264',
  audioCodec: 'aac',
  audioChannels: 2,
  container: uhd ? 'mkv' : 'mp4',
  Part: Array.from({ length: parts }, (_, i) => ({
    id: id * 10 + i,
    key: `/library/parts/${id * 10 + i}/1700000000/file.${uhd ? 'mkv' : 'mp4'}`,
    file: `/media/${id}.${uhd ? 'mkv' : 'mp4'}`,
    size: 5_000_000_000,
    container: uhd ? 'mkv' : 'mp4',
    // Only an item's own page lists these.
    Stream: [
      { streamType: 1, codec: uhd ? 'hevc' : 'h264', ...(uhd ? { colorTrc: 'smpte2084' } : {}) },
      {
        streamType: 2,
        codec: uhd ? 'dca' : 'aac',
        profile: uhd ? 'ma' : 'lc',
        channels: uhd ? 6 : 2,
        languageCode: 'ita',
      },
      { streamType: 3, codec: 'srt', key: '/library/streams/9', languageCode: 'ita', displayTitle: 'Italiano' },
      { streamType: 3, codec: 'pgs', languageCode: 'eng', displayTitle: 'English' },
    ],
  })),
});
const episode = (n: number): Record<string, unknown> => ({
  ratingKey: String(200 + n),
  type: 'episode',
  title: `Part ${n}`,
  parentIndex: 1,
  index: n,
  Media: [media(2000 + n, 1)],
});

export async function start(options: Partial<PlexMock['options']> = {}): Promise<PlexMock> {
  const o: PlexMock['options'] = {
    resources: undefined,
    uri: undefined,
    token: SERVER_TOKEN,
    file: undefined,
    ...options,
  };
  const requests: string[] = [];
  const stats = { pins: 0, leaked: 0, stream: 0 };
  let signedIn = false;
  const films = Array.from({ length: 6 }, (_, i) => film(i + 1));
  const show = { ratingKey: '100', type: 'show', title: 'Mock Series', year: 2001, Guid: [{ id: 'tmdb://5001' }] };
  const episodes = [1, 2, 3].map(episode);
  const pattern = Buffer.alloc(65_536, 'mock');

  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://mock');
    const q = u.searchParams;
    const token = req.headers['x-plex-token'] ?? q.get('X-Plex-Token');
    requests.push(`${req.method} ${u.pathname}`);
    const answer = (status: number, body: unknown, cors: string): void => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': cors });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '',
      });
      return res.end();
    }

    // plex.tv
    if (u.pathname.startsWith('/api/v2/')) {
      const path = u.pathname.slice('/api/v2'.length);
      if (!req.headers['x-plex-client-identifier']) return answer(400, {}, '*');
      if (path === '/pins' && req.method === 'POST') {
        stats.pins++;
        signedIn = false;
        return answer(201, { id: 7, code: 'M0CK', expiresIn: 900, authToken: null }, '*');
      }
      if (path === '/pins/7') return answer(200, { id: 7, code: 'M0CK', authToken: signedIn ? ACCOUNT : null }, '*');
      if (path !== '/resources') return answer(404, {}, '*');
      if (token !== ACCOUNT) return answer(401, {}, '*');
      return answer(200, o.resources ?? [mock.resource()], '*');
    }

    // The server
    const origin = req.headers.origin ?? '';
    const known = token === o.token;
    const cors = known && origin ? origin : 'https://app.plex.tv';
    const items = (list: unknown[]): void =>
      answer(200, { MediaContainer: { size: list.length, Metadata: list } }, cors);
    if (u.pathname === '/identity') {
      if (token) stats.leaked++;
      return answer(200, { MediaContainer: { size: 0, claimed: true, machineIdentifier: SERVER_ID } }, cors);
    }
    if (!known) return answer(401, {}, cors);
    if (u.pathname.startsWith('/library/parts/')) {
      stats.stream++;
      const size = o.file ? statSync(o.file).size : pattern.length;
      const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      const from = r ? Number(r[1]) : 0,
        to = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
      res.writeHead(r ? 206 : 200, {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': to - from + 1,
        'Access-Control-Allow-Origin': cors,
        ...(r ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}),
      });
      if (o.file)
        return createReadStream(o.file, { start: from, end: to })
          .on('error', () => res.destroy())
          .pipe(res);
      return res.end(pattern.subarray(from, to + 1));
    }
    if (u.pathname === '/library/streams/9') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': cors });
      return res.end('1\n00:00:00,000 --> 00:01:00,000\nSottotitolo di prova\n');
    }
    if (!/json/.test(req.headers.accept ?? '')) {
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      return res.end('<MediaContainer/>');
    }
    if (u.pathname === '/library/sections')
      return answer(
        200,
        {
          MediaContainer: {
            Directory: [
              { key: '1', type: 'movie', title: 'Films' },
              { key: '2', type: 'show', title: 'Shows' },
              { key: '3', type: 'artist', title: 'Music' },
            ],
          },
        },
        cors,
      );
    // A list has no Stream; only an item's own page does.
    const listed = (list: Array<Record<string, unknown>>): void =>
      items(
        list.map((x) => JSON.parse(JSON.stringify(x, (k, v: unknown) => (k === 'Stream' ? undefined : v))) as unknown),
      );
    const named = (x: Record<string, unknown>): boolean =>
      String(x.title)
        .toLowerCase()
        .includes((q.get('title') ?? '').toLowerCase());
    if (u.pathname === '/library/sections/1/all') return listed(films.filter(named));
    if (u.pathname === '/library/sections/2/all')
      return q.get('type') === '4'
        ? listed(
            episodes.filter(
              (e) =>
                q.get('show.id') === '100' &&
                String(e.parentIndex) === q.get('season.index') &&
                String(e.index) === q.get('episode.index'),
            ),
          )
        : listed([show].filter(named));
    const keys = /^\/library\/metadata\/([\d,]+)$/.exec(u.pathname)?.[1]?.split(',');
    const found = [...films, ...episodes].filter((x) => keys?.includes(String(x.ratingKey)));
    if (found.length) return items(found);
    res.writeHead(404, { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': cors });
    res.end('<html></html>');
  });
  await new Promise<void>((ok, bad) => {
    server.once('error', bad);
    server.listen(0, '127.0.0.1', ok);
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const mock: PlexMock = {
    url,
    requests,
    stats,
    options: o,
    signIn: () => {
      signedIn = true;
    },
    resource: (more = {}) => ({
      name: 'Mock Plex',
      provides: 'server',
      owned: true,
      clientIdentifier: SERVER_ID,
      accessToken: o.token,
      connections: [
        { uri: o.uri ?? url, address: '127.0.0.1', port: Number(new URL(url).port), local: true, relay: false },
      ],
      ...more,
    }),
    close: () =>
      new Promise<void>((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
  return mock;
}
