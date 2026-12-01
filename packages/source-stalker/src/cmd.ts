// Portal commands (`cmd`): what a list row carries, how it is kept, and the URL a create_link answer holds.
// A row's command is kept without anything temporary or secret, as `<command>#tuo:<solution>:<0|1>` (1 = the URL is
// played as it is). The solution prefix goes to the end because the store only recognises credentials in the path of a
// stored value that starts with its scheme.
import { parseUrl } from '@monktv/source-core';
import type { StalkerCfg } from './descriptor';
import { StalkerError, sameOrigin } from './portal';

const SOLUTION = /^(ffmpeg|ffrt\d*|auto)\s+/i;
const MARK = /#tuo:([a-z0-9]*):([01])$/i;
const MAX_CMD = 8192;
const LOOPBACK = /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\])$/i;
const MAC_SLOT = '{mac}';

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The MAC as it is or percent-encoded, in any case. */
const macRe = (mac: string): RegExp => new RegExp(mac.split(':').map(escapeRe).join('(?::|%3A)'), 'gi');

/** `ffmpeg "http://…"` → `['ffmpeg', 'http://…']`. */
export function splitCmd(raw: string): [solution: string, rest: string] {
  let s = raw.trim();
  const m = SOLUTION.exec(s);
  if (m) s = s.slice(m[0].length).trim();
  const q = s.charAt(0);
  if ((q === '"' || q === "'") && s.length > 1 && s.charAt(s.length - 1) === q) s = s.slice(1, -1).trim();
  return [m ? m[1]!.toLowerCase() : '', s];
}

/** A loopback address is the placeholder of a portal, unless the portal itself is there. */
const placeholder = (url: string, endpoint: string): boolean => {
  const u = parseUrl(url);
  return !!u && LOOPBACK.test(u.host) && !sameOrigin(url, endpoint);
};

/** What a row keeps of its command, or undefined when it has none. `tmpLink`: the row says its link is temporary. */
export function storeCmd(raw: unknown, tmpLink: boolean, cfg: Pick<StalkerCfg, 'mac'>, endpoint: string): string | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_CMD) return undefined;
  const [solution, rest] = splitCmd(raw);
  const u = /^https?:/i.test(rest) && !/\s/.test(rest) ? parseUrl(rest) : null;
  // OwnTV StalkerClient.isDirectPlayUrl: a real host plus a query or a file name is already the stream (create_link
  // blanks the stream id of those).
  const direct = !!u && !tmpLink && !placeholder(rest, endpoint) && (!!u.query || u.path.indexOf('.') >= 0);
  let s = rest.replace(/([?&])play_token=[^&#\s]*(&)?/gi, (_m, lead: string, next?: string) => (next ? lead : ''));
  if (cfg.mac) s = s.replace(macRe(cfg.mac), MAC_SLOT);
  return s ? `${s}#tuo:${solution}:${direct ? 1 : 0}` : undefined;
}

export interface StoredCmd { cmd: string; direct: boolean }
/** The reverse of storeCmd: the command for create_link, or the URL to play. */
export function readCmd(stored: string, cfg: Pick<StalkerCfg, 'mac'>): StoredCmd {
  const m = MARK.exec(stored);
  const direct = !!m && m[2] === '1';
  const body = m ? stored.slice(0, m.index) : stored;
  const mac = cfg.mac || '';
  const s = body.split(MAC_SLOT).join(direct ? encodeURIComponent(mac) : mac);
  return { cmd: !direct && m && m[1] ? `${m[1]} ${s}` : s, direct };
}

/**
 * The http(s) URL of a create_link answer (or of a direct row). A path is on the portal's origin. Refused: other schemes,
 * anything with spaces, quotes or control characters (the rest of a player command line), loopback placeholders, and a
 * link that takes the user's identity to another origin. No error contains the value.
 */
export function playableUrl(raw: unknown, cfg: StalkerCfg, endpoint: string): string {
  const bad = (): StalkerError => new StalkerError('STALKER_BAD_LINK', 'the portal did not answer with an http(s) link');
  if (typeof raw !== 'string' || raw.length > MAX_CMD) throw bad();
  let url = splitCmd(raw)[1];
  if (/^\/[^/]/.test(url)) url = parseUrl(endpoint)!.origin + url;
  if (!/^https?:\/\//i.test(url) || /[\s"'`<>\\\u0000-\u001f\u007f]/.test(url)) throw bad();
  const u = parseUrl(url);
  if (!u || placeholder(url, endpoint)) throw bad();
  if (!sameOrigin(url, endpoint) && hasIdentity(url, cfg)) {
    throw new StalkerError('STALKER_LINK_OTHER_ORIGIN', `the link takes the account data to ${u.origin}`, u.origin);
  }
  return url;
}

/** Whether `s` holds one of the user's identity values, as it is or percent-encoded. */
export function hasIdentity(s: string, cfg: StalkerCfg): boolean {
  if (cfg.mac && macRe(cfg.mac).test(s)) return true;
  let plain = s;
  try { plain = decodeURIComponent(s); } catch (_e) { /* not encoded */ }
  return [cfg.login, cfg.password, cfg.sn, cfg.deviceId, cfg.deviceId2, cfg.signature]
    .some((v) => !!v && v.length > 2 && (s.indexOf(v) >= 0 || plain.indexOf(v) >= 0));
}
