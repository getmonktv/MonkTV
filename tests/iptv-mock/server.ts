#!/usr/bin/env node
/// <reference types="node" />
// Local IPTV mock: node:http/https only, data from fixtures/iptv/gen.ts (synthetic).
// Toggles live in a path prefix: /x/<k=v;k=v>/<route>  (URL-encoded or not).
//   cors=off  auth=0  status=Expired|Banned|Disabled  ttfb=<ms>  get884  enc=gzip|br|none  maxconn=<N>
//   rate=429;retry=<s>[;after=<N>]  empty=live[,movie,series]  bulk=512|truncate  ignorecat=1  drip=<kbps>
//   redirect=cross-host|http-edge  scale=small|user|huge  adult=1  outputs=empty|lying  maxcons=<N>  profile=0|1|2  hlsidle=<ms>
//   Stalker: ep, hop, hint, macq, cookie, login, device, rotate, expire, noall, nosec, repeat, total, link, with on=<type.action>: body, code, to2
//   tslag=<ms> (a closed TS/progressive stream stays counted that long, like a real panel's release lag)
//   tsstall=<ms> (a live TS stops sending after that long and keeps its socket open, like a stuck panel)
// A live TS is the 20 s fixture looped, each pass on the clock of the one before (shiftTs): one endless stream, sent
// 4 Mbps (drip) and waiting on the socket's flow control like a real panel.
//   edge=1 (an XC_VM-style panel: /movie/ and /series/ answer 302 to a token URL on the second port, /edge/<token>/…;
//   each redirect issued counts as one stream with tslag, requests to the edge count nothing) edge401=<n> (a token
//   expires after n requests to the edge: 401)
// Routes: /get.php /player_api.php /xmltv.php (optionally under /panel), /live|movie|series|timeshift/U/P/…,
// short /U/P/ID, /play/live.php, /streaming/timeshift.php, /hlsr/<seg>, /media/<file>, /stalker_portal/server/load.php,
// /portal.php, /c/, /stalker_portal/c/, /lists/*.m3u, /tmdb/3/*, /mdblist/lists/*/json, /cinemeta/*, /subs/*, /logos/*, /__stats, /__reset, /__drop[?down=<ms>],
// /youtube/iframe_api (a stand-in for YouTube's IFrame API: window.__ytMode = ok | error150-first | error153 |
// never-ready) and /youtube/log?e=… (its beacons, logged as {cls: 'youtube', action}).
// startMock() → {url, url2, httpsUrl, stats(), reset(), close()}; CLI: node tests/iptv-mock/server.ts --scale user
import { createServer } from 'node:http';
import type { IncomingMessage, OutgoingHttpHeaders, Server, ServerResponse } from 'node:http';
import { createServer as createHttps } from 'node:https';
import type { Server as HttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, createReadStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import type { TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { generate, SCALES, STALKER_MAC } from '../../fixtures/iptv/gen.ts';
import type { ScaleName } from '../../fixtures/iptv/lib/catalog.ts';
import { STREAMS as FOUND_STREAMS } from '../test-streams.ts';

// ---------- types ----------
/** The mock's switches, from the /x/<k=v;…>/ path prefix. */
type Toggles = Partial<Record<string, string>>;
/** A body made of text pieces, generated as it is read. */
type Chunks = Iterable<string>;
type Req = IncomingMessage;
type Res = ServerResponse;
type ServerKind = 'http' | 'http2' | 'https';

/** What the panel's player_api answers depend on (fixtures/iptv/lib/xtream.mjs). */
interface PlayerApiContext {
  user: string;
  pass: string;
  status: string;
  outputs: string | undefined;
  maxConnections: number;
  activeCons: number;
  now: number;
  host: string;
  port: string;
  httpsPort: string;
  protocol: string;
  empty: string | undefined;
  ignorecat: boolean;
  adult: boolean;
}
/** A Stalker portal's JSON answer when it is an object under `js` (which the toggles may rewrite). */
interface StalkerJson {
  js: Record<string, unknown>;
}
/** The generated provider the mock serves (fixtures/iptv), and its catalog. */
export type Fixture = ReturnType<typeof generate>;
export type FixtureCatalog = Fixture['catalog'];
/** A scale named in a toggle or on the command line (small, user, huge). */
const isScale = (name: string): name is ScaleName => name in SCALES;
export function scaleOf(name: string): ScaleName {
  if (isScale(name)) return name;
  throw new Error(`scale: ${Object.keys(SCALES).join(', ')}`);
}

/** A request in the log: its class (player_api, stream, tmdb…) and what it asked. */
export interface RequestEntry {
  /** ms since the counters started. */
  t: number;
  cls: string;
  action?: string;
  status?: number;
  id?: string;
  range?: string | null;
}
/** One counted stream (connection audits): opened at t0, closed at t1 (null while the panel counts it), its last
 *  request, the requests it made; `closed` when the client closed it while the panel still counts it (tslag). */
export interface StreamEntry {
  id: number;
  kind: string;
  port?: number;
  method?: string;
  range?: string | null;
  hls?: boolean;
  t0: number;
  t1: number | null;
  last: number;
  reqs: number;
  closed?: boolean;
}
interface Stats {
  maxApiConcurrent: number;
  maxStreams: number;
  maxStreamsPlusApi: number;
  streamOpens: number;
  /** Streams the panel refused because the account was full (maxconn). */
  stream458: number;
  preflights: number;
  nonSimple: number;
  apiByAction: Record<string, number>;
  byClass: Record<string, number>;
  requests: RequestEntry[];
  streams: StreamEntry[];
  apiInFlight: number;
  streamsInFlight: number;
  startedAt: number;
}
/** GET /__stats and stats(): the counters since the last reset. */
export interface MockStats extends Omit<Stats, 'apiInFlight' | 'streamsInFlight' | 'startedAt'> {
  inFlight: { api: number; streams: number };
  max: { api: number; streams: number; streamsPlusApi: number };
}
export interface MockOptions {
  scale?: ScaleName;
  /** 0: a free port. */
  port?: number;
  port2?: number;
  /** false: no https server. */
  httpsPort?: number | false;
  user?: string;
  pass?: string;
  seed?: number;
  host?: string;
  /** The guide's clock (unix seconds), else the current hour. */
  anchor?: number;
}
export interface IptvMock {
  url: string;
  /** The second port, on 127.0.0.1 (another host for the app: cross-host redirects, the edge). */
  url2: string;
  httpsUrl: string | null;
  /** https: false when started without it. */
  ports: { http: number; http2: number; https: number | false };
  creds: { user: string; pass: string };
  stats(): MockStats;
  reset(): void;
  fixture(scale?: ScaleName): Fixture;
  close(): Promise<void>;
}
/** Ends a counted request or stream (once); a stream's also records requests (touch) and a client-side close. */
interface End {
  (): void;
  touch?: () => void;
  closed?: () => void;
}
interface HlsSession {
  key: string;
  sid: string;
  end: End;
  timer: ReturnType<typeof setTimeout> | undefined;
  idleMs: number;
}
/** What send() writes: a status, a type and one of json, text, buf or chunks. */
interface Body {
  status?: number;
  type?: string;
  json?: unknown;
  text?: string | undefined;
  buf?: Buffer;
  chunks?: Chunks | undefined;
  cacheKey?: string | null;
  truncate?: boolean;
  headers?: OutgoingHttpHeaders;
  raw?: boolean;
  head?: boolean;
}
/** A Stalker request the toggles answer themselves (`done`), or the fixture's answer with this identity and profile. */
interface StalkerExtra {
  done?: (req: Req, res: Res, t: Toggles) => unknown;
  authorization?: string | undefined;
  profile?: string | undefined;
  after?: (r: StalkerJson) => void;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const WS = resolve(HERE, '../..');
const CORPUS = resolve(WS, 'fixtures/iptv/corpus/m3u');

const STREAMS = FOUND_STREAMS ?? resolve(WS, 'test-streams');
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const API_CLASSES = new Set(['player_api', 'get.php', 'xmltv.php', 'stalker']);
const REQUEST_LOG_CAP = 20000;

function parseToggles(seg: string): Toggles {
  const t: Toggles = {};
  if (!seg || seg === '-') return t;
  for (const kv of decodeURIComponent(seg).split(/[;&]/)) {
    if (!kv) continue;
    const i = kv.indexOf('=');
    if (i < 0) t[kv] = '1';
    else t[kv.slice(0, i)] = kv.slice(i + 1);
  }
  return t;
}
const toggleSeg = (t: Toggles): string =>
  Object.entries(t)
    .map(([k, v]) => (v === '1' && k === 'get884' ? k : `${k}=${v}`))
    .join(';');
const dec = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

function newStats(): Stats {
  return {
    maxApiConcurrent: 0,
    maxStreams: 0,
    maxStreamsPlusApi: 0,
    streamOpens: 0,
    stream458: 0,
    preflights: 0,
    nonSimple: 0,
    apiByAction: {},
    byClass: {},
    requests: [],
    streams: [],
    apiInFlight: 0,
    streamsInFlight: 0,
    startedAt: Date.now(),
  };
}

/** Reads a 33-bit PTS or DTS written at `o` (5 bytes). */
const readPts = (b: Buffer, o: number): number =>
  ((b[o]! >> 1) & 7) * 2 ** 30 + (((b[o + 1]! << 7) | (b[o + 2]! >> 1)) << 15) + ((b[o + 3]! << 7) | (b[o + 4]! >> 1));

/** Where a TS packet at `i` starts a PES with a PTS: the PES header's offset, else -1. */
function pesAt(b: Buffer, i: number): number {
  if (b[i] !== 0x47 || !(b[i + 1]! & 0x40)) return -1;
  const afc = (b[i + 3]! >> 4) & 3;
  const p = afc & 2 ? i + 5 + b[i + 4]! : i + 4;
  if (!(afc & 1) || p + 14 > i + 188 || b[p] !== 0 || b[p + 1] !== 0 || b[p + 2] !== 1) return -1;
  return (b[p + 7]! >> 6) & 2 ? p : -1;
}

/** The fixture's clock (PTS, DTS, PCR) moved by `ticks` (90 kHz), so a looped file reads as one endless stream: a player
 *  buffers past the file's end, as on a real channel. Returns a copy. */
export function shiftTs(buf: Buffer, ticks: number): Buffer {
  const out = Buffer.from(buf);
  const shift = (o: number): void => {
    const v = (readPts(out, o) + ticks) % 2 ** 33;
    const hi = Math.floor(v / 2 ** 30),
      mid = Math.floor(v / 2 ** 15) & 0x7fff,
      lo = v & 0x7fff;
    out[o] = (out[o]! & 0xf0) | (hi << 1) | 1;
    out[o + 1] = mid >> 7;
    out[o + 2] = ((mid & 0x7f) << 1) | 1;
    out[o + 3] = lo >> 7;
    out[o + 4] = ((lo & 0x7f) << 1) | 1;
  };
  for (let i = 0; i + 188 <= out.length; i += 188) {
    if (out[i] !== 0x47) continue;
    // PCR: a 33-bit base over 6 bytes (then 6 reserved bits and a 9-bit extension, kept).
    if ((out[i + 3]! >> 4) & 2 && out[i + 4]! > 0 && out[i + 5]! & 0x10) {
      const o = i + 6;
      const base =
        (out[o]! * 2 ** 25 +
          (out[o + 1]! << 17) +
          (out[o + 2]! << 9) +
          (out[o + 3]! << 1) +
          (out[o + 4]! >> 7) +
          ticks) %
        2 ** 33;
      out[o] = Math.floor(base / 2 ** 25) & 0xff;
      out[o + 1] = Math.floor(base / 2 ** 17) & 0xff;
      out[o + 2] = Math.floor(base / 2 ** 9) & 0xff;
      out[o + 3] = Math.floor(base / 2) & 0xff;
      out[o + 4] = ((base & 1) << 7) | (out[o + 4]! & 0x7f);
    }
    const p = pesAt(out, i);
    if (p < 0) continue;
    shift(p + 9);
    if (out[p + 7]! >> 6 === 3 && p + 19 <= i + 188) shift(p + 14);
  }
  return out;
}

/** How long the fixture plays, in 90 kHz ticks: per stream from its first PTS to its last plus a frame (the median
 *  gap); the shortest (an audio PES holds several frames, so its last gap overshoots). */
export function tsLength(buf: Buffer): number {
  const by = new Map<number, number[]>();
  for (let i = 0; i + 188 <= buf.length; i += 188) {
    const p = pesAt(buf, i);
    if (p < 0) continue;
    const pid = ((buf[i + 1]! & 0x1f) << 8) | buf[i + 2]!;
    if (!by.has(pid)) by.set(pid, []);
    by.get(pid)!.push(readPts(buf, p + 9));
  }
  let len = 0;
  for (const all of by.values()) {
    all.sort((a, b) => a - b);
    const n = all.length;
    if (n < 2) continue;
    const gaps = all
      .slice(1)
      .map((v, i) => v - all[i]!)
      .sort((a, b) => a - b);
    const one = all[n - 1]! - all[0]! + gaps[gaps.length >> 1]!;
    len = len ? Math.min(len, one) : one;
  }
  return len;
}

export async function startMock(o: MockOptions = {}): Promise<IptvMock> {
  const cfg = {
    scale: 'small' as ScaleName,
    port: 4100,
    port2: 4101,
    httpsPort: 4543,
    user: 'u1',
    pass: 'p@ss/1',
    seed: 1,
    host: 'localhost',
    ...o,
  };
  let stats = newStats();
  const fixtures = new Map<string, Fixture>();
  const bodyCache = new Map<string, Buffer>();
  const liveConns = new Set<Res>();
  const openStreams = new Set<Res>(); // every counted non-HLS stream response (for /__drop)
  let downUntil = 0; // /__drop?down=<ms>: stream sockets are destroyed on arrival until then (network outage)
  const edgeTokens = new Map<string, number>(); // edge=1: token -> requests made with it
  let edgeSeq = 0;
  let ports: { http: number; http2: number; https: number | false } = {
    http: cfg.port,
    http2: cfg.port2,
    https: cfg.httpsPort,
  };
  const anchorNow = (): number => o.anchor ?? Math.floor(Date.now() / 3600000) * 3600;

  const fixtureFor = (scale: ScaleName, base: string): Fixture => {
    const key = `${scale}|${base}`;
    let fx = fixtures.get(key);
    if (!fx) {
      fx = generate({ seed: cfg.seed, scale, base, anchor: anchorNow(), user: cfg.user, pass: cfg.pass });
      fixtures.set(key, fx);
    }
    return fx;
  };

  // ---------- accounting ----------
  const log = (e: Omit<RequestEntry, 't'>): void => {
    if (stats.requests.length < REQUEST_LOG_CAP) stats.requests.push({ t: Date.now() - stats.startedAt, ...e });
  };
  /** Counts one API request or stream as in flight; the returned function ends it (once, on the stats object it began on). */
  // Stream timeline (connection audits): one entry per counted stream {id, kind, port, t0 open, t1 close|null, last
  // request, reqs}; an HLS session's t1 is the panel-side end (last request + hlsidle).
  const slot = (
    cls: string,
    info?: { kind: string; port?: number; method?: string; range?: string | null; hls?: boolean },
  ): End => {
    const isApi = API_CLASSES.has(cls),
      isStream = cls === 'stream';
    if (isApi) stats.apiInFlight++;
    let tl: StreamEntry | undefined;
    if (isStream) {
      stats.streamsInFlight++;
      stats.streamOpens++;
      const t0 = Date.now() - stats.startedAt;
      tl = { id: stats.streams.length + 1, kind: '', ...info, t0, t1: null, last: t0, reqs: info?.hls ? 0 : 1 };
      if (stats.streams.length < REQUEST_LOG_CAP) stats.streams.push(tl);
    }
    stats.maxApiConcurrent = Math.max(stats.maxApiConcurrent, stats.apiInFlight);
    stats.maxStreams = Math.max(stats.maxStreams, stats.streamsInFlight);
    stats.maxStreamsPlusApi = Math.max(stats.maxStreamsPlusApi, stats.apiInFlight + stats.streamsInFlight);
    const gen = stats;
    let done = false;
    const end: End = () => {
      if (done) return;
      done = true;
      if (gen !== stats) return;
      if (isApi) stats.apiInFlight--;
      if (tl) {
        stats.streamsInFlight--;
        tl.t1 = Date.now() - stats.startedAt;
      }
    };
    if (tl) {
      const s = tl;
      end.touch = () => {
        if (gen === stats) {
          s.last = Date.now() - stats.startedAt;
          s.reqs++;
        }
      };
      // Client side closed while the panel still counts the stream (tslag): `last` = the close, `closed` = true.
      end.closed = () => {
        if (gen === stats) {
          s.last = Date.now() - stats.startedAt;
          s.closed = true;
        }
      };
    }
    return end;
  };
  /** `lag` (tslag): the panel keeps counting the stream (active_cons, maxconn) for that long after its socket closed. */
  const begin = (cls: string, res: Res, info?: Parameters<typeof slot>[1], lag = 0): void => {
    const end = slot(cls, info);
    if (cls === 'stream') {
      openStreams.add(res);
      res.on('close', () => openStreams.delete(res));
    }
    let fired = false;
    const fin = () => {
      if (fired) return;
      fired = true;
      if (!(lag > 0)) return end();
      end.closed?.();
      setTimeout(end, lag).unref?.();
    };
    res.on('close', fin);
    res.on('finish', fin);
  };

  // HLS sessions. A panel counts an HLS viewer as one connection from the first playlist request until the client stops
  // polling, not per playlist response (server-side HLS sessions outlive the player's stop). One session per
  // (route, credentials, stream id, client address); playlist and segment requests keep it alive; it ends after
  // `hlsidle` ms without a request (default 3 target durations = 6 s). Segment URLs carry the session id like token edges.
  const HLS_IDLE_MS = 6000;
  const hlsSessions = new Map<string, HlsSession>();
  const hlsBySid = new Map<string, HlsSession>();
  let hlsSeq = 0;
  function hlsEnd(s: HlsSession): void {
    clearTimeout(s.timer);
    hlsSessions.delete(s.key);
    hlsBySid.delete(s.sid);
    s.end();
  }
  function hlsTouch(s: HlsSession): void {
    s.end.touch?.();
    clearTimeout(s.timer);
    s.timer = setTimeout(() => hlsEnd(s), s.idleMs);
    s.timer.unref?.();
  }
  function hlsEndAll(): void {
    for (const s of [...hlsSessions.values()]) hlsEnd(s);
  }

  // ---------- body sending: cache, encoding, truncate, drip ----------
  function negotiate(req: Req, t: Toggles): string | null {
    if (t.enc) return t.enc === 'none' ? null : t.enc;
    const ae = String(req.headers['accept-encoding'] ?? '');
    return /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : null;
  }
  const compressSync = (buf: Buffer, enc: string): Buffer =>
    enc === 'br'
      ? zlib.brotliCompressSync(buf, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length },
        })
      : zlib.gzipSync(buf, { level: 5 });
  const compressStream = (enc: string): Transform =>
    enc === 'br'
      ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } })
      : zlib.createGzip({ level: 1 });

  function dripper(kbps: number): Transform {
    const perTick = Math.max(64, Math.floor((kbps * 1000) / 8 / 20)); // 50 ms ticks
    return new Transform({
      transform(chunk: Buffer, _e, cb: TransformCallback) {
        let off = 0;
        const step = (): void => {
          if (off >= chunk.length) return cb();
          this.push(chunk.subarray(off, off + perTick));
          off += perTick;
          setTimeout(step, 50);
        };
        step();
      },
    });
  }
  function truncator(max: number): Transform {
    let n = 0;
    return new Transform({
      transform(chunk: Buffer, _e, cb: TransformCallback) {
        if (n >= max) return cb();
        const take = chunk.subarray(0, max - n);
        n += take.length;
        cb(null, take);
      },
    });
  }

  async function send(req: Req, res: Res, t: Toggles, b: Body): Promise<unknown> {
    const enc = b.raw ? null : negotiate(req, t);
    const headers: OutgoingHttpHeaders = {
      'Content-Type': b.type ?? 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...b.headers,
    };
    if (enc) headers['Content-Encoding'] = enc;
    if (b.head) {
      res.writeHead(b.status ?? 200, headers);
      return res.end();
    }
    let buf: Buffer | null | undefined =
      b.buf ??
      (b.json !== undefined ? Buffer.from(JSON.stringify(b.json)) : b.text !== undefined ? Buffer.from(b.text) : null);
    const cacheable = !buf && b.cacheKey;
    if (cacheable) {
      const key = b.cacheKey!;
      buf = bodyCache.get(key);
      if (!buf) {
        const parts: string[] = [];
        for (const c of b.chunks!) parts.push(c);
        buf = Buffer.from(parts.join(''));
        bodyCache.set(key, buf);
      }
    }
    if (buf) {
      if (b.truncate) buf = buf.subarray(0, Math.floor(buf.length * 0.6));
      let out = buf;
      if (enc) {
        const ck = b.cacheKey && !b.truncate ? `${b.cacheKey}|${enc}` : null;
        out = (ck && bodyCache.get(ck)) || compressSync(buf, enc);
        if (ck) bodyCache.set(ck, out);
      }
      if (!t.drip) {
        headers['Content-Length'] = out.length;
        res.writeHead(b.status ?? 200, headers);
        return res.end(out);
      }
      res.writeHead(b.status ?? 200, headers);
      return pipeline(Readable.from([out]), dripper(Number(t.drip)), res).catch(() => {});
    }
    // Streamed (huge scale): never buffered.
    res.writeHead(b.status ?? 200, headers);
    const chunks = b.chunks!;
    const stages: (Readable | Transform)[] = [
      Readable.from(
        (function* () {
          for (const c of chunks) yield Buffer.from(c);
        })(),
      ),
    ];
    if (b.truncate) stages.push(truncator(4 * 1048576));
    if (enc) stages.push(compressStream(enc));
    if (t.drip) stages.push(dripper(Number(t.drip)));
    return pipeline([...stages, res]).catch(() => {});
  }

  // ---------- media ----------
  const MEDIA = { ts: 'ts_h264_aac.ts', mp4: 'mp4_h264_aac.mp4', mkv: 'webm_vp9_opus.webm' };
  const MIME: Partial<Record<string, string>> & { ts: string; mp4: string; m3u8: string } = {
    ts: 'video/mp2t',
    mp4: 'video/mp4',
    mkv: 'video/x-matroska',
    avi: 'video/x-msvideo',
    m3u8: 'application/vnd.apple.mpegurl',
  };
  let tsBuf: Buffer | undefined;
  let tsTicks: number | undefined;
  const mediaPath = (f: string): string => join(STREAMS, f);

  function serveFile(req: Req, res: Res, file: string, type: string, t: Toggles = {}): unknown {
    const body = (src: Readable): Promise<void> =>
      (t.drip ? pipeline(src, dripper(Number(t.drip)), res) : pipeline(src, res)).catch(() => {});
    const p = mediaPath(file);
    if (!existsSync(p)) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      return res.end('media missing: run pnpm fixtures');
    }
    const size = statSync(p).size;
    const range = req.headers.range;
    const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m && m[1] ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        return res.end();
      }
      res.writeHead(206, { ...h, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return body(createReadStream(p, { start, end }));
    }
    res.writeHead(200, { ...h, 'Content-Length': size });
    if (req.method === 'HEAD') return res.end();
    return body(createReadStream(p));
  }

  /** Endless live MPEG-TS: the fixture file looped, chunked, burst 512 KiB then paced (drip kbps or 4 Mbps). */
  function liveTs(req: Req, res: Res, t: Toggles): unknown {
    const p = mediaPath(MEDIA.ts);
    if (!existsSync(p)) {
      res.writeHead(503);
      return res.end('media missing: run pnpm fixtures');
    }
    tsBuf ??= readFileSync(p);
    res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    const perTick = Math.floor((Number(t.drip ?? 4000) * 1000) / 8 / 20);
    const stallAt = t.tsstall ? Date.now() + Number(t.tsstall) : Infinity;
    const file = tsBuf;
    const ticks = (tsTicks ??= tsLength(file));
    // Each pass of the file runs on the clock of the one before (shiftTs): one endless stream.
    let off = 0,
      pass = 0,
      chunk = file,
      burst = 512 * 1024,
      closed = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    liveConns.add(res);
    const stop = (): void => {
      closed = true;
      clearTimeout(timer);
      liveConns.delete(res);
    };
    res.on('close', stop);
    const tick = (): void => {
      if (closed || Date.now() > stallAt) return; // stalled: nothing more is sent, the socket stays open
      let n = burst || perTick;
      burst = 0;
      let ok = true;
      while (n > 0 && ok) {
        const take = Math.min(n, chunk.length - off);
        ok = res.write(chunk.subarray(off, off + take));
        off = (off + take) % chunk.length;
        if (off === 0) chunk = shiftTs(file, ++pass * ticks);
        n -= take;
      }
      if (!ok)
        res.once('drain', () => {
          timer = setTimeout(tick, 50);
        });
      else timer = setTimeout(tick, 50);
    };
    tick();
  }

  const LIVE_START = Date.now();
  function liveHls(res: Res, prefix: string, sid: string | null): unknown {
    const dir = mediaPath('hls_live_src');
    if (!existsSync(dir)) {
      res.writeHead(503);
      return res.end('media missing: run pnpm fixtures');
    }
    const segs = readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .sort();
    const now = Math.floor((Date.now() - LIVE_START) / 2000) + 6;
    const first = now - 6;
    let out = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:${first}\n#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor(first / segs.length)}\n`;
    for (let i = first; i < now; i++) {
      if (i > first && i % segs.length === 0) out += '#EXT-X-DISCONTINUITY\n';
      out += `#EXTINF:2.0,\n${prefix}/hlsr/${sid ? `${sid}/` : ''}${segs[i % segs.length]}\n`;
    }
    res.writeHead(200, { 'Content-Type': MIME.m3u8, 'Cache-Control': 'no-store' });
    res.end(out);
  }

  // ---------- request handler ----------
  function handler(kind: ServerKind): (req: Req, res: Res) => void {
    return (req, res) => {
      handle(kind, req, res).catch((e: unknown) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end(String((e as { message?: unknown } | null | undefined)?.message ?? e));
        } else res.destroy();
      });
    };
  }

  async function handle(kind: ServerKind, req: Req, res: Res): Promise<unknown> {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/__stats') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      return res.end(JSON.stringify(publicStats()));
    }
    if (url.pathname === '/__drop') {
      // Drops every open stream connection (TS/progressive sockets destroyed, HLS sessions ended); `down=<ms>` also
      // destroys new stream sockets on arrival for that long. Logged as {cls:'drop'}.
      const down = Number(url.searchParams.get('down') ?? 0);
      if (down > 0) downUntil = Date.now() + down;
      log({ cls: 'drop', action: String(openStreams.size + hlsSessions.size) });
      for (const r of [...openStreams]) r.destroy();
      hlsEndAll();
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
      return res.end('ok');
    }
    if (url.pathname === '/youtube/iframe_api') {
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      return res.end(youtubeStub(`http://${req.headers.host}`));
    }
    if (url.pathname === '/youtube/log') {
      log({ cls: 'youtube', action: url.searchParams.get('e') ?? '', id: url.searchParams.get('id') ?? '' });
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
      return res.end();
    }
    if (url.pathname === '/__reset') {
      reset();
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
      return res.end('ok');
    }

    let path = url.pathname,
      t: Toggles = {},
      prefix = '';
    const mx = /^\/x\/([^/]+)(\/.*)$/.exec(path);
    if (mx) {
      t = parseToggles(mx[1]!);
      path = mx[2]!;
      prefix = `/x/${mx[1]}`;
    }
    const proto = kind === 'https' ? 'https' : 'http';
    const hostHeader =
      req.headers.host ?? `${cfg.host}:${kind === 'http2' ? ports.http2 : kind === 'https' ? ports.https : ports.http}`;
    const base = `${proto}://${hostHeader}`;

    if (req.method === 'OPTIONS') {
      stats.preflights++;
      log({ cls: 'preflight' });
      const h =
        t.cors === 'off'
          ? {}
          : {
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, HEAD',
              'Access-Control-Allow-Headers': '*',
            };
      res.writeHead(204, h);
      return res.end();
    }
    if (req.headers['content-type'] || Object.keys(req.headers).some((k) => k.startsWith('x-'))) stats.nonSimple++;
    if (t.cors !== 'off') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Retry-After');
    }

    // Redirects (before any accounting of the target).
    if (t.redirect === 'cross-host' || t.redirect === 'http-edge') {
      const rest = { ...t };
      delete rest.redirect;
      const seg = toggleSeg(rest);
      const target =
        t.redirect === 'cross-host' ? `http://127.0.0.1:${ports.http2}` : `http://${cfg.host}:${ports.http}`;
      log({ cls: 'redirect', action: t.redirect });
      res.writeHead(302, { Location: `${target}${seg ? `/x/${encodeURIComponent(seg)}` : ''}${path}${url.search}` });
      return res.end();
    }
    // Account API requests are in flight from arrival (TTFB included); streams count from open().
    const apiPath = path.replace(/^\/panel(?=\/)/, '');
    const preCls =
      apiPath === '/player_api.php'
        ? 'player_api'
        : apiPath === '/get.php'
          ? 'get.php'
          : apiPath === '/xmltv.php'
            ? 'xmltv.php'
            : /^\/((stalker_portal|install)\/server\/load\.php|(stalker_portal\/)?portal\.php|server\/load\.php)$/.test(
                  path,
                )
              ? 'stalker'
              : null;
    if (preCls) begin(preCls, res);
    if (t.ttfb) await new Promise((r) => setTimeout(r, Number(t.ttfb)));
    if (res.destroyed) return;

    const scale = t.scale === undefined ? cfg.scale : scaleOf(t.scale);
    const fx = fixtureFor(scale, base);
    const cat = fx.catalog;
    const huge = scale === 'huge';
    const credsOk = (u: string | null, p: string | null): boolean => t.auth !== '0' && u === cfg.user && p === cfg.pass;
    const q = url.searchParams;
    const status = t.status ?? 'Active';
    const active = status === 'Active';
    const rateLimited = (cls: string): boolean => {
      if (t.rate !== '429') return false;
      const n = (stats.byClass[`${cls}:seen`] = (stats.byClass[`${cls}:seen`] ?? 0) + 1);
      return n > Number(t.after ?? 0);
    };
    const reply429 = (): Promise<unknown> =>
      send(req, res, t, {
        status: 429,
        type: 'text/plain',
        text: 'Too Many Requests',
        headers: { 'Retry-After': String(t.retry ?? 30) },
        raw: true,
      });
    const ck = (s: string): string => `${scale}|${base}|${t.adult ?? ''}|${t.ignorecat ?? ''}|${t.empty ?? ''}|${s}`;

    // ---------- Xtream API ----------
    if (apiPath === '/player_api.php') {
      const action = q.get('action') ?? '';
      const cls = 'player_api';
      count(action || 'auth');
      log({ cls, action: action || 'auth' });
      if (rateLimited(cls)) return reply429();
      const ok = credsOk(q.get('username'), q.get('password'));
      if (!ok) return send(req, res, t, { json: { user_info: { auth: 0 } } });
      const ctx: PlayerApiContext = {
        user: cfg.user,
        pass: cfg.pass,
        status,
        outputs: t.outputs,
        maxConnections: t.maxcons ? Number(t.maxcons) : 3,
        activeCons: stats.streamsInFlight,
        now: Math.floor(Date.now() / 1000),
        host: new URL(base).hostname,
        port: String(ports.http),
        httpsPort: String(ports.https),
        protocol: proto,
        empty: t.empty,
        ignorecat: t.ignorecat === '1',
        adult: t.adult === '1',
      };
      if (!active && action) return send(req, res, t, { json: [] });
      const isBulk = /^get_(live_streams|vod_streams|series)$/.test(action) && !q.get('category_id');
      if (isBulk && t.bulk === '512')
        return send(req, res, t, {
          status: 512,
          type: 'text/html',
          text: '<html><body>512 Server Error</body></html>',
        });
      const r = fx.playerApi(q, ctx);
      if (r.json !== undefined) return send(req, res, t, { json: r.json });
      const key = ck(`api:${action}:${ctx.ignorecat ? '' : (q.get('category_id') ?? '')}`);
      return send(req, res, t, {
        chunks: r.chunks,
        cacheKey: huge ? null : key,
        truncate: isBulk && t.bulk === 'truncate',
      });
    }
    if (apiPath === '/get.php') {
      count('get.php');
      log({ cls: 'get.php', action: 'get.php' });
      if (rateLimited('get.php')) return reply429();
      if (t.get884) return send(req, res, t, { status: 884, type: 'text/plain', text: '' });
      if (!credsOk(q.get('username'), q.get('password')))
        return send(req, res, t, { status: 401, type: 'text/plain', text: 'Unauthorized' });
      if (!active) return send(req, res, t, { status: 403, type: 'text/plain', text: 'Account expired' });
      const output = q.get('output') === 'm3u8' || q.get('output') === 'hls' ? 'm3u8' : 'ts';
      return send(req, res, t, {
        type: 'application/octet-stream',
        chunks: fx.m3u({ output, adult: t.adult === '1' }),
        cacheKey: huge ? null : ck(`get:${output}`),
      });
    }
    if (apiPath === '/xmltv.php') {
      count('xmltv.php');
      log({ cls: 'xmltv.php', action: 'xmltv.php' });
      if (rateLimited('xmltv.php')) return reply429();
      if (!credsOk(q.get('username'), q.get('password')))
        return send(req, res, t, { status: 401, type: 'text/plain', text: 'Unauthorized' });
      if (!active) return send(req, res, t, { status: 403, type: 'text/plain', text: 'Account expired' });
      return send(req, res, t, {
        type: 'application/xml; charset=utf-8',
        chunks: fx.xmltv(),
        cacheKey: huge ? null : ck('xmltv'),
      });
    }
    if (preCls === 'stalker') {
      const action = `${q.get('type') ?? ''}.${q.get('action') ?? ''}`;
      count(`stalker:${action}`);
      log({ cls: 'stalker', action });
      if (rateLimited('stalker')) return reply429();
      const x = stalkerExtra(req, res, t, path, url, q, action, fx, prefix || '-');
      if (x.done) return x.done(req, res, t);
      const r = fx.stalker(
        q,
        { cookie: req.headers.cookie, authorization: x.authorization },
        { profileStatus: x.profile === undefined ? undefined : Number(x.profile) },
      );
      let json: unknown = r.json;
      if (x.after && r.json && !Array.isArray(r.json.js)) {
        const j: StalkerJson = { js: r.json.js };
        x.after(j);
        json = j;
      }
      return r.text !== undefined
        ? send(req, res, t, { type: 'text/html; charset=utf-8', text: r.text })
        : send(req, res, t, { json, type: 'text/javascript; charset=utf-8' });
    }
    // hint=1: the address itself redirects to the install path (the only request that carries no identity).
    if (path === '/' && t.hint) {
      log({
        cls: 'stalker-hint',
        action: req.headers.cookie || req.headers['x-user-agent'] || req.headers.authorization ? 'identity' : 'clean',
      });
      res.writeHead(302, { Location: `${prefix}/install/c/` });
      return res.end();
    }
    if (path === '/c/' || path === '/stalker_portal/c/' || path === '/c' || path === '/stalker_portal/c') {
      log({ cls: 'portal' });
      return send(req, res, t, {
        type: 'text/html; charset=utf-8',
        text: '<!doctype html><html><head><title>Portal</title><script src="version.js"></script></head><body>stb portal (synthetic)</body></html>',
      });
    }
    if (/^\/(stalker_portal\/)?c\/version\.js$/.test(path))
      return send(req, res, t, { type: 'text/javascript', text: "var ver = '5.6.1';" });

    // ---------- metadata and subtitles (separate "hosts" in reality: not counted against the account) ----------
    if (path.startsWith('/tmdb/3/')) {
      log({ cls: 'tmdb', action: path.slice(8).split('/')[0] });
      bump('tmdb');
      if (rateLimited('tmdb'))
        return send(req, res, t, {
          status: 429,
          json: { status_code: 25, status_message: 'Your request count is over the allowed limit.' },
          headers: { 'Retry-After': String(t.retry ?? 10) },
        });
      const r = fx.tmdb(path.slice(8), q);
      return send(req, res, t, { status: r.status, json: r.json });
    }
    if (path.startsWith('/mdblist/')) {
      log({ cls: 'mdblist' });
      bump('mdblist');
      // Like mdblist.com: no CORS header, so a browser cannot read it.
      res.removeHeader('Access-Control-Allow-Origin');
      res.removeHeader('Access-Control-Expose-Headers');
      const r = fx.mdblist(path.slice(9), q);
      return send(req, res, t, r.json ? { json: r.json } : { status: r.status, type: 'text/html', text: r.text });
    }
    if (path.startsWith('/cinemeta/')) {
      log({ cls: 'cinemeta' });
      bump('cinemeta');
      if (rateLimited('cinemeta')) return reply429();
      const r = fx.cinemeta(dec(path.slice(10)) ?? '');
      return send(req, res, t, { status: r.status, json: r.json, headers: { 'Cache-Control': 'max-age=10800' } });
    }
    if (path.startsWith('/subs/')) {
      log({ cls: 'subs' });
      bump('subs');
      return subs(req, res, t, path.slice(6), q);
    }
    if (path.startsWith('/logos/')) {
      bump('logo');
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': PNG_1X1.length,
        'Cache-Control': 'max-age=86400',
      });
      return res.end(PNG_1X1);
    }
    if (path.startsWith('/lists/')) {
      log({ cls: 'list', action: path.slice(7) });
      bump('list');
      // The account's catalog as a plain M3U (no get.php URL to upgrade from); entries keep the /x/ toggle prefix.
      if (path === '/lists/catalog.m3u') {
        const output = q.get('output') === 'm3u8' ? 'm3u8' : 'ts';
        return send(req, res, t, {
          type: 'audio/x-mpegurl',
          chunks: fixtureFor(scale, base + prefix).m3u({ output }),
          cacheKey: huge ? null : ck(`catalog:${output}:${prefix}`),
        });
      }
      return list(req, res, t, path.slice(7), fx);
    }

    // ---------- streams ----------
    return stream(req, res, t, path, q, fx, cat, prefix);
  }

  function count(action: string): void {
    stats.apiByAction[action] = (stats.apiByAction[action] ?? 0) + 1;
  }
  function bump(cls: string): void {
    stats.byClass[cls] = (stats.byClass[cls] ?? 0) + 1;
  }

  function subs(req: Req, res: Res, t: Toggles, rest: string, q: URLSearchParams): unknown {
    if (rest === 'search') {
      const imdb = q.get('imdb') ?? '';
      if (!/^tt\d+$/.test(imdb)) return send(req, res, t, { json: [] });
      const langs = (q.get('langs') ?? 'it,en').split(',');
      return send(req, res, t, {
        json: langs.flatMap((l) => [
          { id: `${imdb}.${l}`, lang: l, format: 'vtt', label: `${l.toUpperCase()} (synthetic)` },
          { id: `${imdb}.${l}`, lang: l, format: 'srt', label: `${l.toUpperCase()} SRT` },
        ]),
      });
    }
    const m = /^(?:file\/)?([\w.-]+)\.(srt|vtt)$/.exec(rest);
    if (!m) return send(req, res, t, { status: 404, type: 'text/plain', text: 'not found' });
    const cues: [number, number, string][] = [
      [1, 4, 'Prima riga sintetica'],
      [5, 8, 'Seconda riga\ncon due righe'],
      [9, 12, `Fonte ${m[1]}`],
    ];
    const ts = (s: number, sep: string): string => `00:00:${String(s).padStart(2, '0')}${sep}000`;
    const body =
      m[2] === 'vtt'
        ? `WEBVTT\n\n${cues.map(([a, b, x]) => `${ts(a, '.')} --> ${ts(b, '.')}\n${x}`).join('\n\n')}\n`
        : `${cues.map(([a, b, x], k) => `${k + 1}\n${ts(a, ',')} --> ${ts(b, ',')}\n${x}`).join('\n\n')}\n`;
    return send(req, res, t, {
      type: m[2] === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8',
      text: body,
    });
  }

  function list(req: Req, res: Res, t: Toggles, name: string, fx: Fixture): unknown {
    if (name === 'plain.m3u') {
      const b = fx.base;
      const body = [
        '#EXTM3U',
        '#PLAYLIST:Mock Plain TV',
        `#EXTINF:-1 tvg-id="plain.one" tvg-logo="${b}/logos/a/plain1.png" group-title="Plain",Plain One`,
        `${b}/media/live.ts`,
        `#EXTINF:-1 tvg-id="plain.hls" group-title="Plain",Plain HLS`,
        `${b}/media/hls/index.m3u8`,
        `#EXTINF:-1 group-title="Plain Movies",Plain Movie (2020)`,
        `${b}/media/movie.mp4`,
        '',
      ].join('\n');
      return send(req, res, t, { type: 'audio/x-mpegurl', text: body });
    }
    if (name === 'bom-crlf.m3u')
      return send(req, res, t, {
        type: 'audio/x-mpegurl',
        chunks: fx.m3u({ bomCrlf: true, header: 'tvg' }),
        cacheKey: fx.scale === 'huge' ? null : `${fx.scale}|${fx.base}|list:bom`,
      });
    const p = join(CORPUS, name);
    if (/^[\w.-]+\.m3u8?$/.test(name) && existsSync(p))
      return send(req, res, t, { type: 'audio/x-mpegurl', buf: readFileSync(p) });
    return send(req, res, t, { status: 404, type: 'text/plain', text: 'not found' });
  }

  function stream(
    req: Req,
    res: Res,
    t: Toggles,
    path: string,
    q: URLSearchParams,
    fx: Fixture,
    cat: FixtureCatalog,
    prefix: string,
  ): unknown {
    if (Date.now() < downUntil && !path.startsWith('/logos/')) {
      log({ cls: 'stream', action: 'down', status: 0 });
      return req.socket.destroy();
    }
    const port = req.socket.localPort;
    const decoded = path.split('/').slice(1).map(dec);
    // Every part decoded (checked below, before any is read).
    const segs = decoded as string[];
    const okCreds = (u: string | null | undefined, p: string | null | undefined): boolean =>
      t.auth !== '0' && ((u === cfg.user && p === cfg.pass) || (u === 'stbuser' && p === 'stbpass'));
    const deny = (code: number, msg: string): void => {
      log({ cls: 'stream', action: 'denied', status: code });
      res.writeHead(code, { 'Content-Type': 'text/plain' });
      res.end(msg);
    };
    const admit = (kindTag: string): boolean => {
      if (t.maxconn && stats.streamsInFlight >= Number(t.maxconn)) {
        stats.stream458++;
        log({ cls: 'stream', action: kindTag, status: 458 });
        res.writeHead(458, { 'Content-Type': 'text/plain' });
        res.end('Max connections reached');
        return false;
      }
      if (t.status && t.status !== 'Active') {
        deny(403, 'Account expired');
        return false;
      }
      return true;
    };
    const open = (kindTag: string): boolean => {
      if (!admit(kindTag)) return false;
      begin(
        'stream',
        res,
        { kind: kindTag, port, method: req.method, range: req.headers.range ?? null },
        Number(t.tslag) || 0,
      );
      log({ cls: 'stream', action: kindTag });
      return true;
    };
    /** HLS playlist: joins the client's session for this stream, or opens a new one (maxconn/458 apply to new sessions only). */
    const openHls = (kindTag: string, streamKey: string): string | null => {
      const key = `${kindTag}|${streamKey}|${req.socket.remoteAddress ?? ''}`;
      let s = hlsSessions.get(key);
      if (s) {
        bump('playlist');
        hlsTouch(s);
        return s.sid;
      }
      if (!admit(kindTag)) return null;
      const idle = Number(t.hlsidle);
      s = {
        key,
        sid: `s${(++hlsSeq).toString(36)}`,
        end: slot('stream', { kind: kindTag, port, hls: true }),
        timer: undefined,
        idleMs: idle > 0 ? idle : HLS_IDLE_MS,
      };
      hlsSessions.set(key, s);
      hlsBySid.set(s.sid, s);
      hlsTouch(s);
      log({ cls: 'stream', action: kindTag });
      return s.sid;
    };
    if (decoded.some((s) => s === null)) return deny(400, 'bad path');
    // The panel's streaming edge: a token URL that counts nothing (edge=1); edge401=<n>: the token expires.
    if (segs[0] === 'edge' && segs.length === 4 && edgeTokens.has(segs[1]!)) {
      const n = edgeTokens.get(segs[1]!)! + 1;
      edgeTokens.set(segs[1]!, n);
      bump('edge');
      if (t.edge401 && n > Number(t.edge401)) {
        log({ cls: 'edge', status: 401 });
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        return res.end('Token expired');
      }
      log({ cls: 'edge', range: req.headers.range ?? null });
      const ext = /\.(\w+)$/.exec(segs[3]!)?.[1] ?? 'mp4';
      return serveFile(req, res, ext === 'mkv' ? MEDIA.mkv : MEDIA.mp4, MIME[ext] ?? 'application/octet-stream', t);
    }
    // HLS segments of the live playlist (no credentials, like token edges).
    if (segs[0] === 'hlsr' && segs.length === 3 && /^s[0-9a-z]+$/.test(segs[1]!) && /^[\w.-]+\.ts$/.test(segs[2]!)) {
      const s = hlsBySid.get(segs[1]!);
      if (s) hlsTouch(s);
      bump('segment');
      return serveFile(req, res, join('hls_live_src', segs[2]!), MIME.ts);
    }
    if (segs[0] === 'hlsr' && segs.length === 2 && /^[\w.-]+\.ts$/.test(segs[1]!)) {
      bump('segment');
      return serveFile(req, res, join('hls_live_src', segs[1]!), MIME.ts);
    }
    if (segs[0] === 'media') {
      const name = segs.slice(1).join('/');
      if (name === 'live.ts') return open('media') && liveTs(req, res, t);
      if (name === 'hls/index.m3u8') {
        const sid = openHls('media-hls', 'media');
        return sid !== null && liveHls(res, prefix, sid);
      }
      if (name === 'movie.mp4') return open('media') && serveFile(req, res, MEDIA.mp4, MIME.mp4);
      if (name === 'catchup.ts' || /^series\/|^\d+\.\w+$/.test(name))
        return open('media') && serveFile(req, res, MEDIA.ts, MIME.ts);
      return deny(404, 'not found');
    }
    if (segs[0] === 'play' && segs[1] === 'live.php') {
      if (!q.get('mac') || decodeURIComponent(q.get('mac')!).toUpperCase() !== STALKER_MAC)
        return deny(403, 'forbidden');
      if (cat.ids.liveIndex(Number(q.get('stream'))) < 0) return deny(404, 'not found');
      return open('live') && liveTs(req, res, t);
    }
    if (segs[0] === 'streaming' && segs[1] === 'timeshift.php') {
      if (!okCreds(q.get('username'), q.get('password'))) return deny(401, 'Unauthorized');
      if (cat.ids.liveIndex(Number(q.get('stream'))) < 0) return deny(404, 'not found');
      return open('timeshift') && serveFile(req, res, MEDIA.ts, MIME.ts);
    }
    const s = segs[0] === 'panel' ? segs.slice(1) : segs;
    const kindSeg = s[0];
    if (kindSeg !== undefined && ['live', 'movie', 'series'].includes(kindSeg) && s.length === 4) {
      if (!okCreds(s[1], s[2])) return deny(401, 'Unauthorized');
      const m = /^(\d+)(?:-\d+)?(?:\.([\w\]]+))?$/.exec(s[3]!);
      if (!m) return deny(404, 'not found');
      const id = Number(m[1]),
        ext = m[2] ?? (kindSeg === 'live' ? 'ts' : 'mp4');
      if (kindSeg === 'live') {
        if (cat.ids.liveIndex(id) < 0) return deny(404, 'not found');
        if (ext === 'm3u8') {
          if (t.outputs === 'lying') return deny(404, 'format not available');
          const sid = openHls('live-hls', `${s[1]}|${s[2]}|${id}`);
          return sid !== null && liveHls(res, prefix, sid);
        }
        return open('live') && liveTs(req, res, t);
      }
      if (kindSeg === 'movie' && cat.ids.vodIndex(id) < 0) return deny(404, 'not found');
      if (kindSeg === 'series' && !cat.ids.episodeIndex(id)) return deny(404, 'not found');
      if (t.edge === '1') {
        // XC_VM: the panel registers a connection for every redirect it hands out.
        if (!open(`${kindSeg}-redirect`)) return;
        const token = `k${(++edgeSeq).toString(36)}`;
        edgeTokens.set(token, 0);
        const rest = { ...t };
        delete rest.edge;
        delete rest.tslag;
        const seg = toggleSeg(rest);
        res.writeHead(302, {
          Location: `http://${cfg.host}:${ports.http2}${seg ? `/x/${encodeURIComponent(seg)}` : ''}/edge/${token}/${kindSeg}/${id}.${ext}`,
        });
        return res.end();
      }
      const file = ext === 'mkv' ? MEDIA.mkv : MEDIA.mp4;
      return open(kindSeg) && serveFile(req, res, file, MIME[ext] ?? 'application/octet-stream', t);
    }
    if (kindSeg === 'timeshift' && s.length === 6) {
      if (!okCreds(s[1], s[2])) return deny(401, 'Unauthorized');
      if (!/^\d+$/.test(s[3]!) || !/^\d{4}-\d{2}-\d{2}:\d{2}-\d{2}$/.test(s[4]!)) return deny(400, 'bad timeshift');
      const m = /^(\d+)\.(ts|m3u8)$/.exec(s[5]!);
      if (!m || cat.ids.liveIndex(Number(m[1])) < 0) return deny(404, 'not found');
      return open('timeshift') && serveFile(req, res, MEDIA.ts, MIME.ts);
    }
    if (s.length === 3 && /^\d+$/.test(s[2]!)) {
      // short /U/P/ID = live
      if (!okCreds(s[0], s[1])) return deny(401, 'Unauthorized');
      if (cat.ids.liveIndex(Number(s[2])) < 0) return deny(404, 'not found');
      return open('live') && liveTs(req, res, t);
    }
    log({ cls: 'other', status: 404 });
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }

  // ---------- Stalker toggles (see README) ----------
  // Per toggle prefix: the tokens given so far (`gen`), the calls made with the current one, and whether do_auth passed.
  const stalkerState = new Map<string, { gen: number; calls: number; loggedIn: boolean }>();
  const STALKER_LINKS: Partial<Record<string, (u: string) => string>> = {
    quoted: (u) => `ffmpeg "${u}"`,
    ffrt: (u) => `ffrt3 ${u}`,
    auto: (u) => `auto ${u}`,
    plain: (u) => u,
    relative: (u) => `ffmpeg ${new URL(u).pathname}`,
    file: () => 'ffmpeg file:///etc/hosts',
    rtmp: () => 'ffmpeg rtmp://h.example.test/x',
    args: (u) => `ffmpeg ${u} -i other`,
    local: () => 'ffmpeg http://localhost/ch/1_',
    away: () => `ffmpeg http://cdn.example.test/play/live.php?mac=${STALKER_MAC}&stream=1`,
    cdn: () => 'ffmpeg http://cdn.example.test/live/1.ts?play_token=synthetic',
  };
  /** `done`: answers the request itself. Otherwise the fixture answers, with this `authorization` and `profile`. */
  function stalkerExtra(
    req: Req,
    res: Res,
    t: Toggles,
    path: string,
    url: URL,
    q: URLSearchParams,
    action: string,
    fx: Fixture,
    key: string,
  ): StalkerExtra {
    const st = stalkerState.get(key) ?? { gen: 0, calls: 0, loggedIn: false };
    stalkerState.set(key, st);
    const answer = (js: unknown): StalkerExtra => ({
      done: (rq, rs, tt) => send(rq, rs, tt, { json: { js } }),
    });
    const text = (body: string | undefined, status = 200): StalkerExtra => ({
      done: (rq, rs, tt) => send(rq, rs, tt, { status, type: 'text/html; charset=utf-8', text: body }),
    });
    const go = (location: string): StalkerExtra => ({
      done: () => {
        res.writeHead(302, { Location: location });
        res.end();
      },
    });
    const on = !t.on || t.on === action;
    const rest = (p: string): string => `${key === '-' ? '' : key}${p}${url.search}`;
    if (
      t.ep &&
      path !==
        (
          {
            load: '/server/load.php',
            portal: '/portal.php',
            stalker: '/stalker_portal/server/load.php',
            install: '/install/server/load.php',
          } as Partial<Record<string, string>>
        )[t.ep]
    )
      return text('not found', 404);
    if (t.hop === 'loop') return go(rest(path));
    if (t.hop && path === '/server/load.php') return go(rest('/stalker_portal/server/load.php'));
    if (t.to2 && on) return go(`http://127.0.0.1:${ports.http2}${path}${url.search}`);
    if (t.code && on) return text('refused', Number(t.code));
    if (t.body && on)
      return text(
        (
          {
            html: '<html><body>{"not":"a portal"}</body></html>',
            empty: '',
            bad: '{"js":{"data":[',
            refused: 'Authorization failed.',
            nojs: '{"result":1}',
          } as Partial<Record<string, string>>
        )[t.body],
      );
    if (t.macq && /\.(handshake|get_profile|do_auth|create_link)$/.test(action) && q.get('mac') !== STALKER_MAC)
      return text('');
    const rotates = t.expire !== undefined || t.cookie || t.rotate; // otherwise one token that never ends
    if (action === 'stb.handshake') {
      st.gen++;
      st.calls = 0;
      st.loggedIn = false;
      if (t.cookie)
        res.setHeader('Set-Cookie', [
          `PHPSESSID=s${st.gen}; expires=Wed, 21 Oct 2037 07:28:00 GMT; path=/`,
          'mac=evil; path=/',
        ]);
      return {
        authorization: undefined,
        after: (r) => {
          if (rotates) r.js.token = `${String(r.js.token)}-${st.gen}`;
        },
      };
    }
    // A rotating token ends with the next handshake, and after `expire` calls (get_profile and do_auth do not count).
    const m = /^(Bearer [A-Z0-9]+)-(\d+)$/.exec(req.headers.authorization ?? '');
    let authorization = req.headers.authorization;
    if (m) {
      const session = /^stb\./.test(action);
      if (!session) st.calls++;
      authorization =
        Number(m[2]) !== st.gen || (t.expire !== undefined && !session && st.calls > Number(t.expire))
          ? undefined
          : m[1];
    }
    if (t.cookie && !new RegExp(`PHPSESSID=s${st.gen}(;|$)`).test(req.headers.cookie ?? '')) authorization = undefined;
    if (
      !fx.stalker(new URLSearchParams('type=stb&action=get_profile'), { cookie: req.headers.cookie, authorization })
        .json
    )
      return { authorization };
    if (action === 'stb.get_profile') {
      if (t.device && q.get('device_id') !== 'typed-device')
        return answer({ status: 1, msg: 'Device conflict - device_id mismatch', block_msg: '' });
      return {
        authorization,
        profile: t.login ? (st.loggedIn && q.get('auth_second_step') === '1' ? '0' : '2') : t.profile,
      };
    }
    if (action === 'stb.do_auth') {
      st.loggedIn = q.get('login') === 'stbuser' && q.get('password') === 'stbpass';
      return answer(st.loggedIn);
    }
    if (t.noall && action === 'itv.get_all_channels') return answer(false);
    if (t.nosec && action === 'series.get_categories') return answer(false);
    if (/\.get_ordered_list$/.test(action) && !q.get('movie_id')) {
      if (t.repeat) {
        q.set('p', '1');
        return {
          authorization,
          after: (r) => {
            r.js.total_items = 9999;
          },
        };
      }
      if (t.total === 'none')
        return {
          authorization,
          after: (r) => {
            r.js = r.js.data as Record<string, unknown>;
          },
        };
      // total=<n>: endless pages of synthetic rows.
      if (t.total)
        return answer({
          total_items: Number(t.total),
          max_page_items: 14,
          data: Array.from({ length: 14 }, (_, i) => ({
            id: `${q.get('category') ?? ''}x${(Number(q.get('p')) - 1) * 14 + i}`,
            name: `Row ${i}`,
            cmd: '/media/1.mpg',
          })),
        });
    }
    if (action === 'vod.get_ordered_list' && q.get('movie_id')) {
      const movie = q.get('movie_id'),
        season = q.get('season_id'),
        ep = q.get('episode_id');
      const data =
        !season || season === '0'
          ? [
              { id: `${movie}-s0`, name: 'Specials' },
              { id: `${movie}-s1`, name: 'Season 1', description: 'A synthetic show.' },
            ]
          : !ep || ep === '0'
            ? Array.from({ length: 16 }, (_, i) => ({
                id: `${season}-e${i + 1}`,
                series_number: i + 1,
                series_name: `Part ${i + 1}`,
              })).slice((Number(q.get('p')) - 1) * 14, Number(q.get('p')) * 14)
            : [{ id: `file-${ep}`, name: 'HD', cmd: `/media/file_${ep.replace(/\W/g, '')}.mpg` }];
      return answer({
        total_items: season && season !== '0' && (!ep || ep === '0') ? 16 : data.length,
        max_page_items: 14,
        data,
      });
    }
    const hour = Math.floor(Date.now() / 3600000) * 3600;
    if (action === 'itv.get_short_epg')
      return answer([
        { id: '1', name: 'Now', descr: 'On air', start_timestamp: hour, stop_timestamp: hour + 3600 },
        { id: '2', name: 'Next', start_timestamp: String(hour + 3600), stop_timestamp: String(hour + 7200) },
        { id: '3', name: 'No times', time: '2026-01-01 10:00:00' },
      ]);
    if (action === 'epg.get_simple_data_table') {
      // 24 one-hour programmes that end with the running hour, two pages.
      const all = Array.from({ length: 24 }, (_, i) => ({
        id: `${9000 + i}_${q.get('ch_id')}`,
        start_timestamp: hour - (23 - i) * 3600,
        stop_timestamp: hour - (22 - i) * 3600,
        mark_archive: 1,
      }));
      return answer({
        total_items: 24,
        max_page_items: 14,
        data: all.slice((Number(q.get('p')) - 1) * 14, Number(q.get('p')) * 14),
      });
    }
    if (/\.create_link$/.test(action)) {
      log({
        cls: 'create_link',
        action: `${q.get('type')}|${q.get('series')}|${q.get('cmd')!.replace(STALKER_MAC, '{mac}')}`,
      });
      if (q.get('type') === 'tv_archive')
        return answer({ cmd: `ffmpeg http://${req.headers.host}/media/catchup.ts?play_token=synthetic`, error: '' });
      if (t.link === 'none') return answer({ cmd: '', error: '' });
      if (/^(nothing_to_play|link_fault|other)$/.test(t.link ?? ''))
        return answer({ cmd: '', error: t.link === 'other' ? `<b>portal text ${STALKER_MAC}</b>` : t.link });
      if (t.link)
        return {
          authorization,
          after: (r) => {
            r.js.cmd = STALKER_LINKS[t.link!]!(String(r.js.cmd).replace('ffmpeg ', ''));
          },
        };
    }
    return { authorization, profile: t.profile };
  }

  function publicStats(): MockStats {
    const { apiInFlight, streamsInFlight, startedAt, ...rest } = stats;
    const byClass = Object.fromEntries(Object.entries(rest.byClass).filter(([k]) => !k.endsWith(':seen')));
    return {
      ...rest,
      byClass,
      inFlight: { api: apiInFlight, streams: streamsInFlight },
      max: { api: rest.maxApiConcurrent, streams: rest.maxStreams, streamsPlusApi: rest.maxStreamsPlusApi },
    };
  }
  /** New counters; requests in flight at reset time keep decrementing the old object only. */
  function reset(): void {
    hlsEndAll();
    downUntil = 0;
    stats = newStats();
    stalkerState.clear();
  }

  // ---------- servers ----------
  const servers: (Server | HttpsServer)[] = [];
  const listen = (srv: Server | HttpsServer, port: number): Promise<number> =>
    new Promise((ok, ko) => {
      srv.once('error', ko);
      srv.listen(port, () => {
        srv.off('error', ko);
        ok((srv.address() as AddressInfo).port);
      });
    });
  const s1 = createServer(handler('http'));
  servers.push(s1);
  ports.http = await listen(s1, cfg.port);
  const s2 = createServer(handler('http2'));
  servers.push(s2);
  ports.http2 = await listen(s2, cfg.port2);
  let httpsUrl: string | null = null;
  if (cfg.httpsPort !== false) {
    const c = cert();
    if (c) {
      const s3 = createHttps(c, handler('https'));
      servers.push(s3);
      ports.https = await listen(s3, cfg.httpsPort);
      httpsUrl = `https://${cfg.host}:${ports.https}`;
    }
  }
  for (const s of servers) s.keepAliveTimeout = 1000;

  return {
    url: `http://${cfg.host}:${ports.http}`,
    url2: `http://127.0.0.1:${ports.http2}`,
    httpsUrl,
    ports: { ...ports },
    creds: { user: cfg.user, pass: cfg.pass },
    stats: () => publicStats(),
    reset,
    fixture: (scale = cfg.scale) => fixtureFor(scale, `http://${cfg.host}:${ports.http}`),
    async close() {
      hlsEndAll();
      for (const r of liveConns) r.destroy();
      await Promise.all(
        servers.map(
          (s) =>
            new Promise<void>((ok) => {
              s.close(() => ok());
              s.closeAllConnections?.();
            }),
        ),
      );
    },
  };
}

