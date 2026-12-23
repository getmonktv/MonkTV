// URL and credential helpers. Pure string code: URLs are split as typed, so the scheme, port and path the user typed are
// never rebuilt or normalized away.

interface UrlParts {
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

/** Resolves a relative reference (a playlist entry, a redirect's Location) against an absolute base URL, dot segments
 *  included. */
export function resolveUrl(u: string, base: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
  const m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)/i.exec(base);
  if (!m) return u;
  if (u.slice(0, 2) === '//') return `${m[1]}${u}`;
  if (u.charAt(0) === '/') return `${m[1]}//${m[2]}${u}`;
  const out: string[] = [];
  for (const seg of `${(m[3] ?? '').replace(/[^/]*$/, '') || '/'}${u}`.split('/')) {
    if (seg === '..') {
      if (out.length > 1) out.pop();
    } else if (seg !== '.') out.push(seg);
  }
  return `${m[1]}//${m[2]}${out.join('/')}`;
}

/** A host a source can be on: a bracketed IPv6, or labels of letters, digits and hyphens joined by dots; a single label
 *  only with a port, or as localhost ("not a link" is no host). */
export const validHost = (u: UrlParts): boolean =>
  /^\[[0-9a-f:.]+\]$/.test(u.host) ||
  (/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(u.host) && (u.host.indexOf('.') > 0 || !!u.port || u.host === 'localhost'));

/** Second-level labels under a country code: `example.co.uk` is Example's. */
const SLD = ['co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'ne', 'or'];

/** The name a source's link's host owner registered, for the source's default name: `http://res.example.co.uk` →
 *  "Example", `http://line.my-tv.com` → "My tv". Undefined for a link that does not parse, an IP address, localhost,
 *  or a label that names nothing (one letter, digits only). */
export function brand(url: string): string | undefined {
  const u = parseUrl(url);
  if (!u) return undefined;
  const h = u.host;
  if (h.indexOf(':') >= 0) return undefined; // IPv6, bracketed or not
  if (h === 'localhost' || /^\d+(\.\d+){3}$/.test(h)) return undefined;
  const labels = h.split('.');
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

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The http(s) link a base64 text stands for, or null. Some providers hand out their links encoded; plain text, a
 *  link to anything else or bytes that are no UTF-8 give null, never an error. */
function base64Link(text: string): string | null {
  // URL-safe and standard letters may be mixed, and padding may be missing or doubled: only the letters count.
  const letters = text.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  if (letters.length < 12 || letters.length % 4 === 1 || !/^[A-Za-z0-9+/]+$/.test(letters)) return null;
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of letters) {
    acc = ((acc << 6) | BASE64.indexOf(ch)) & 0xfff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes)).trim();
  } catch (_e) {
    return null;
  }
  // A decoder that ignores `fatal` (Hermes) puts U+FFFD where the bytes were not UTF-8.
  if (decoded.indexOf('\ufffd') >= 0) return null;
  return /^https?:\/\//i.test(decoded) ? decoded : null;
}

/** What the user pasted, as an absolute URL to check with `parseUrl` and `validHost`. Only the noise around a link is
 *  removed (edges, HTML-escaped ampersands, base64, an Xtream app's pseudo-scheme, a lost slash); the scheme, host,
 *  port and path stay as typed, and a missing scheme becomes http, the one every panel answers on. */
export function normalizeInputUrl(raw: string): string {
  let s = raw.trim().replace(/&amp;/gi, '&');
  // A link copied in one piece has no spaces and no scheme yet; anything else is not worth decoding.
  if (!s.includes('://') && !/\s/.test(s)) s = base64Link(s) ?? s;
  s = s.replace(/^(?:xtream|xstream|xtreamcodes|xc):\/\//i, '');
  s = s.replace(/^(https?:\/)(?!\/)/i, '$1/');
  return SCHEME_RE.test(s) ? s : 'http://' + s;
}
/** Any scheme and its "://", in any case: rtmp:// and ftp:// count, so only a link with none gets http. */
const SCHEME_RE = /^[a-z][a-z\d+.-]*:\/\//i;

interface XtreamPath {
  /** Left out for the short form, which names no kind. */
  kind?: 'live' | 'movie' | 'series';
  /** Origin plus any folders before the login, as typed. */
  base: string;
  user: string;
  pass: string;
  /** The panel's stream_id. */
  id: number;
  /** Lowercased; left out when the id has none. */
  ext?: string;
}

type Kind = NonNullable<XtreamPath['kind']>;
const KINDS: readonly string[] = ['live', 'movie', 'series'];
// A panel's own words in these places mean another kind of link (catch-up, HLS, players), not a short-form login.
const NOT_A_USER: readonly string[] = [...KINDS, 'timeshift', 'hls', 'play', 'streaming'];
const NOT_A_FOLDER: readonly string[] = [...KINDS, 'timeshift'];
const ID_RE = /^(\d{1,15})(?:\.([A-Za-z0-9\]]{1,8}))?$/;

/** The parts of an Xtream stream link: `{base}/{kind}/{user}/{pass}/{id}[.ext]`, or the short form without the kind.
 *  Read from the path alone, so a pasted stream is recognised without opening it. The login sits at the same two
 *  places from the end in both forms, which the credential helpers below rely on. */
