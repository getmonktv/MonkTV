// @monktv/source-xtream/descriptor: pure, ≤ 1 kB gz, importable by every build (DESIGN §1.2, §2.3, §3).
// detect() implements §3 steps 1-3 and 5; step 4 (the Stalker shape) is claimed by @monktv/source-stalker/descriptor with a
// higher score, so this descriptor never needs to know about it.
import { SOURCE_API_VERSION, parseQuery, parseXtreamStreamPath, prepareInput, queryValue } from '@monktv/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@monktv/source-core';

/**
 * Xtream config. `user` and `pass` live in the credential record only (descriptor `secrets`). Scheme, port and sub-path
 * of `base` are kept exactly as typed. `outputs`, `serverTz`, `serverOffsetMin` and `skewMs` are public facts that
 * `probe()` copies from `player_api.php` so the UI-thread resolver can build catch-up URLs without a request.
 */
export interface XtreamCfg {
  base: string; user: string; pass: string;
  formatHint?: 'm3u8' | 'ts';
  /** Per-source setting: 'auto' (default) or a forced live format. */
  formatPreference?: 'auto' | 'm3u8' | 'ts';
  /** Per-source XMLTV URL that replaces the provider's xmltv.php. */
  epgUrl?: string;
  /** Native builds only. */
  userAgent?: string;
  /** `allowed_output_formats` (informative; empty = unknown/all). */
  outputs?: readonly string[];
  /** `server_info.timezone` (IANA). */
  serverTz?: string;
  /** Fixed server offset from `time_now` vs `timestamp_now`. */
  serverOffsetMin?: number;
  /** Device clock skew at probe time: server epoch − device clock, ms. */
  skewMs?: number;
}

const FILE_RE = /^(.*)\/(get|player_api|xmltv)\.php$/i;
const USER_KEYS = ['username', 'user', 'uname'];
const PASS_KEYS = ['password', 'pass', 'pwd'];

function det(base: string, user: string, pass: string, score: number, hint?: 'm3u8' | 'ts', fallback?: SourceInput): Detection<XtreamCfg> {
  const cfg: XtreamCfg = { base: base.replace(/\/+$/, ''), user, pass };
  const d: Detection<XtreamCfg> = { plugin: 'xtream', cfg, score };
  if (hint) { cfg.formatHint = hint; d.formatHint = hint; }
  if (fallback) d.fallback = fallback;
  return d;
}

export const xtreamDescriptor: SourceDescriptor<XtreamCfg> = {
  id: 'xtream',
  apiVersion: SOURCE_API_VERSION,
  label: 'Xtream Codes',
  priority: 30,
  capabilities: {
    kinds: ['live', 'movie', 'series'], detail: ['movie', 'series'], epg: ['xmltv-url', 'short-epg', 'archive-table'],
    catchup: true, account: true, ids: 'numeric', needs: { cors: true },
  },
  form: [
    { key: 'base', kind: 'url', label: 'Server URL', required: true },
    { key: 'user', kind: 'text', label: 'Username', required: true },
    { key: 'pass', kind: 'secret', label: 'Password', required: true },
  ],
  settings: [
    { key: 'formatPreference', kind: 'select', label: 'Live format', options: ['auto', 'm3u8', 'ts'] },
    { key: 'userAgent', kind: 'text', label: 'User-Agent', nativeOnly: true },
    { key: 'epgUrl', kind: 'url', label: 'EPG URL' },
  ],
  secrets: ['user', 'pass'],
  detect(input: SourceInput): Detection<XtreamCfg> | null {
    const p = prepareInput(input);
    const u = p.url;
    if (u) {
      const q = parseQuery(u.query);
      const m = FILE_RE.exec(u.path);
      if (m || p.xtreamPrefix) {
        const user = queryValue(q, USER_KEYS), pass = queryValue(q, PASS_KEYS);
        if (!user || !pass) return null;
        const o = (q.output || '').toLowerCase();
        const hint = o === 'm3u8' || o === 'hls' ? 'm3u8' : o === 'ts' || o === 'mpegts' ? 'ts' : undefined;
        const isGet = !!m && (m[2] as string).toLowerCase() === 'get';
        return det(u.origin + (m ? m[1] : u.path), user, pass, 90, hint, isGet ? { text: p.text } : undefined);
      }
      const x = parseXtreamStreamPath(p.text);
      if (x && x.kind) return det(x.base, x.u, x.p, 70);
      // A short stream URL `{base}/{u}/{p}/{id}[.ts|.m3u8]` (pasted from a player): the Xtream probe asks player_api.php,
      // which opens no stream, instead of the M3U probe GETting the stream URL itself (a provider connection, ARVIO #849).
      if (x && x.short && (!x.ext || x.ext === 'ts' || x.ext === 'm3u8')) return det(x.base, x.u, x.p, 60);
      return null;
    }
    const t = p.triplet;
    return t && p.tripletBase ? det(p.tripletBase.replace(FILE_RE, '$1'), t.user, t.pass, 85) : null;
  },
};
