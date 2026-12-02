// URL and credential helpers. Pure string code: URLs are split as typed, so the scheme, port and path the user typed are
// never rebuilt or normalized away.

export interface UrlParts {
  /** Lowercased, without ':'. */
  scheme: string;
  /** `user:pass` before '@' (a credential). */
  userinfo?: string;
  host: string;
  port?: string;
  /** '' or starting with '/'. */
  path: string;
  /** Without '?'. */
  query: string;
  hash: string;
  /** scheme://host[:port] as typed, without userinfo. */
  origin: string;
}

const URL_RE = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#([\s\S]*))?$/i;

export function parseUrl(s: string): UrlParts | null {
  const m = URL_RE.exec(s.trim());
  if (!m) return null;
  let authority = m[2] ?? '';
  let userinfo: string | undefined;
  const at = authority.lastIndexOf('@');
  if (at >= 0) {
    userinfo = authority.slice(0, at);
    authority = authority.slice(at + 1);
  }
  const pm = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(authority);
  const host = (pm ? (pm[1] ?? '') : authority).toLowerCase();
  const port = pm && pm[2] ? pm[2] : undefined;
  if (!host) return null;
  const scheme = (m[1] ?? '').toLowerCase();
  const out: UrlParts = {
    scheme,
    host,
    path: m[3] ?? '',
    query: m[4] ?? '',
    hash: m[5] ?? '',
    origin: `${scheme}://${host}${port ? `:${port}` : ''}`,
  };
  if (userinfo !== undefined) out.userinfo = userinfo;
  if (port) out.port = port;
  return out;
}

/** A host a source can be on: a bracketed IPv6, or labels of letters, digits and hyphens joined by dots; a single label
 *  only with a port, or as localhost ("not a link" is no host). */
export const validHost = (u: UrlParts): boolean =>
  /^\[[0-9a-f:.]+\]$/.test(u.host) ||
  (/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(u.host) && (u.host.indexOf('.') > 0 || !!u.port || u.host === 'localhost'));

/** Second-level labels under a country code: `example.co.uk` is Example's. */
const SLD = ['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'ne', 'or'];

/** The name a host's owner registered, for a source's default name: `res.example.co.uk` → "Example", `line.my-tv.com` →
 *  "My tv". Undefined for an IP address, localhost, or a label that names nothing (one letter, digits only). */
export function brand(host: string): string | undefined {
  const h = host.trim().toLowerCase();
  if (h.charAt(0) === '[' || h.split(':').length > 2) return undefined; // IPv6
  const name = h.split(':')[0]!;
  if (name === 'localhost' || /^\d+(\.\d+){3}$/.test(name)) return undefined;
  const labels = name.split('.');
  const n = labels.length;
  labels.pop(); // the top-level domain
  if (n >= 3 && SLD.indexOf(labels[labels.length - 1]!) >= 0) labels.pop();
  const label = labels.pop();
  if (!label || label.length < 2 || /^\d+$/.test(label)) return undefined;
  const words = label.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : undefined;
}

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch (_e) {
    return s;
  }
};

/** Form-urlencoded query → first value per key. */
export function parseQuery(qs: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of qs.replace(/^\?/, '').split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = decode(eq < 0 ? part : part.slice(0, eq));
    if (!(k in out)) out[k] = eq < 0 ? '' : decode(part.slice(eq + 1));
  }
  return out;
}

/** First non-blank value among `keys`, matched case-insensitively. */
export function queryValue(q: Record<string, string>, keys: readonly string[]): string | undefined {
  for (const want of keys) {
    for (const k of Object.keys(q)) {
      const v = q[k];
      if (k.toLowerCase() === want && v && v.trim()) return v.trim();
    }
  }
  return undefined;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Some apps share playlist links as base64: decode only when the result is an http(s) URL. */
function decodeBase64Url(value: string): string | null {
  const t = value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (t.length < 12 || !/^[A-Za-z0-9+/]+$/.test(t) || t.length % 4 === 1) return null;
  let buf = 0,
    bits = 0,
    enc = '';
  for (let i = 0; i < t.length; i++) {
    buf = (buf << 6) | B64.indexOf(t.charAt(i));
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      const b = (buf >> bits) & 0xff;
      enc += `%${b < 16 ? '0' : ''}${b.toString(16)}`;
    }
  }
  try {
    const d = decodeURIComponent(enc).trim();
    return /^https?:\/\//i.test(d) ? d : null;
  } catch (_e) {
    return null;
  }
}

