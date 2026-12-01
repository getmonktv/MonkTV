// The install URL of an add-on: the URL of its manifest. Its path and query can hold the user's configuration (keys,
// tokens), so THE WHOLE URL IS A SECRET: it belongs in the secret store. Everywhere else the app uses the id and the host.
import { fnv1a32, parseUrl } from '@monktv/source-core';

export type InstallUrlProblem =
  | 'invalid-url'
  /** Neither http(s) nor a stremio:// link to a manifest. */
  | 'unsupported-scheme'
  /** A user name or password before the host: fetch refuses such URLs. */
  | 'userinfo'
  /** The path does not end in /manifest.json (the only transport this client has: no legacy, no IPFS). */
  | 'not-a-manifest';

/** `url` is the secret. `id` and `host` hold no path and no query. */
export interface AddonInstall { readonly id: string; readonly host: string; readonly url: string }
export type InstallResult = { ok: true; install: AddonInstall } | { ok: false; reason: InstallUrlProblem };

const MANIFEST = '/manifest.json';
const hex = (n: number): string => `0000000${n.toString(16)}`.slice(-8);

/**
 * Reads what the user typed or pasted. stremio://host/… is https://host/… (docs/deep-links.md). The scheme and the host
 * are lowercased, a default port and the fragment are dropped; the path and the query stay exactly as they are.
 * `id` is a hash of the whole URL: the same URL always gives the same id. It is not cryptographic: keep it on the
 * device, and when an install has the id of another URL, refuse it (compare the saved URLs).
 */
export function parseInstallUrl(input: string): InstallResult {
  const s = input.trim();
  const u = s.length <= 8192 && !/[\u0000- \u007f\\]/.test(s) ? parseUrl(s) : null;
  if (!u) return { ok: false, reason: /^stremio:\/\/\//i.test(s) ? 'not-a-manifest' : 'invalid-url' };
  if (u.scheme !== 'http' && u.scheme !== 'https' && u.scheme !== 'stremio') return { ok: false, reason: 'unsupported-scheme' };
  if (u.userinfo !== undefined) return { ok: false, reason: 'userinfo' };
  if (!u.path.endsWith(MANIFEST)) return { ok: false, reason: 'not-a-manifest' };
  if (u.port && Number(u.port) > 65535) return { ok: false, reason: 'invalid-url' };
  const scheme = u.scheme === 'http' ? 'http' : 'https';
  const host = u.port && Number(u.port) !== (scheme === 'http' ? 80 : 443) ? `${u.host}:${u.port}` : u.host;
  const url = `${scheme}://${host}${u.path}${u.query ? `?${u.query}` : ''}`;
  return { ok: true, install: { id: `addon_${hex(fnv1a32(`a ${url}`))}${hex(fnv1a32(`b ${url}`))}`, host, url } };
}

/** What comes before /manifest.json, and the query with its '?' (or ''). */
function parts(url: string): { base: string; query: string } {
  const q = url.indexOf('?');
  return { base: url.slice(0, (q < 0 ? url.length : q) - MANIFEST.length), query: q < 0 ? '' : url.slice(q) };
}

/** Percent-encoding of one path part or extra value. encodeURIComponent keeps exactly the characters of stremio-core's
 *  URI_COMPONENT_ENCODE_SET (src/constants.rs). Undefined when there is no valid form. */
function encode(s: string): string | undefined {
  try { return encodeURIComponent(s); } catch (_e) { return undefined; } // a lone surrogate
}

export type Extra = readonly (readonly [name: string, value: string])[];

/**
 * /{resource}/{type}/{id}.json, or /{resource}/{type}/{id}/{extra}.json with extra as a query string (docs/protocol.md).
 * It replaces /manifest.json and keeps the query, as in stremio-core (http_transport.rs). Undefined when a part is
 * empty, is a dot segment (it would leave the path of the configuration) or cannot be encoded.
 */
export function resourceUrl(install: AddonInstall, resource: string, type: string, id: string, extra: Extra = []): string | undefined {
  const path: string[] = [];
  for (const part of [resource, type, id]) {
    const e = encode(part);
    if (!e || e === '.' || e === '..') return undefined;
    path.push(e);
  }
  if (extra.length) {
    const pairs: string[] = [];
    for (const [name, value] of extra) {
      const n = encode(name), v = encode(value);
      if (!n || v === undefined) return undefined;
      pairs.push(`${n}=${v}`);
    }
    path.push(pairs.join('&'));
  }
  const { base, query } = parts(install.url);
  return `${base}/${path.join('/')}.json${query}`;
}

/** The add-on's configuration page: "configure" in place of "manifest.json", as stremio-web does (AddonDetailsModal.js).
 *  A secret like the install URL. The app opens it only when the user asks for it. */
export function configureUrl(install: AddonInstall): string {
  const { base, query } = parts(install.url);
  return `${base}/configure${query}`;
}

/** Shortest configuration part that is masked alone: shorter ones are common words, masked with the path around them. */
const MIN_PART = 6;

/**
 * Every string to give to the log redaction (createRedactingLogger / redactForLog) for an install: the URL, the path
 * before /manifest.json (all the requests start with it), its parts, and the query with each pair and value. Each also
 * percent-decoded.
 */
export function installSecrets(install: AddonInstall): string[] {
  const { base, query } = parts(install.url);
  const path = base.slice(base.indexOf('/', base.indexOf('://') + 3) + 1 || base.length);
  const out = new Set<string>([install.url]);
  const add = (s: string, min = 1): void => {
    if (s.length < min) return;
    out.add(s);
    try {
      const d = decodeURIComponent(s);
      if (d.length >= min) out.add(d);
    } catch (_e) { /* not percent-encoded */ }
  };
  if (path) {
    add(base);
    add(`/${path}/`);
    for (const p of path.split('/')) add(p, MIN_PART);
  }
  if (query) {
    add(query);
    for (const pair of query.slice(1).split('&')) {
      add(pair, MIN_PART);
      add(pair.slice(pair.indexOf('=') + 1), MIN_PART);
    }
  }
  return Array.from(out);
}
