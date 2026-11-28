// Credential handling for stored URLs (DESIGN §2 intro, §2.1 Locator/UrlTemplate). Credentials never enter a snapshot
// chunk: Xtream-shaped paths become a template whose u/p live in the credential record.
import { parseQuery, parseUrl, parseXtreamStreamPath } from './input';
import type { XtreamStreamPath } from './input';
import { Ext } from './types';
import type { Locator, UrlTemplate } from './types';

/** Query parameters whose values are credentials (DESIGN §2: user|username|pass|password|token, plus common aliases). */
export const SECRET_PARAM_RE = /^(user|username|uname|pass|password|pwd|token|auth|key|api_key|apikey|sig|signature|session|mac)$/i;

export const TEMPLATE_PATTERNS = {
  live: '{base}/live/{u}/{p}/{id}.{ext}',
  movie: '{base}/movie/{u}/{p}/{id}.{ext}',
  series: '{base}/series/{u}/{p}/{id}.{ext}',
  short: '{base}/{u}/{p}/{id}',
  shortExt: '{base}/{u}/{p}/{id}.{ext}',
} as const;

const EXT_NAMES: Record<string, number> = { ts: Ext.ts, m3u8: Ext.m3u8, mp4: Ext.mp4, mkv: Ext.mkv, avi: Ext.avi };
const EXT_BY_NUM: Record<number, string> = { [Ext.ts]: 'ts', [Ext.m3u8]: 'm3u8', [Ext.mp4]: 'mp4', [Ext.mkv]: 'mkv', [Ext.avi]: 'avi' };

/** Extension string → 4-bit `Ext` (junk such as `.null]`, `.jpg` → `Ext.other`; empty → `Ext.none`). */
export function extFromString(ext: string | undefined | null): number {
  if (!ext) return Ext.none;
  const e = ext.toLowerCase().replace(/^\./, '');
  if (!e) return Ext.none;
  return EXT_NAMES[e] ?? Ext.other;
}

/** `Ext` → extension string ('' for none/other). */
export function extName(ext: number): string {
  return EXT_BY_NUM[ext] ?? '';
}

/**
 * Removes every credential from a URL: userinfo, secret query values (the parameter is dropped), and the u/p
 * segments of an Xtream-shaped path (replaced by `{u}/{p}`). Deterministic, so it can feed FNV-1a rids.
 */
export function stripCredentials(url: string): string {
  const u = parseUrl(url);
  if (!u) return url;
  let path = u.path;
  const x = parseXtreamStreamPath(url);
  if (x) {
    const segs = path.split('/');
    if (segs[segs.length - 1] === '') segs.pop();
    const n = segs.length;
    segs[n - 3] = '{u}';
    segs[n - 2] = '{p}';
    path = segs.join('/');
  }
  let query = '';
  if (u.query) {
    const kept: string[] = [];
    for (const part of u.query.split('&')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      const name = eq < 0 ? part : part.slice(0, eq);
      let decoded = name;
      try { decoded = decodeURIComponent(name); } catch (_e) { /* keep raw */ }
      if (!SECRET_PARAM_RE.test(decoded)) kept.push(part);
    }
    if (kept.length) query = `?${kept.join('&')}`;
  }
  return `${u.origin}${path}${query}${u.hash ? `#${u.hash}` : ''}`;
}

/** True when the URL carries a credential (userinfo, a secret query value, or an Xtream-shaped path). */
export function hasCredentials(url: string): boolean {
  const u = parseUrl(url);
  if (!u) return false;
  if (u.userinfo) return true;
  if (parseXtreamStreamPath(url)) return true;
  const q = parseQuery(u.query);
  for (const k of Object.keys(q)) if (SECRET_PARAM_RE.test(k) && q[k]) return true;
  return false;
}

/**
 * Whether a URL prefix (up to the last '/', as packed by the catalog store) must go to the credential record:
 * it has userinfo or a secret query value, it ends in an Xtream-shaped `/live|movie|series/X/Y/` pair, or it contains
 * one of the known u/p pairs as consecutive path segments (raw or percent-encoded).
 */