/** A stand-in for YouTube's IFrame Player API (the parts @monktv/player uses). Its player is an <iframe srcdoc> with a
 *  moving picture and the video id, and YouTube's chrome where the real one draws it: a title bar along the frame's top
 *  edge and a logo at its bottom right (data-yt-chrome; the app must keep both outside its box); it acts like the real one per window.__ytMode and beacons play, mute, unmute and
 *  destroy to `base`/youtube/log, so the mock's request log orders them against stream requests. */
function youtubeStub(base: string): string {
  return `(function () {
  var beacon = function (e, id) { new Image().src = ${JSON.stringify(base)} + '/youtube/log?e=' + e + '&id=' + id + '&n=' + Math.random(); };
  function Player(el, o) {
    var mode = window.__ytMode || 'ok', id = o.videoId, first = true, ev = o.events || {}, self = this, gone = false;
    var f = document.createElement('iframe');
    f.setAttribute('data-yt-stub', '1');
    f.style.cssText = 'border:0;width:100%;height:100%;display:block';
    var page = function (v) {
      return '<body style="margin:0;background:#000;overflow:hidden"><div id="c" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:bold 28px sans-serif;color:#fff">YouTube ' + v + '</div><div data-yt-chrome="title" style="position:absolute;left:0;right:0;top:0;height:48px;background:#c00;color:#fff;font:20px sans-serif;padding:12px">Trailer title · Channel</div><div data-yt-chrome="logo" style="position:absolute;right:12px;bottom:12px;height:36px;padding:0 10px;background:#c00;color:#fff;font:bold 20px/36px sans-serif">YouTube</div><script>var h=0;setInterval(function(){h=(h+7)%360;document.getElementById("c").style.background="hsl("+h+",70%,35%)"},50)<\\/script></body>';
    };
    f.srcdoc = page(id);
    el.parentNode.replaceChild(f, el);
    var later = function (fn, ms) { setTimeout(function () { if (!gone) fn(); }, ms); };
    beacon(o.playerVars && o.playerVars.mute ? 'mute' : 'unmute', id);
    if (mode === 'error153') later(function () { ev.onError && ev.onError({ data: 153 }); }, 50);
    else if (mode !== 'never-ready') later(function () { ev.onReady && ev.onReady({ target: self }); ev.onStateChange && ev.onStateChange({ data: 5 }); }, 50);
    var since = 0;
    this.getIframe = function () { return f; };
    this.getDuration = function () { return 90; };
    this.getCurrentTime = function () { return since ? (Date.now() - since) / 1000 : 0; };
    this.playVideo = function () {
      if (mode === 'error150-first' && first) { first = false; return later(function () { ev.onError && ev.onError({ data: 150 }); }, 30); }
      beacon('play', id);
      later(function () { since = Date.now(); ev.onStateChange && ev.onStateChange({ data: 1 }); }, 100);
    };
    this.cueVideoById = function (v) { id = v; first = false; f.srcdoc = page(v); later(function () { ev.onStateChange && ev.onStateChange({ data: 5 }); }, 50); };
    this.mute = function () { beacon('mute', id); };
    this.unMute = function () { beacon('unmute', id); };
    this.destroy = function () { if (gone) return; gone = true; beacon('destroy', id); f.remove(); };
  }
  window.YT = { Player: Player };
  setTimeout(function () { window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(); }, 0);
})();
`;
}

function cert(): { key: Buffer; cert: Buffer } | null {
  const dir = join(HERE, '.certs');
  const key = join(dir, 'key.pem'),
    crt = join(dir, 'cert.pem');
  try {
    if (!existsSync(key)) {
      mkdirSync(dir, { recursive: true });
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          key,
          '-out',
          crt,
          '-days',
          '30',
          '-subj',
          '/CN=localhost',
        ],
        { stdio: 'ignore' },
      );
    }
    return { key: readFileSync(key), cert: readFileSync(crt) };
  } catch {
    return null;
  }
}

// ---------- CLI ----------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const arg = <T>(k: string, d: T): string | T | undefined => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1] : d;
  };
  const m = await startMock({
    scale: scaleOf(String(arg('scale', 'small'))),
    port: Number(arg('port', 4100)),
    port2: Number(arg('port2', 4101)),
    httpsPort: Number(arg('https-port', 4543)),
  });
  console.log(
    `iptv-mock scale=${arg('scale', 'small')} ${m.url} ${m.url2} ${m.httpsUrl ?? '(no https)'} user=u1 pass=***`,
  );
  const shutdown = async () => {
    await m.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