const XTREAM_PREFIX_RE = /^(?:xtream|xstream|xtreamcodes|xc):\/\//i;

/** What the user pasted → an absolute URL: `&amp;`, base64 links, xtream:// prefixes, `http:/host`, missing scheme.
 *  Scheme and port stay as typed. */
export function normalizeInputUrl(raw: string): string {
  let s = raw.replace(/^﻿/, '').trim().replace(/&amp;/gi, '&');
  if (s.indexOf('://') < 0 && !/\s/.test(s)) s = decodeBase64Url(s) ?? s;
  s = s.replace(XTREAM_PREFIX_RE, '').replace(/^(https?):\/(?!\/)/i, '$1://');
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`;
}

export interface XtreamPath {
  /** Undefined for the short live form `/U/P/ID`. */
  kind?: 'live' | 'movie' | 'series';
  /** Origin plus any sub-path before the credentials, as typed. */
  base: string;
  user: string;
  pass: string;
  id: number;
  ext?: string;
}

const KIND_SEG = /^(live|movie|series)$/i;
const ID_SEG = /^(\d{1,15})(?:\.([A-Za-z0-9\]]{1,8}))?$/;

/** `{base}/live|movie|series/U/P/ID.ext` or the short `{base}/U/P/ID[.ext]`; null for anything else. */
export function parseXtreamPath(url: string): XtreamPath | null {
  const u = parseUrl(url);
  if (!u) return null;
  const segs = u.path.split('/');
  if (segs[segs.length - 1] === '') segs.pop();
  const n = segs.length;
  if (n < 4) return null;
  const idm = ID_SEG.exec(segs[n - 1] ?? '');
  const user = segs[n - 3] ?? '',
    pass = segs[n - 2] ?? '';
  if (!idm || !user || !pass) return null;
  const id = Number(idm[1]);
  const out: XtreamPath = { base: '', user: decode(user), pass: decode(pass), id };
  if (idm[2]) out.ext = idm[2].toLowerCase();
  const kind = segs[n - 4] ?? '';
  if (n >= 5 && KIND_SEG.test(kind)) {
    out.kind = kind.toLowerCase() as XtreamPath['kind'];
    out.base = u.origin + segs.slice(0, n - 4).join('/');
    return out;
  }
  if (KIND_SEG.test(user) || /^(timeshift|hls|play|streaming)$/i.test(user)) return null;
  for (let i = 1; i < n - 3; i++) if (/^(live|movie|series|timeshift)$/i.test(segs[i] ?? '')) return null;
  out.base = u.origin + segs.slice(0, n - 3).join('/');
  return out;
}

// Paths that are a stream, never a list or a server: requesting one opens a connection on the account. HLS: media
// playlist names, numeric ids and /live/ folders; other .m3u8 names are taken for lists.
const STREAM_RE =
  /\/(hls|hlsr|timeshift|play|streaming)\/|\/(live|timeshift)\.php$|\.(ts|m4s|mp4|mkv|avi|mov|m4v|webm|flv|mpd|mp3|aac)$|\/(index|master|chunklist[^/]*|prog_index|mono|\d+)\.m3u8$|\/live\/.*\.m3u8$/i;

/** A link to a stream (any Xtream stream path included). Detection never claims one for a kind that would request it. */
export const isStreamLink = (url: string): boolean => {
  const u = parseUrl(url);
  return !!u && (STREAM_RE.test(u.path) || !!parseXtreamPath(url));
};

/** Query parameters whose values are credentials. */
export const SECRET_PARAM_RE =
  /^(user|username|uname|login|pass|password|pwd|token|auth|key|api_key|apikey|sig|signature|session|mac)$/i;

/** Removes userinfo, secret query parameters and the Xtream path pair. Deterministic: it feeds ids. */
export function stripCredentials(url: string): string {
  const u = parseUrl(url);
  if (!u) return url;
  let path = u.path;
  if (parseXtreamPath(url)) {
    const segs = path.split('/');
    if (segs[segs.length - 1] === '') segs.pop();
    segs[segs.length - 3] = '{u}';
    segs[segs.length - 2] = '{p}';
    path = segs.join('/');
  }
  const kept = u.query.split('&').filter((part) => part && !SECRET_PARAM_RE.test(decode(part.split('=')[0] ?? '')));
  return `${u.origin}${path}${kept.length ? `?${kept.join('&')}` : ''}`;
}

// Sealing: a URL stored in kv carries `\u0001N\u0001` where a credential was; the values live in the secret store.
const MARK = '\u0001';

/** The reference that stands for `value`. */
export function sealValue(value: string, table: Map<string, number>): string {
  let i = table.get(value);
  if (i === undefined) table.set(value, (i = table.size));
  return `${MARK}${i}${MARK}`;
}

/** Replaces every credential in `url` with a reference into `table` (deduplicated; the index is the reference). */
export function seal(url: string, table: Map<string, number>): string {
  const u = parseUrl(url);
  if (!u) return url;
  const ref = (v: string): string => sealValue(v, table);
  const userinfo = u.userinfo !== undefined ? `${ref(u.userinfo)}@` : '';
  let path = u.path;
  if (parseXtreamPath(url)) {
    const segs = path.split('/');
    const n = segs[segs.length - 1] === '' ? segs.length - 1 : segs.length;
    segs[n - 3] = ref(segs[n - 3] ?? '');
    segs[n - 2] = ref(segs[n - 2] ?? '');
    path = segs.join('/');
  }
  const query = u.query
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=');
      return eq > 0 && eq < part.length - 1 && SECRET_PARAM_RE.test(decode(part.slice(0, eq)))
        ? part.slice(0, eq + 1) + ref(part.slice(eq + 1))
        : part;
    })
    .join('&');
  const hasQuery = (url.split('#')[0] ?? '').indexOf('?') >= 0;
  return `${u.scheme}://${userinfo}${u.origin.slice(u.scheme.length + 3)}${path}${hasQuery ? `?${query}` : ''}${url.indexOf('#') >= 0 ? `#${u.hash}` : ''}`;
}

