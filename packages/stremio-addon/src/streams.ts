// Stream objects (docs/api/responses/stream.md): only `url` with http(s) is kept, the rest is counted by reason. The
// verdict and the player source come from this data alone: nothing here makes a request.
import { classifyFinalUrl, parseUrl } from '@monktv/source-core';
import { extensionOf } from '@monktv/player-core';
import type { PlayerSource, SubtitleFormat, SubtitleInput } from '@monktv/player-core';
import { count, field, httpUrl, isObject, strings, text } from './read';
import type { Json } from './read';

export interface AddonSubtitle { id: string; url: string; lang: string; label?: string;
  /** From the URL's extension; undefined = not known. */
  format?: SubtitleFormat }

/** `url`, `headers` and the subtitle URLs can hold tokens: never log or save them. */
export interface AddonStream {
  url: string;
  name?: string;
  /** `description`, else the older `title`. */
  description?: string;
  filename?: string; videoSize?: number; videoHash?: string; bingeGroup?: string;
  notWebReady: boolean;
  /** Request headers the stream needs (proxyHeaders.request). */
  headers?: Readonly<Record<string, string>>;
  /** Content type of proxyHeaders.response: only a hint, this client never changes a response. */
  mimeType?: string;
  /** ISO 3166-1 alpha-3, lowercase. Empty: limited to countries that cannot be read. */
  countries?: readonly string[];
  subtitles: readonly AddonSubtitle[];
}

/** Why an entry is left out: torrents (and magnet links), YouTube, pages and other apps, usenet, archives, another
 *  scheme (ftp, rtmp…), an entry that cannot be read, or more entries than the limit. */
export type SkipReason = 'torrent' | 'youtube' | 'external' | 'usenet' | 'archive' | 'scheme' | 'malformed' | 'limit';
export interface StreamList { streams: readonly AddonStream[]; skipped: Readonly<Partial<Record<SkipReason, number>>> }

export const MAX_STREAMS = 300;
const MAX_SUBTITLES = 100;
const SUB_FORMATS: Readonly<Record<string, SubtitleFormat>> = { vtt: 'vtt', srt: 'srt', ttml: 'ttml', dfxp: 'ttml', ass: 'ass', ssa: 'ssa' };

/** Fields of the other kinds of source (docs, and stremio-core src/types/resource/stream.rs). */
const OTHER: readonly (readonly [SkipReason, readonly string[]])[] = [
  ['torrent', ['infoHash']], ['youtube', ['ytId']], ['usenet', ['nzbUrl', 'nzbUrls']],
  ['archive', ['rarUrls', 'zipUrls', '7zipUrls', 'tgzUrls', 'tarUrls']],
  ['external', ['externalUrl', 'androidTvUrl', 'tizenUrl', 'webosUrl', 'playerFrameUrl']],
];

/** Undefined: none. False: some cannot be sent as they are, so the stream cannot be opened as its add-on asks. */
function headersOf(v: unknown): Record<string, string> | undefined | false {
  if (v === undefined) return undefined;
  if (!isObject(v)) return false;
  const names = Object.keys(v);
  if (!names.length) return undefined;
  if (names.length > 50) return false;
  const out: Record<string, string> = {};
  for (const n of names) {
    const value = v[n];
    if (n === '__proto__' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(n) || typeof value !== 'string' || value.length > 8192 || /[\u0000\r\n]/.test(value)) return false;
    out[n] = value;
  }
  return out;
}

function subtitlesOf(v: unknown): AddonSubtitle[] {
  const out: AddonSubtitle[] = [];
  for (const s of Array.isArray(v) ? v : []) {
    if (out.length === MAX_SUBTITLES) break;
    if (!isObject(s)) continue;
    const url = httpUrl(field(s, 'url')), lang = text(field(s, 'lang'), 100), label = text(field(s, 'label'), 200);
    if (!url || !lang) continue;
    const format = SUB_FORMATS[extensionOf(parseUrl(url)?.path ?? '') ?? ''];
    out.push({ id: text(field(s, 'id'), 256) ?? String(out.length), url, lang, ...(label ? { label } : {}), ...(format ? { format } : {}) });
  }
  return out;
}