export function parseXtreamPath(url: string, parts = parseUrl(url)): XtreamPath | null {
  if (!parts) return null;
  // One trailing slash is allowed; the path always starts with "/", so its first segment is the empty one before it.
  const path = parts.path.endsWith('/') ? parts.path.slice(0, -1) : parts.path;
  const segments = path.split('/');
  if (segments.length < 4) return null;
  const [user = '', pass = '', last = ''] = segments.slice(-3);
  const folders = segments.slice(0, -3);
  const idParts = ID_RE.exec(last);
  if (!idParts || user === '' || pass === '') return null;

  const found: XtreamPath = { base: '', user: decode(user), pass: decode(pass), id: Number(idParts[1]) };
  if (idParts[2]) found.ext = idParts[2].toLowerCase();
  const word = (folders[folders.length - 1] ?? '').toLowerCase();
  if (KINDS.includes(word)) {
    found.kind = word as Kind;
    found.base = parts.origin + folders.slice(0, -1).join('/');
    return found;
  }
  if (NOT_A_USER.includes(user.toLowerCase()) || folders.some((f) => NOT_A_FOLDER.includes(f.toLowerCase())))
    return null;
  found.base = parts.origin + folders.join('/');
  return found;
}

// Paths that are a stream, never a list or a server: requesting one opens a connection on the account. HLS: media
// playlist names, numeric ids and /live/ folders; other .m3u8 names are taken for lists.
const STREAM_RE =
  /\/(hls|hlsr|timeshift|play|streaming)\/|\/(live|timeshift)\.php$|\.(ts|m4s|mp4|mkv|avi|mov|m4v|webm|flv|mpd|mp3|aac)$|\/(index|master|chunklist[^/]*|prog_index|mono|\d+)\.m3u8$|\/live\/.*\.m3u8$/i;

/** A link to a stream (any Xtream stream path included). Detection never claims one for a kind that would request it. */
export const isStreamLink = (url: string): boolean => {
  const u = parseUrl(url);
  return !!u && (STREAM_RE.test(u.path) || !!parseXtreamPath(url, u));
};

/** Query parameters whose values are credentials. */
const SECRET_PARAM_RE =
  /^(user|username|uname|login|pass|password|pwd|token|auth|key|api_key|apikey|sig|signature|session|mac)$/i;

/** Removes userinfo, secret query parameters and the Xtream path pair. Deterministic: it feeds ids. `u` and `x`: the
 *  link already parsed. */
export function stripCredentials(url: string, u = parseUrl(url), x = u && parseXtreamPath(url, u)): string {
  if (!u) return url;
  let path = u.path;
  if (x) {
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

/** Credentials taken out of stored links: a value's place is its reference, so it never moves. '' is a free place. */
export class SealTable {
  private readonly at = new Map<string, number>();
  private free: number[] = [];
  /** References given since the last `begin`. */
  private used = new Set<number>();

  constructor(readonly values: string[] = []) {
    values.forEach((v, i) => (v ? this.at.set(v, i) : this.free.push(i)));
  }

  /** The reference that stands for `value`. */
  ref(value: string): string {
    if (!value) return '';
    let i = this.at.get(value);
    if (i === undefined) {
      this.at.set(value, (i = this.free.pop() ?? this.values.length));
      this.values[i] = value;
    }
    this.used.add(i);
    return `${MARK}${i}${MARK}`;
  }

  /** New lists start: the references they take are counted from here. */
  begin(): void {
    this.used = new Set();
  }

  /** The new lists have replaced the old ones: frees the values only the old ones referred to. False: none. */
  prune(): boolean {
    const before = this.free.length;
    this.values.forEach((v, i) => {
      if (!v || this.used.has(i)) return;
      this.at.delete(v);
      this.values[i] = '';
      this.free.push(i);
    });
    return this.free.length > before;
  }

  /** The values `sealed` refers to. */
  within(sealed: string): string[] {
    return (sealed.match(/\u0001\d+\u0001/g) ?? []).map((r) => unseal(r, this.values));
  }
}

/** Replaces every credential in `url` with a reference into `table` (deduplicated; the index is the reference). `u`
 *  and `x`: the link already parsed. */
export function seal(url: string, table: SealTable, u = parseUrl(url), x = u && parseXtreamPath(url, u)): string {
  if (!u) return url;
  const ref = (v: string): string => table.ref(v);
  const userinfo = u.userinfo !== undefined ? `${ref(u.userinfo)}@` : '';
  let path = u.path;
  if (x) {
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

let enc: TextEncoder | undefined;
/** FNV-1a 32-bit over UTF-8, so ids match across runtimes. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  const bytes = (enc || (enc = new TextEncoder())).encode(s);
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ (bytes[i] as number), 0x01000193);
  return h >>> 0;
}

/**
 * Stable id of a playlist entry: the Xtream stream id in its URL (equal to the API's stream_id, so channel ids survive
 * the Xtream → M3U fallback), else tvg-id, else a hash of the URL without credentials. `tvg` says the id came from
 * tvg-id: providers repeat one for SD, HD and FHD, so a repeated one is told apart by its URL (see m3u/parse).
 */
export function ridOf(
  url: string,
  tvgId: string | undefined,
  u = parseUrl(url),
  x = u && parseXtreamPath(url, u),
): { rid: string; tvg: boolean } {
  if (x) return { rid: String(x.id), tvg: false };
  if (tvgId && tvgId.trim()) return { rid: tvgId.trim(), tvg: true };
  return { rid: urlHash(url, u, x), tvg: false };
}

export const urlHash = (url: string, u = parseUrl(url), x = u && parseXtreamPath(url, u)): string =>
  `h${fnv1a(stripCredentials(url, u, x).toLowerCase()).toString(36)}`;