export function isSecretPrefix(prefix: string, knownPairs: readonly { u: string; p: string }[] = []): boolean {
  const u = parseUrl(prefix);
  if (!u) return false;
  if (u.userinfo) return true;
  const q = parseQuery(u.query);
  for (const k of Object.keys(q)) if (SECRET_PARAM_RE.test(k) && q[k]) return true;
  if (/\/(live|movie|series|timeshift)\/[^/]+\/[^/]+(\/|$)/i.test(u.path)) return true;
  if (knownPairs.length) {
    const segs = u.path.split('/');
    for (let i = 0; i + 1 < segs.length; i++) {
      const a = segs[i] ?? '', b = segs[i + 1] ?? '';
      for (const pr of knownPairs) {
        if ((a === pr.u || a === encodeURIComponent(pr.u)) && (b === pr.p || b === encodeURIComponent(pr.p))) return true;
      }
    }
  }
  return false;
}

/** Path-encoded substitution of a UrlTemplate: `{base}`, `{u}`, `{p}`, `{id}`, `{ext}` (`ext` as string or `Ext`). */
export function buildFromTemplate(tpl: Pick<UrlTemplate, 'pattern' | 'base'>, id: number | string, ext: number | string, pair: { u: string; p: string }): string {
  const e = typeof ext === 'number' ? extName(ext) : ext;
  const map: Record<string, string> = {
    base: tpl.base.replace(/\/+$/, ''), u: encodeURIComponent(pair.u), p: encodeURIComponent(pair.p), id: String(id), ext: e,
  };
  let out = tpl.pattern.replace(/\{(base|u|p|id|ext)\}/g, (_m, k: string) => map[k] ?? '');
  if (!e) out = out.replace(/\.$/, '');
  return out;
}

/** Template pattern for a parsed Xtream stream path. */
export function patternOf(x: XtreamStreamPath): string {
  if (x.kind) return TEMPLATE_PATTERNS[x.kind];
  return x.ext ? TEMPLATE_PATTERNS.shortExt : TEMPLATE_PATTERNS.short;
}

const LITERAL_EXT = /^[A-Za-z0-9]{1,8}$/;

/**
 * Splits a stream URL into a credential-free template key + locator parts, or null when it is not Xtream-shaped or
 * the split would lose information. The result is lossless: `buildFromTemplate(t, t.id, t.ext, t.pair)` gives the
 * same URL back (credentials normalised to path-encoding). An extension outside the `Ext` enum (mov, flv, webm, ...)
 * or not in lower case is kept literally in the pattern (e.g. `{base}/movie/{u}/{p}/{id}.mov`, `ext: Ext.other`).
 * Null (the caller keeps a `{ k: 'url' }` locator) for a query, fragment, userinfo, trailing slash or an extension
 * that cannot be a literal (`.null]`).
 */
export function templateOf(url: string): { pattern: string; base: string; pair: { u: string; p: string }; id: number; ext: number; kind?: 'live' | 'movie' | 'series' } | null {
  const x = parseXtreamStreamPath(url);
  if (!x) return null;
  const u = parseUrl(url);
  if (!u || u.query || u.hash || u.userinfo !== undefined || /\/$/.test(u.path) || /[?#]/.test(url.trim().slice(-1))) return null;
  const last = u.path.slice(u.path.lastIndexOf('/') + 1);
  const dot = last.indexOf('.');
  const rawExt = dot >= 0 ? last.slice(dot + 1) : '';
  const ext = extFromString(rawExt);
  let pattern: string = patternOf(x);
  if (rawExt && extName(ext) !== rawExt) {
    if (!LITERAL_EXT.test(rawExt)) return null;
    pattern = pattern.replace('{ext}', rawExt);
  }
  const out: { pattern: string; base: string; pair: { u: string; p: string }; id: number; ext: number; kind?: 'live' | 'movie' | 'series' } =
    { pattern, base: x.base, pair: { u: x.u, p: x.p }, id: x.id, ext };
  if (x.kind) out.kind = x.kind;
  return out;
}

/** Resolves a Locator to a URL. `tpl` locators need their template and the pair from the credential record. */
export function locatorUrl(loc: Locator, templates: ReadonlyMap<number, Pick<UrlTemplate, 'pattern' | 'base'>>, pair?: { u: string; p: string }): string | undefined {
  if (loc.k === 'url') return loc.url;
  const t = templates.get(loc.tpl);
  if (!t || !pair) return undefined;
  return buildFromTemplate(t, loc.id, loc.ext, pair);
}
