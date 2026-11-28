// Shared input preprocessing for source descriptors (DESIGN §3 steps 1-2). Pure string code: no URL/atob globals
// (not in the ES lib and not needed), so every build and every thread can import it.
import type { SourceInput } from './types';

/** A URL split exactly as typed: scheme, port and path are never rebuilt. */
export interface UrlParts {
  /** Lowercased scheme without ':' ('http', 'https', ...). */
  scheme: string;
  /** `user:pass` before '@', when present (a credential). */
  userinfo?: string;
  /** Host as typed (lowercased), without port. */
  host: string;
  port?: string;
  /** Path as typed ('' or starting with '/'). */
  path: string;
  /** Raw query without '?'. */
  query: string;
  /** Raw fragment without '#'. */
  hash: string;
  /** scheme://host[:port] as typed (no userinfo). */
  origin: string;
}

const URL_RE = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#([\s\S]*))?$/i;

/** Splits an absolute URL. Returns null for anything that is not `scheme://authority...`. */
export function parseUrl(s: string): UrlParts | null {
  const m = URL_RE.exec(s.trim());
  if (!m) return null;
  let authority = m[2] ?? '';
  let userinfo: string | undefined;
  const at = authority.lastIndexOf('@');
  if (at >= 0) { userinfo = authority.slice(0, at); authority = authority.slice(at + 1); }
  let host = authority, port: string | undefined;
  const pm = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(authority);
  if (pm) { host = pm[1] ?? ''; if (pm[2]) port = pm[2]; }
  if (!host) return null;
  const scheme = (m[1] ?? '').toLowerCase();
  host = host.toLowerCase();
  const out: UrlParts = { scheme, host, path: m[3] ?? '', query: m[4] ?? '', hash: m[5] ?? '', origin: `${scheme}://${host}${port ? `:${port}` : ''}` };
  if (userinfo !== undefined) out.userinfo = userinfo;
  if (port) out.port = port;
  return out;
}

function decodeComponent(s: string): string {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (_e) { return s; }
}

/** application/x-www-form-urlencoded parse (URLSearchParams semantics: '+' is a space); the first value of a key wins. */
export function parseQuery(qs: string): Record<string, string> {
  const out: Record<string, string> = {};
  const q = qs.charAt(0) === '?' ? qs.slice(1) : qs;
  if (!q) return out;
  for (const part of q.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = decodeComponent(eq < 0 ? part : part.slice(0, eq));
    if (k in out) continue;
    out[k] = eq < 0 ? '' : decodeComponent(part.slice(eq + 1));
  }
  return out;
}

/** First non-blank value among `keys` (exact key match, then case-insensitive). */
export function queryValue(q: Record<string, string>, keys: readonly string[]): string | undefined {
  for (const k of keys) { const v = q[k]; if (v !== undefined && v.trim()) return v.trim(); }
  const lower: Record<string, string> = {};
  for (const k of Object.keys(q)) { const lk = k.toLowerCase(); if (!(lk in lower)) lower[lk] = q[k] ?? ''; }
  for (const k of keys) { const v = lower[k]; if (v !== undefined && v.trim()) return v.trim(); }
  return undefined;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard or URL-safe base64 → UTF-8 string; null when the input is not base64. */
export function decodeBase64Utf8(s: string): string | null {
  const t = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!t || !/^[A-Za-z0-9+/]+$/.test(t) || t.length % 4 === 1) return null;
  const bytes: number[] = [];
  let buf = 0, bits = 0;
  for (let i = 0; i < t.length; i++) {
    buf = (buf << 6) | B64.indexOf(t.charAt(i));
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((buf >> bits) & 0xff); }
  }
  let enc = '';
  for (const b of bytes) enc += `%${b < 16 ? '0' : ''}${b.toString(16)}`;
  try { return decodeURIComponent(enc); } catch (_e) { return null; }
}

/** ARVIO decodeLegacyBase64Url (IR:2068-2081): only when the input has no '://', no whitespace, and decodes to http(s). */
export function decodeLegacyBase64Url(value: string): string | null {
  const t = value.trim();
  if (t.length < 12 || t.indexOf('://') >= 0 || /\s/.test(t)) return null;
  const d = decodeBase64Utf8(t);
  if (!d) return null;
  const dt = d.trim();
  return /^https?:\/\//i.test(dt) ? dt : null;
}

const XTREAM_PREFIX_RE = /^(?:xtream|xstream|xtreamcodes|xc):\/\//i;

/**
 * Host normalization for Xtream-style inputs (ARVIO normalizeXtreamHost, IR:2180-2206): strips the
 * xtream:// xstream:// xtreamcodes:// xc:// prefixes, repairs `http:/host`, defaults the scheme to http://,
 * drops a trailing '/'. Scheme and port are kept exactly as typed. Returns null for a blank host.
 */
export function normalizeHost(host: string): string | null {
  let h = host.trim().replace(XTREAM_PREFIX_RE, '');
  h = h.replace(/^(https?):\/(?!\/)/i, '$1://');
  h = h.replace(/\/+$/, '');
  if (!h) return null;
  return /^https?:\/\//i.test(h) ? h : `http://${h}`;
}

export interface Triplet { host: string; user: string; pass: string }

