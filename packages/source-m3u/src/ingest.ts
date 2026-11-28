// Single-pass M3U ingest (DESIGN §2.7, §2.8): text pieces in, sink operations out. Synchronous and allocation-light:
// the driver (sync.ts) decodes bytes, feeds `text()`, then awaits the queued sink operations (backpressure).
// One download feeds live, movie, series (derived from episodes) and the episode sink in the same pass.
import {
  Ext, RowFlag, buildFromTemplate, extFromString, isSeparatorName, parseXtreamStreamPath, ridFromM3uEntry, ridFromSeriesName, templateOf,
} from '@tuo/source-core';
import type {
  CatalogSinks, Category, CatchupSpec, EpisodeRow, IngestLimits, LiveRow, Locator, MediaKind, MovieRow, PlayExtras, RemoteId,
  SeriesRow, SyncReport, UrlTemplate,
} from '@tuo/source-core';
import { scanLine, splitOpt, splitPipe } from './scan';
import type { Attrs } from './scan';

/** Lines longer than this (UTF-16 code units) are skipped and counted. */
export const MAX_LINE = 65536;

export type SinkOp =
  | { t: 'cats'; kind: MediaKind; cats: Category[] }
  | { t: 'rows'; kind: MediaKind; rows: (LiveRow | MovieRow | SeriesRow)[]; extras?: Map<RemoteId, PlayExtras> }
  | { t: 'eps'; series: RemoteId; rows: EpisodeRow[] };

export interface IngestStats { lines: number; entries: number; longLines: number; missingUrl: number; noExtinf: number;
  noSink: number; episodesSkipped: number; episodes: number }

interface KindState {
  cats: Map<string, number>; catList: Category[]; catsSent: number;
  batch: (LiveRow | MovieRow | SeriesRow)[]; extras: Map<RemoteId, PlayExtras> | undefined;
  rows: number; seen: number; capped: boolean; capBy: number; rids: Map<string, number>;
}

const PATH_KIND = /\/(live|movie|series)\//i;
const SE_RE = /\bS(\d{1,3})\s*[._-]?\s*E(\d{1,4})\b/i;
const YEAR_RE = /\(((?:19|20)\d\d)\)/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const TRAIL_SEP = /[\s\-–—:|.,_]+$/;
const LEAD_SEP = /^[\s\-–—:|.,_]+/;
const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];

/** Resolves a relative playlist entry against the playlist URL (http/https only). */
export function resolveUrl(u: string, base: string | undefined): string {
  if (!base || SCHEME.test(u)) return u;
  const m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)/i.exec(base);
  if (!m) return u;
  if (u.slice(0, 2) === '//') return `${m[1]}${u}`;
  if (u.charAt(0) === '/') return `${m[1]}//${m[2]}${u}`;
  const dir = (m[3] ?? '').replace(/[^/]*$/, '') || '/';
  const segs = (dir + u).split('/');
  const out: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i] as string;
    if (s === '..') { if (out.length > 1) out.pop(); } else if (s !== '.' || i === segs.length - 1) out.push(s === '.' ? '' : s);
  }
  return `${m[1]}//${m[2]}${out.join('/')}`;
}

function extOfUrl(u: string): number {
  let end = u.length;
  const q = u.indexOf('?'), h = u.indexOf('#');
  if (q >= 0) end = q;
  if (h >= 0 && h < end) end = h;
  const p = u.slice(0, end);
  const last = p.slice(p.lastIndexOf('/') + 1);
  const dot = last.lastIndexOf('.');
  if (dot < 0) return 0;
  const e = last.slice(dot + 1);
  return /^[a-z0-9]{1,5}$/i.test(e) ? extFromString(e) : 0;
}

/**
 * Xtream-shaped URL whose extension `templateOf` refuses as a literal (panel junk such as `.null]`): the suffix after
 * the id is kept literally in the pattern, so the credentials still move out of the row. Lossless or null.
 */