export function unseal(sealed: string, values: readonly string[]): string {
  return sealed.indexOf(MARK) < 0
    ? sealed
    : sealed.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => values[Number(i)] ?? '');
}

/** Masks each secret (raw and percent-encoded) in a text. Use on any text that might reach a log or an error. */
export function maskSecrets(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  const list = secrets.filter((s): s is string => !!s && s.length > 1).sort((a, b) => b.length - a.length);
  for (const s of list) {
    out = out.split(s).join('***');
    const enc = encodeURIComponent(s);
    if (enc !== s) out = out.split(enc).join('***');
  }
  return out.replace(/([?&][^=&#\s]*=)[^&#\s]*/g, (m, k: string) =>
    SECRET_PARAM_RE.test(k.slice(1, -1)) ? `${k}***` : m,
  );
}

/** FNV-1a 32-bit over UTF-8, so ids match across runtimes. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  const bytes = new TextEncoder().encode(s);
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ (bytes[i] as number), 0x01000193);
  return h >>> 0;
}

/**
 * Stable id of a playlist entry: the Xtream stream id in its URL (equal to the API's stream_id, so channel ids survive
 * the Xtream → M3U fallback), else tvg-id, else a hash of the URL without credentials. `tvg` says the id came from
 * tvg-id: providers repeat one for SD, HD and FHD, so a repeated one is told apart by its URL (see m3u/parse).
 */
export function ridOf(url: string, tvgId: string | undefined): { rid: string; tvg: boolean } {
  const x = parseXtreamPath(url);
  if (x) return { rid: String(x.id), tvg: false };
  if (tvgId && tvgId.trim()) return { rid: tvgId.trim(), tvg: true };
  return { rid: urlHash(url), tvg: false };
}

export const urlHash = (url: string): string => `h${fnv1a(stripCredentials(url).toLowerCase()).toString(36)}`;
