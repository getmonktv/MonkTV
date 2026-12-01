// Stremio add-ons: /stream/{type}/{imdb[:season:episode]}.json for the title being opened. Only http(s) streams are
// kept (no torrents, YouTube or external apps). The manifest URL can hold the user's keys: it lives in the secret store,
// requests use no cache and no Referer, and keys are built from the stream's name, never from its URL. Answers are kept
// for the session; stream() asks again, because links can carry tokens that expire.
import { StreamError } from '@monktv/player/types';
import type { Format, Stream, Subtitle } from '@monktv/player/types';
import { getJson } from '../core/http';
import { formatOfExt } from '../core/match';
import type { Claim, Probed } from '../core/registry';
import { forget, memo, secretGet, secretSet } from '../core/store';
import { fnv1a } from '../core/url';
import { SourceError } from '../types';
import type { Candidate, Source, SourceEntry, TitleQuery } from '../types';

interface Saved {
  url: string;
  types: string[];
  prefixes?: string[];
  adult?: boolean;
}
interface Found {
  c: Candidate;
  s: Stream;
}
type J = Record<string, unknown>;

const MAX_STREAMS = 300;
const MAX_SUBTITLES = 40;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : undefined;

/** Where the stream resource is answered: its own types and prefixes (object form) or the manifest's (short form). */
function streamResource(m: J): Pick<Saved, 'types' | 'prefixes'> | undefined {
  for (const r of Array.isArray(m.resources) ? m.resources : []) {
    const o = obj(r);
    if (r !== 'stream' && o.name !== 'stream') continue;
    const prefixes = strings(r === 'stream' ? m.idPrefixes : o.idPrefixes);
    const out: Pick<Saved, 'types' | 'prefixes'> = { types: strings(r === 'stream' ? m.types : o.types) ?? [] };
    if (prefixes && prefixes.length) out.prefixes = prefixes;
    return out;
  }
  return undefined;
}

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  const url = claim.data.url!;
  const m = obj(await getJson(url, { signal, force: true, private: true, timeout: 15_000 }));
  const name = text(m.name);
  if (!text(m.id) || !name || !Array.isArray(m.resources))
    throw new SourceError('not-a-source', 'This link is not a Stremio add-on manifest.');
  if (obj(m.behaviorHints).configurationRequired === true) {
    throw new SourceError(
      'not-a-source',
      'This add-on must be configured first: open its configure page, then add the link it gives.',
    );
  }
  const res = streamResource(m);
  if (!res) throw new SourceError('no-streams', `${name.slice(0, 80)} only has catalogs, no streams.`);
  // An add-on for adults says so in its manifest: its streams stay hidden with the adult content.
  const adult = obj(m.behaviorHints).adult === true ? { adult: true } : {};
  return { name: name.slice(0, 80), save: (id) => secretSet(id, Object.assign({ url }, res, adult)) };
}

// Display chips: one per group, languages all, size last.
const CHIPS: Array<[RegExp, string, string]> = [
  [/\b(2160p|4k|uhd)\b/i, '4K', 'q'],
  [/\b1080p\b/i, '1080p', 'q'],
  [/\b720p\b/i, '720p', 'q'],
  [/\b480p\b/i, '480p', 'q'],
  [/\b(dolby ?vision|dovi|dv)\b/i, 'DV', 'dv'],
  [/\bhdr10(\+|plus)/i, 'HDR10+', 'hdr'],
  [/\bhdr(10)?\b/i, 'HDR', 'hdr'],
  [/\b(hevc|[hx]\.?265)\b/i, 'HEVC', 'v'],
  [/\b(avc|[hx]\.?264)\b/i, 'H264', 'v'],
  [/\bav1\b/i, 'AV1', 'v'],
  [/\batmos\b/i, 'ATMOS', 'a'],
  [/\btrue-?hd\b/i, 'TRUEHD', 'a'],
  [/\bdts/i, 'DTS', 'a'],
  [/\b(e-?ac-?3|ddp|dd\+)/i, 'EAC3', 'a'],
  [/\b(ac-?3|dd5\.?1)\b/i, 'AC3', 'a'],
  [/\baac\b/i, 'AAC', 'a'],
  [/\b(ita|italian)\b|🇮🇹/i, 'ITA', ''],
  [/\b(eng|english)\b|🇬🇧|🇺🇸/i, 'ENG', ''],
  [/\b(fre|french|vff)\b|🇫🇷/i, 'FRE', ''],
  [/\b(ger|german)\b|🇩🇪/i, 'GER', ''],
  [/\b(spa|spanish)\b|🇪🇸/i, 'SPA', ''],
  [/\bmulti\b/i, 'MULTI', ''],
];

export function chips(all: string, bytes?: number): string[] {
  const out: string[] = [],
    groups: string[] = [];
  for (const [re, tag, g] of CHIPS) {
    if ((g && groups.indexOf(g) >= 0) || !re.test(all)) continue;
    if (g) groups.push(g);
    out.push(tag);
  }
  const m = /(\d+(?:[.,]\d+)?)\s?(GB|GiB|MB|MiB)\b/i.exec(all);
  if (bytes) out.push(bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
  else if (m) out.push(`${m[1]!.replace(',', '.')} ${m[2]!.charAt(0).toUpperCase()}B`);
  return out;
}

/** Request headers an add-on asks for (proxyHeaders.request); false when one cannot be sent as it is. */
function headersOf(v: unknown): Record<string, string> | undefined | false {
  const o = obj(v),
    names = Object.keys(o);
  if (!names.length) return undefined;
  const out: Record<string, string> = {};
  for (const n of names) {
    const x = o[n];
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(n) || typeof x !== 'string' || /[\u0000\r\n]/.test(x)) return false;
    out[n] = x;
  }
  return out;
}