function streamOf(o: Json, url: string): AddonStream | undefined {
  const h = field(o, 'behaviorHints'), hints: Json = isObject(h) ? h : {};
  const p = field(hints, 'proxyHeaders'), proxy: Json = isObject(p) ? p : {};
  const headers = headersOf(field(proxy, 'request'));
  if (headers === false) return undefined;
  const s: AddonStream = { url, notWebReady: field(hints, 'notWebReady') === true, subtitles: subtitlesOf(field(o, 'subtitles')) };
  const name = text(field(o, 'name'), 500), description = text(field(o, 'description'), 4000) ?? text(field(o, 'title'), 4000);
  const filename = text(field(hints, 'filename'), 1024), videoHash = text(field(hints, 'videoHash'), 128);
  const bingeGroup = text(field(hints, 'bingeGroup'), 512), videoSize = count(field(hints, 'videoSize'));
  if (name) s.name = name;
  if (description) s.description = description;
  if (filename) s.filename = filename;
  if (videoHash) s.videoHash = videoHash;
  if (bingeGroup) s.bingeGroup = bingeGroup;
  if (videoSize) s.videoSize = videoSize;
  if (headers) s.headers = headers;
  const response = field(proxy, 'response');
  if (isObject(response)) {
    const key = Object.keys(response).find((k) => k.toLowerCase() === 'content-type');
    const mime = key === undefined ? undefined : text(response[key], 128);
    if (mime && /^(video|audio)\/|mpegurl|dash\+xml/i.test(mime)) s.mimeType = (mime.split(';')[0] as string).trim().toLowerCase();
  }
  const where = field(hints, 'countryWhitelist');
  if (where !== undefined && !(Array.isArray(where) && !where.length)) {
    s.countries = (strings(where, 300) ?? []).map((c) => c.toLowerCase()).filter((c) => /^[a-z]{3}$/.test(c));
  }
  return s;
}

/** The answer of /stream/…; undefined when it is not a list of streams. */
export function parseStreams(json: unknown): StreamList | undefined {
  const list = isObject(json) ? field(json, 'streams') : undefined;
  if (!Array.isArray(list)) return undefined;
  const streams: AddonStream[] = [];
  const skipped: Partial<Record<SkipReason, number>> = {};
  const skip = (r: SkipReason): void => { skipped[r] = (skipped[r] ?? 0) + 1; };
  for (const o of list) {
    if (!isObject(o)) { skip('malformed'); continue; }
    const raw = field(o, 'url'), url = httpUrl(raw);
    if (url) {
      const s = parseUrl(url)?.host ? streamOf(o, url) : undefined;
      if (!s) skip('malformed');
      else if (streams.length === MAX_STREAMS) skip('limit');
      else streams.push(s);
      continue;
    }
    const scheme = typeof raw === 'string' ? (/^\s*([a-z][a-z0-9+.-]*):/i.exec(raw)?.[1] ?? '').toLowerCase() : '';
    const other = OTHER.find(([, names]) => names.some((n) => field(o, n) !== undefined));
    if (scheme === 'magnet') skip('torrent');
    else if (other) skip(other[0]);
    else skip(scheme && scheme !== 'http' && scheme !== 'https' ? 'scheme' : 'malformed');
  }
  return { streams, skipped };
}

// ── Verdict and player source ───────────────────────────────────────────────

/** A BuildTarget of @monktv/source-core fits. */
export interface StreamTarget {
  canSetForbiddenHeaders: boolean;
  /** Protocol of the page ('https:'). Omitted where there is none. */
  pageProtocol?: string;
  /** The user's country, ISO 3166-1 alpha-3, only when the app really knows it: it is never guessed. */
  country?: string;
}
export type StreamIssue =
  /** 'no': a browser does not let a page set these headers. */
  | { code: 'headers-forbidden'; headers: readonly string[] }
  /** 'maybe': these can be set, but only by some players, and a server on another origin must allow them (CORS). */
  | { code: 'headers-needed'; headers: readonly string[] }
  | { code: 'mixed-content' | 'unsupported-scheme' | 'country-blocked' | 'country-unknown' | 'not-web-ready' | 'url-credentials' };
/** 'unknown': nothing in the data speaks against it, and the codecs are the player's question (canPlay). */
export interface StreamVerdict { verdict: 'no' | 'maybe' | 'unknown'; issues: readonly StreamIssue[] }