/** `host user pass` split on newlines (exactly three non-blank lines) or on whitespace (exactly three tokens). */
export function splitTriplet(text: string): Triplet | null {
  const t = text.trim();
  if (!t) return null;
  const lines = t.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  const parts = lines.length === 3 ? lines : (lines.length === 1 ? t.split(/\s+/).filter(Boolean) : []);
  if (parts.length !== 3) return null;
  const [host, user, pass] = parts as [string, string, string];
  // The first token must look like a host: a URL, an xtream prefix, or host[:port][/path].
  if (!XTREAM_PREFIX_RE.test(host) && !/^https?:\/\//i.test(host) && !/^[a-z0-9.-]+(?::\d+)?(?:\/\S*)?$/i.test(host)) return null;
  return { host, user, pass };
}

/** Result of the shared preprocessing (§3 steps 1-2). */
export interface PreparedInput {
  /** Trimmed text after `&amp;` decoding and legacy base64 decoding. */
  text: string;
  /** Parsed URL when `text` is a single URL (an xtream:// prefix is rewritten to http://). */
  url?: UrlParts;
  /** `host user pass` triplet, from the text or from `fields` (url/server/host + username/user + password/pass). */
  triplet?: Triplet;
  /** Normalized base (`normalizeHost`) of the triplet host. */
  tripletBase?: string;
  /** True when the input used an xtream:// style prefix. */
  xtreamPrefix: boolean;
  /** True when the text was a legacy base64 URL. */
  base64: boolean;
}

/** Step 1-2 of DESIGN §3, shared by every descriptor: trim, `&amp;` → `&`, legacy base64, triplet, prefixes, default scheme. */
export function prepareInput(input: SourceInput): PreparedInput {
  let text = (input.text ?? '').replace(/^﻿/, '').trim().replace(/&amp;/gi, '&');
  let base64 = false;
  const b = decodeLegacyBase64Url(text);
  if (b) { text = b.replace(/&amp;/gi, '&'); base64 = true; }
  const xtreamPrefix = XTREAM_PREFIX_RE.test(text);
  const out: PreparedInput = { text, xtreamPrefix, base64 };
  const f = input.fields;
  if (f) {
    const host = f.url ?? f.server ?? f.host ?? f.base;
    const user = f.username ?? f.user;
    const pass = f.password ?? f.pass;
    if (host && host.trim() && user && user.trim() && pass && pass.trim()) {
      out.triplet = { host: host.trim(), user: user.trim(), pass: pass.trim() };
    }
  }
  if (!out.triplet && text && !text.startsWith('#')) {
    const t = splitTriplet(text);
    if (t) out.triplet = t;
  }
  if (out.triplet) {
    const base = normalizeHost(out.triplet.host);
    if (base) out.tripletBase = base; else delete out.triplet;
  }
  if (!out.triplet && text && !/\s/.test(text)) {
    const candidate = xtreamPrefix ? normalizeHost(text) : (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : null);
    const u = candidate ? parseUrl(candidate) : null;
    if (u) out.url = u;
  }
  return out;
}

/** Ensures a scheme: `host[:port]/path` → `http://host[:port]/path`; URLs with a scheme are returned unchanged. */
export function withDefaultScheme(s: string): string {
  const t = s.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `http://${t}`;
}

export type XtreamStreamKind = 'live' | 'movie' | 'series';
export interface XtreamStreamPath {
  /** Undefined for the short `/U/P/ID` live form. */
  kind?: XtreamStreamKind;
  /** origin + sub-path prefix before the credential segments, as typed. */
  base: string;
  u: string;
  p: string;
  id: number;
  /** Extension without the dot (lowercased), when present. */
  ext?: string;
  /** True for the short `/U/P/ID` form. */
  short: boolean;
}

const KIND_SEG = /^(live|movie|series)$/i;
const ID_SEG = /^(\d{1,15})(?:\.([A-Za-z0-9\]]{1,8}))?$/;

/**
 * Xtream-shaped stream URL → its parts: `{base}/live|movie|series/U/P/ID.ext` (IR:8806-8818) or the short live form
 * `{base}/U/P/ID[.ext]` (R-data §2). u/p are percent-decoded. Returns null for any other shape.
 */
export function parseXtreamStreamPath(url: string): XtreamStreamPath | null {
  const u = parseUrl(url);
  if (!u) return null;
  const segs = u.path.split('/');
  // segs[0] is '' (path starts with '/'); drop one trailing empty segment.
  if (segs.length && segs[segs.length - 1] === '') segs.pop();
  const n = segs.length;
  if (n < 4) return null;
  const idm = ID_SEG.exec(segs[n - 1] ?? '');
  if (!idm) return null;
  const id = Number(idm[1]);
  if (!Number.isSafeInteger(id)) return null;
  const ext = idm[2] ? idm[2].toLowerCase() : undefined;
  const kindSeg = segs[n - 4] ?? '';
  const userSeg = segs[n - 3] ?? '', passSeg = segs[n - 2] ?? '';
  if (!userSeg || !passSeg) return null;
  const dec = (s: string): string => { try { return decodeURIComponent(s); } catch (_e) { return s; } };
  if (n >= 5 && KIND_SEG.test(kindSeg)) {
    const out: XtreamStreamPath = { kind: kindSeg.toLowerCase() as XtreamStreamKind, base: u.origin + segs.slice(0, n - 4).join('/'), u: dec(userSeg), p: dec(passSeg), id, short: false };
    if (ext) out.ext = ext;
    return out;
  }
  if (KIND_SEG.test(userSeg) || /^(timeshift|hls|play|streaming)$/i.test(userSeg)) return null;
  for (let i = 1; i < n - 3; i++) if (/^(live|movie|series|timeshift)$/i.test(segs[i] ?? '')) return null;
  const out: XtreamStreamPath = { base: u.origin + segs.slice(0, n - 3).join('/'), u: dec(userSeg), p: dec(passSeg), id, short: true };
  if (ext) out.ext = ext;
  return out;
}