/** The add-on's subtitle files: http(s) only, SubRip unless the name says WebVTT (Stremio's own default). */
export function subtitlesOf(v: unknown): Subtitle[] {
  const out: Subtitle[] = [];
  for (const x of Array.isArray(v) ? v.slice(0, MAX_SUBTITLES) : []) {
    const o = obj(x);
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    if (!/^https?:\/\/[^/?#\s]/i.test(url) || /[\s\u0000-\u001f\u007f\\]/.test(url)) continue;
    const lang = text(o.lang);
    // No label of its own: the app names the language.
    const sub: Subtitle = {
      url,
      label: (text(o.label) || '').slice(0, 60),
      format: /\.vtt$/i.test(url.replace(/[?#].*$/, '')) ? 'vtt' : 'srt',
    };
    if (lang) sub.language = lang;
    out.push(sub);
  }
  return out;
}

const extOf = (s: string | undefined): string => (/\.([a-z0-9]{2,4})$/i.exec(s || '') || [])[1] || '';

/** The http(s) streams of one answer, in the add-on's order. */
export function parseStreams(json: unknown, prefix: string): Found[] {
  const list = obj(json).streams;
  const out: Found[] = [];
  const seen = new Map<string, number>();
  for (const v of Array.isArray(list) ? list.slice(0, MAX_STREAMS) : []) {
    const o = obj(v),
      h = obj(o.behaviorHints);
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    if (!/^https?:\/\/[^/?#\s]/i.test(url) || /[\s\u0000-\u001f\u007f\\]/.test(url)) continue;
    const headers = headersOf(obj(obj(h.proxyHeaders).request));
    if (headers === false) continue;
    const name = text(o.name),
      desc = text(o.description) || text(o.title),
      file = text(h.filename);
    // Descriptions often carry seeders or speeds that change: a file name or a hash names the release better.
    const id = `${name || ''}\n${file || text(o.infoHash) || text(h.videoHash) || desc || ''}`;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    let format: Format = formatOfExt(extOf(file) || extOf(url.replace(/[?#].*$/, '')));
    // Web-ready means mp4 with H.264/AAC (or HLS, which has its own extension).
    if (format === 'other' && h.notWebReady !== true) format = 'mp4';
    const firstLine = (desc || '').split('\n')[0]!.trim();
    const c: Candidate = {
      key: `${prefix}/${fnv1a(id).toString(36)}${n > 1 ? `#${n}` : ''}`,
      label: firstLine || file || name || 'Stream',
      format,
      sure: true,
    };
    const size = typeof h.videoSize === 'number' && h.videoSize > 0 ? h.videoSize : undefined;
    const tags = chips(`${name || ''} ${desc || ''} ${file || ''}`, size);
    if (tags.length) c.tags = tags;
    const group = text(h.bingeGroup);
    if (group) c.group = group;
    const s: Stream = { url, format, live: false };
    if (headers) s.headers = headers;
    const subs = subtitlesOf(o.subtitles);
    if (subs.length) s.subtitles = subs;
    out.push({ c, s });
  }
  return out;
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const saved = async (): Promise<Saved> => {
    const s = await memo(id, 'saved', () => secretGet<Saved>(id));
    if (!s) throw new SourceError('not-a-source', 'This add-on has no link stored. Add it again.');
    return s;
  };

  /** One fresh /stream request. */
  async function ask(type: string, vid: string, signal: AbortSignal): Promise<Found[]> {
    const s = await saved();
    const u = s.url.replace(/[?#].*$/, ''),
      q = s.url.slice(u.length);
    const url = `${u.slice(0, -'/manifest.json'.length)}/stream/${type}/${encodeURIComponent(vid)}.json${q}`;
    return parseStreams(await getJson(url, { signal, scope: id, private: true, timeout: 15_000 }), `${type}/${vid}`);
  }

  return {
    entry,
    async adult() {
      return (await saved()).adult === true;
    },
    async find(q: TitleQuery, signal) {
      const imdb = q.imdb && /^tt\d{1,15}$/.test(q.imdb) ? q.imdb : undefined;
      if (!imdb) return [];
      const vid =
        q.type === 'movie'
          ? imdb
          : typeof q.season === 'number' && q.episode
            ? `${imdb}:${q.season}:${q.episode}`
            : undefined;
      const s = await saved();
      if (!vid || s.types.indexOf(q.type) < 0 || (s.prefixes && !s.prefixes.some((p) => vid.indexOf(p) === 0)))
        return [];
      return (await memo(id, `q:${q.type}/${vid}`, () => ask(q.type, vid, signal))).map((f) => f.c);
    },
    async stream(key, signal) {
      const m = /^(movie|series)\/([^/]+)\//.exec(key);
      if (!m) throw new StreamError('not-found', 'This stream is not from this add-on.');
      const list = await ask(m[1]!, m[2]!, signal);
      forget(id, `q:${m[1]}/${m[2]}`);
      void memo(id, `q:${m[1]}/${m[2]}`, () => Promise.resolve(list));
      const hit = list.filter((f) => f.c.key === key)[0];
      if (!hit) throw new StreamError('not-found', 'The add-on no longer offers this stream.');
      return hit.s;
    },
  };
}