const FORBIDDEN = ['accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method', 'connection',
  'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'via', 'user-agent'];
/**
 * Whether a page cannot set this request header: https://fetch.spec.whatwg.org/#forbidden-request-header, plus
 * User-Agent, which left that list but which no engine of @monktv/player-web can send (PlayerSource.userAgent).
 */
export function isForbiddenHeader(name: string, value = ''): boolean {
  const n = name.toLowerCase();
  return FORBIDDEN.indexOf(n) >= 0 || n.startsWith('proxy-') || n.startsWith('sec-')
    || (/^x-(http-method(-override)?|method-override)$/.test(n) && /(^|,)\s*(connect|trace|track)\s*(,|$)/i.test(value));
}
function forbiddenHeaders(s: AddonStream, t: StreamTarget): string[] {
  return t.canSetForbiddenHeaders ? [] : Object.keys(s.headers ?? {}).filter((n) => isForbiddenHeader(n, s.headers![n]));
}

/** Before any play, from the data alone: it makes no request. */
export function streamVerdict(s: AddonStream, t: StreamTarget): StreamVerdict {
  const no: StreamIssue[] = [], maybe: StreamIssue[] = [];
  if (!/^https?:/i.test(s.url)) no.push({ code: 'unsupported-scheme' });
  else if (classifyFinalUrl(t.pageProtocol, s.url) !== 'ok') no.push({ code: 'mixed-content' });
  const bad = forbiddenHeaders(s, t), names = Object.keys(s.headers ?? {});
  if (bad.length) no.push({ code: 'headers-forbidden', headers: bad });
  else if (names.length && !t.canSetForbiddenHeaders) maybe.push({ code: 'headers-needed', headers: names });
  if (s.countries) {
    if (!t.country || !s.countries.length) maybe.push({ code: 'country-unknown' });
    else if (s.countries.indexOf(t.country.toLowerCase()) < 0) no.push({ code: 'country-blocked' });
  }
  if (s.notWebReady) maybe.push({ code: 'not-web-ready' });
  // Browsers refuse user:password@ URLs in fetch; a media element depends on the browser.
  if (!t.canSetForbiddenHeaders && parseUrl(s.url)?.userinfo !== undefined) maybe.push({ code: 'url-credentials' });
  return { verdict: no.length ? 'no' : maybe.length ? 'maybe' : 'unknown', issues: no.concat(maybe) };
}

/**
 * The player source of the chosen stream. Headers are all there or not at all: none when the target cannot set one of
 * them (the verdict is 'no'). Subtitles of unknown format, or that the page may not load (http on https), are left out:
 * the player needs the format. `refresh` is never set: only the user asks an add-on again.
 */
export function toPlayerSource(s: AddonStream, t: StreamTarget, info: Pick<PlayerSource, 'id' | 'metadata'> = {}): PlayerSource {
  const src: PlayerSource = Object.assign({}, info, { url: s.url });
  const hints: NonNullable<PlayerSource['hints']> = {};
  if (s.filename) hints.filename = s.filename;
  if (s.videoSize) hints.sizeBytes = s.videoSize;
  if (s.notWebReady) hints.notWebReady = true;
  if (Object.keys(hints).length) src.hints = hints;
  // The player trusts a MIME type more than a name, and this one is what the add-on would have a proxy answer.
  if (s.mimeType && !extensionOf(s.filename ?? '') && !extensionOf(parseUrl(s.url)?.path ?? '')) src.mimeType = s.mimeType;
  if (s.headers && !forbiddenHeaders(s, t).length) {
    const headers: Record<string, string> = {};
    for (const n of Object.keys(s.headers)) {
      if (n.toLowerCase() === 'user-agent') src.userAgent = s.headers[n] as string;
      else headers[n] = s.headers[n] as string;
    }
    if (Object.keys(headers).length) src.headers = headers;
  }
  const subtitles: SubtitleInput[] = [];
  for (const x of s.subtitles) {
    if (!x.format || classifyFinalUrl(t.pageProtocol, x.url) !== 'ok') continue;
    subtitles.push({ url: x.url, format: x.format, language: x.lang, ...(x.label ? { label: x.label } : {}) });
  }
  if (subtitles.length) src.subtitles = subtitles;
  return src;
}