function junkTemplate(url: string): ReturnType<typeof templateOf> {
  const x = parseXtreamStreamPath(url);
  if (!x || /[?#]/.test(url)) return null;
  const last = url.slice(url.lastIndexOf('/') + 1);
  const id = String(x.id);
  if (last.slice(0, id.length) !== id) return null;
  const suffix = last.slice(id.length);
  const pattern = `{base}${x.kind ? `/${x.kind}` : ''}/{u}/{p}/{id}${suffix}`;
  const pair = { u: x.u, p: x.p };
  if (buildFromTemplate({ pattern, base: x.base }, x.id, '', pair) !== url) return null;
  const out: NonNullable<ReturnType<typeof templateOf>> = { pattern, base: x.base, pair, id: x.id, ext: Ext.other };
  if (x.kind) out.kind = x.kind;
  return out;
}

const int = (v: string | undefined): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = parseInt(v, 10);
  return isFinite(n) ? n : undefined;
};

const CATCHUP: Record<string, CatchupSpec['type']> = {
  default: 'default', append: 'append', shift: 'shift', timeshift: 'shift', xc: 'xtream', xtream: 'xtream',
  flussonic: 'flussonic', 'flussonic-hls': 'flussonic', 'flussonic-ts': 'flussonic', fs: 'flussonic',
};

export interface Ingest {
  text(piece: string): void;
  end(): void;
  take(): SinkOp[];
  epgUrls(): string[];
  reports(kinds: readonly MediaKind[], ms: number): SyncReport[];
  readonly stats: IngestStats;
}

export function createIngest(sinks: CatalogSinks, limits: IngestLimits, baseUrl?: string): Ingest {
  const batchRows = Math.max(1, Math.min(1000, limits.batchRows || 1000));
  const st = {} as Record<MediaKind, KindState>;
  for (const k of KINDS) {
    st[k] = { cats: new Map(), catList: [], catsSent: 0, batch: [], extras: undefined, rows: 0, seen: 0, capped: false, capBy: 0, rids: new Map() };
  }
  const stats: IngestStats = { lines: 0, entries: 0, longLines: 0, missingUrl: 0, noExtinf: 0, noSink: 0, episodesSkipped: 0, episodes: 0 };
  const queue: SinkOp[] = [];
  const templates = new Map<string, UrlTemplate>();
  const pairs: { u: string; p: string }[] = [];
  const series = new Map<string, number | null>();
  const epRids = new Map<string, number>();
  const epg: string[] = [];
  let epSeries: RemoteId | undefined, epBuf: EpisodeRow[] = [];
  let carry = '', skipping = false, started = false;
  let inf: string | null = null, grp: string | undefined, vlc: string[] | undefined, kodi: string[] | undefined, xhttp: string | undefined;
  let total = 0;

  const capOf = (k: MediaKind): number => limits.maxRows[k];
  const admit = (k: MediaKind): boolean => {
    const s = st[k];
    s.seen++;
    if (s.rows >= capOf(k)) { s.capped = true; s.capBy = capOf(k); return false; }
    if (limits.maxTotalRows !== undefined && total >= limits.maxTotalRows) { s.capped = true; s.capBy = s.rows; return false; }
    return true;
  };

  function category(k: MediaKind, name: string | undefined): number[] {
    if (!name) return [];
    const s = st[k];
    let i = s.cats.get(name);
    if (i === undefined) {
      i = s.catList.length;
      s.cats.set(name, i);
      s.catList.push({ rid: name, name, order: i });
    }
    return [i];
  }

  function flush(k: MediaKind): void {
    const s = st[k];
    if (!s.batch.length) return;
    if (s.catList.length > s.catsSent) { queue.push({ t: 'cats', kind: k, cats: s.catList.slice() }); s.catsSent = s.catList.length; }
    const op: SinkOp = { t: 'rows', kind: k, rows: s.batch };
    if (s.extras) op.extras = s.extras;
    queue.push(op);
    s.batch = [];
    s.extras = undefined;
  }

  function push(k: MediaKind, row: LiveRow | MovieRow | SeriesRow, ex: PlayExtras | undefined): void {
    const s = st[k];
    if (ex) (s.extras || (s.extras = new Map())).set(row.rid, ex);
    s.batch.push(row);
    s.rows++;
    total++;
    if (s.batch.length >= batchRows) flush(k);
  }

  function flushEps(): void {
    if (epSeries !== undefined && epBuf.length) queue.push({ t: 'eps', series: epSeries, rows: epBuf });
    epBuf = [];
  }

  function locator(url: string): Locator {
    const t = templateOf(url) || junkTemplate(url);
    if (!t) return { k: 'url', url };
    const key = `${t.pattern}\n${t.base}\n${t.pair.u}\n${t.pair.p}`;
    let tpl = templates.get(key);
    if (!tpl) {
      tpl = { id: templates.size + 1, pattern: t.pattern, base: t.base, secret: 'xtream-pair', pair: t.pair };
      templates.set(key, tpl);
      if (!pairs.some((x) => x.u === t.pair.u && x.p === t.pair.p)) pairs.push(t.pair);
    }
    return { k: 'tpl', tpl: tpl.id, id: t.id, ext: t.ext };
  }

  /** Replaces a known Xtream pair inside a catch-up source with {u}/{p} (credentials never enter rows or extras). */
  function scrub(src: string): string {
    let out = src;
    for (const pr of pairs) {
      for (const [u, p] of [[encodeURIComponent(pr.u), encodeURIComponent(pr.p)], [pr.u, pr.p]] as const) {
        out = out.split(`/${u}/${p}/`).join('/{u}/{p}/');
        out = out.replace(/([?&](?:username|user)=)([^&#]*)/gi, (m0, a: string, v: string) => (v === u ? `${a}{u}` : m0))
          .replace(/([?&](?:password|pass)=)([^&#]*)/gi, (m0, a: string, v: string) => (v === p ? `${a}{p}` : m0));
      }
    }
    return out;
  }

  function extras(a: Attrs, pipe: Record<string, string> | undefined, archiveDays: number | undefined): PlayExtras | undefined {
    let ex: PlayExtras | undefined;
    const hdr = (k: string, v: string): void => {
      if (!v) return;
      ex = ex || {};
      if (k.toLowerCase() === 'user-agent') { ex.userAgent = v; return; }
      (ex.headers || (ex.headers = {}))[k] = v;
    };
    if (vlc) {
      for (const o of vlc) {
        const kv = splitOpt(o);
        if (!kv) continue;
        if (kv[0] === 'http-user-agent') hdr('User-Agent', kv[1]);
        else if (kv[0] === 'http-referrer' || kv[0] === 'http-referer') hdr('Referer', kv[1]);
        else if (kv[0] === 'http-origin') hdr('Origin', kv[1]);
      }
    }
    if (xhttp) {
      try {
        const j = JSON.parse(xhttp) as Record<string, unknown>;
        for (const k of Object.keys(j)) if (typeof j[k] === 'string') hdr(k, j[k] as string);
      } catch (_e) { /* not JSON: ignored */ }
    }
    if (pipe) for (const k of Object.keys(pipe)) hdr(k, pipe[k] as string);
    if (kodi) {
      const props: Record<string, string> = {};
      let any = false;
      for (const o of kodi) {
        const kv = splitOpt(o);
        if (!kv) continue;
        if (/stream_headers$|common_headers$/.test(kv[0])) {
          for (const part of kv[1].split('&')) { const h = splitOpt(part); if (h) { let v = h[1]; try { v = decodeURIComponent(v); } catch (_e) { /* raw */ } hdr(part.slice(0, part.indexOf('=')).trim(), v); } }
        } else { props[kv[0]] = kv[1]; any = true; }
      }
      if (any) { ex = ex || {}; ex.drm = { kodiprop: props }; }
    }
    const type = a.catchup ? CATCHUP[a.catchup.toLowerCase()] : undefined;
    const source = a['catchup-source'];
    if (type || source) {
      const c: CatchupSpec = { type: type || 'default', days: archiveDays || 0 };
      if (source) c.source = scrub(source);
      const corr = int(a['catchup-correction']);
      if (corr) c.correctionMin = corr;
      ex = ex || {};
      ex.catchup = c;
    }
    return ex;
  }

  function seriesEntry(line: string, url: string, name: string | undefined): void {
    const eSink = sinks.episodes, sSink = sinks.series;
    if (!eSink && !sSink) { stats.episodesSkipped++; return; }
    const nm = name !== undefined ? name : scanLine(line, 8, true, false).name;
    const m = SE_RE.exec(nm);
    const sname = (m ? nm.slice(0, m.index) : nm).replace(TRAIL_SEP, '') || nm;
    const key = sname.replace(/\s+/g, ' ').trim().toLowerCase();
    let srid = series.get(key);
    let attrs: Attrs | undefined;
    if (srid === undefined) {
      if (sSink && admit('series')) {
        attrs = scanLine(line, 8, true, true).attrs as Attrs;
        srid = ridFromSeriesName(key);
        const row: SeriesRow = { rid: srid, name: sname, cats: category('series', attrs['group-title'] || grp) };
        if (attrs['tvg-logo']) row.cover = attrs['tvg-logo'];
        const y = YEAR_RE.exec(sname);
        if (y) row.year = Number(y[1]);
        push('series', row, undefined);
      } else srid = sSink ? null : ridFromSeriesName(key);
      series.set(key, srid);
    }
    if (!eSink) { stats.episodesSkipped++; return; }
    if (srid === null) return;               // its series row is beyond the admission cap
    if (!attrs) attrs = scanLine(line, 8, true, true).attrs as Attrs;
    const loc = locator(url);
    const ep: EpisodeRow = {
      series: srid, rid: ridFromM3uEntry({ url, tvgId: attrs['tvg-id'] }, epRids),
      season: m ? Number(m[1]) : 0, ep: m ? Number(m[2]) : 0, ext: loc.k === 'tpl' ? loc.ext : extOfUrl(url), loc,
    };
    if (m) { const t = nm.slice(m.index + m[0].length).replace(LEAD_SEP, ''); if (t) ep.title = t; }
    if (epSeries !== srid || epBuf.length >= batchRows) { flushEps(); epSeries = srid; }
    epBuf.push(ep);
    stats.episodes++;
  }

  function entry(raw: string): void {
    const line = inf;
    const g = grp, pipeLine = raw;
    inf = null;
    if (line === null) { stats.noExtinf++; vlc = kodi = xhttp = grp = undefined; return; }
    stats.entries++;
    let url = pipeLine, pipe: Record<string, string> | undefined;
    if (url.indexOf('|') >= 0) [url, pipe] = splitPipe(url);
    url = resolveUrl(url.trim(), baseUrl);
    const pm = PATH_KIND.exec(url);
    let kind = pm ? (pm[1] as string).toLowerCase() as MediaKind : undefined;
    let name: string | undefined;
    if (!kind) {
      name = scanLine(line, 8, true, false).name;
      kind = SE_RE.test(name) ? 'series' : YEAR_RE.test(name) ? 'movie' : 'live';
    }
    if (kind === 'series') { seriesEntry(line, url, name); vlc = kodi = xhttp = grp = undefined; return; }
    if (!sinks[kind]) { stats.noSink++; vlc = kodi = xhttp = grp = undefined; return; }
    if (!admit(kind)) { vlc = kodi = xhttp = grp = undefined; return; }
    const sc = scanLine(line, 8, true, true);
    const a = sc.attrs as Attrs;
    const nm = sc.name || a['tvg-name'] || '';
    const loc = locator(url);
    const ext = loc.k === 'tpl' ? loc.ext : extOfUrl(url);
    const rid = ridFromM3uEntry({ url, tvgId: a['tvg-id'] }, st[kind].rids);
    const cats = category(kind, a['group-title'] || g);
    let flags = RowFlag.hasLocator;
    if (kind === 'live') {
      const archiveDays = int(a['catchup-days']) ?? int(a['tvg-rec']) ?? int(a.timeshift);
      const ex = extras(a, pipe, archiveDays);
      const row: LiveRow = { rid, name: nm, cats, ext, loc };
      const num = int(a['tvg-chno']);
      if (num !== undefined && num > 0) row.num = num;
      if (a['tvg-logo']) row.logo = a['tvg-logo'];
      if (a['tvg-id']) row.epgId = a['tvg-id'].trim();
      const shift = a['tvg-shift'] ? parseFloat(a['tvg-shift']) : 0;
      if (shift && isFinite(shift)) row.epgShiftMin = Math.round(shift * 60);
      if (archiveDays && archiveDays > 0) { row.archiveDays = archiveDays; flags |= RowFlag.archive; }
      if (ex) flags |= RowFlag.hasExtras;
      if (isSeparatorName(nm)) flags |= RowFlag.separator;
      if (a.radio === 'true' || a.radio === '1') flags |= RowFlag.radio;
      row.flags = flags;
      push('live', row, ex);
    } else {
      const ex = extras(a, pipe, undefined);
      const row: MovieRow = { rid, name: nm, cats, ext, loc };
      if (a['tvg-logo']) row.poster = a['tvg-logo'];
      const y = YEAR_RE.exec(nm);
      if (y) row.year = Number(y[1]);
      if (ex) flags |= RowFlag.hasExtras;
      row.flags = flags;
      push('movie', row, ex);
    }
    vlc = kodi = xhttp = grp = undefined;
  }

  function header(line: string): void {
    const a = scanLine(line, 7, false, true).attrs as Attrs;
    for (const k of ['url-tvg', 'x-tvg-url']) {
      const v = a[k];
      if (!v) continue;
      for (const u of v.split(',')) { const t = u.trim(); if (t && epg.indexOf(t) < 0) epg.push(t); }
    }
  }

  function line(l: string): void {
    stats.lines++;
    const s = l.trim();
    if (!s) return;
    if (s.charCodeAt(0) !== 35) { entry(s); return; }
    if (s.startsWith('#EXTINF:')) { if (inf !== null) stats.missingUrl++; inf = s; return; }
    if (s.startsWith('#EXTGRP:')) { grp = s.slice(8).trim(); return; }
    if (s.startsWith('#EXTVLCOPT:')) { (vlc || (vlc = [])).push(s.slice(11)); return; }
    if (s.startsWith('#KODIPROP:')) { (kodi || (kodi = [])).push(s.slice(10)); return; }
    if (s.startsWith('#EXTHTTP:')) { xhttp = s.slice(9); return; }
    if (s.startsWith('#EXTM3U')) header(s);
    // any other '#' line is a comment or an unknown directive
  }

  function complete(l: string): void {
    if (l.length > MAX_LINE) { stats.longLines++; return; }
    line(l);
  }

  const BREAK = /[\r\n]/g;
  return {
    stats,
    text(piece: string): void {
      if (!piece) return;
      let s = piece;
      if (!started) { started = true; if (s.charCodeAt(0) === 0xfeff) s = s.slice(1); }
      BREAK.lastIndex = 0;
      let start = 0, m: RegExpExecArray | null;
      while ((m = BREAK.exec(s)) !== null) {
        const i = m.index;
        if (skipping) skipping = false;
        else if (carry) { const l = carry + s.slice(start, i); carry = ''; complete(l); }
        else complete(s.slice(start, i));
        start = i + 1;
      }
      if (start < s.length && !skipping) {
        carry += s.slice(start);
        if (carry.length > MAX_LINE) { carry = ''; skipping = true; stats.longLines++; }
      }
    },
    end(): void {
      if (carry && !skipping) complete(carry);
      carry = '';
      skipping = false;
      if (inf !== null) { stats.missingUrl++; inf = null; }
      for (const k of KINDS) flush(k);
      flushEps();
    },
    take(): SinkOp[] { return queue.splice(0, queue.length); },
    epgUrls: () => epg.slice(),
    reports(kinds, ms): SyncReport[] {
      const tpls = Array.from(templates.values());
      return kinds.map((k, i) => {
        const s = st[k];
        const r: SyncReport = { kind: k, rows: s.rows, changed: s.rows, ms, partial: s.capped };
        if (s.capped) r.capped = { cap: s.capBy, seen: s.seen };
        if (i === 0 && tpls.length) r.templates = tpls;
        return r;
      });
    },
  };
}
