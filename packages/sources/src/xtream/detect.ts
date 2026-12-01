// Recognizes an Xtream Codes login from what the user typed, without any request. A pasted stream link
// (/live/U/P/ID.ts) is classified by its path, so adding it never opens the stream.
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';
import { parseQuery, parseUrl, parseXtreamPath, queryValue } from '../core/url';

const FILE_RE = /^(.*?)\/(get|player_api|xmltv|panel_api|streaming\/timeshift)\.php$/i;

export function detectXtream(input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (!u || (u.scheme !== 'http' && u.scheme !== 'https')) return [];
  const q = parseQuery(u.query);
  const user = (input.user || '').trim() || queryValue(q, ['username', 'user', 'uname']);
  const pass = (input.pass || '').trim() || queryValue(q, ['password', 'pass', 'pwd']);
  const claim = (base: string, score: number, m3u?: string): Claim[] => {
    const data: Record<string, string> = { base: base.replace(/\/+$/, ''), user: user || '', pass: pass || '' };
    if (m3u) data.m3u = m3u;
    if (input.epg) data.epg = input.epg;
    const c: Claim = { kind: 'xtream', score, data };
    if (!user || !pass) c.needs = !user && !pass ? ['user', 'pass'] : !user ? ['user'] : ['pass'];
    return [c];
  };
  const file = FILE_RE.exec(u.path);
  // An M3U link of a panel (get.php) keeps the playlist as fallback for when the API fails.
  if (file)
    return claim(
      u.origin + file[1],
      90,
      file[2]!.toLowerCase() === 'get' && queryValue(q, ['password', 'pass', 'pwd']) ? url : undefined,
    );
  const x = parseXtreamPath(url);
  if (x && (x.kind || !x.ext || x.ext === 'ts' || x.ext === 'm3u8')) {
    const data: Record<string, string> = { base: x.base, user: x.user, pass: x.pass };
    if (input.epg) data.epg = input.epg;
    return [{ kind: 'xtream', score: 80, data }];
  }
  if (user && pass) return claim(u.origin + u.path, /\.m3u8?$/i.test(u.path) ? 15 : 60);
  // A bare server address: the panel needs a login.
  return u.path.replace(/\//g, '') || u.query ? [] : claim(u.origin, 40);
}
