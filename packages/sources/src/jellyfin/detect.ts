// A Jellyfin server: a server address (with its sub-path) or a jellyfin-web link. The probe asks /System/Info/Public
// before any login is sent, so a guess here costs one anonymous request.
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';
import { isStreamLink, parseUrl } from '../core/url';

const OTHER_RE = /\.(php|m3u8?|json|ts|mp4|mkv)$|\/c\/?$|stalker_portal|\/(live|movie|series)\//i;
const WEB_RE = /\/web(\/(index\.html)?)?$/i;

export function detectJellyfin(input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (
    !u ||
    (u.scheme !== 'http' && u.scheme !== 'https') ||
    u.query ||
    OTHER_RE.test(u.path) ||
    isStreamLink(url) ||
    (input.mac || '').trim()
  )
    return [];
  const path = u.path.replace(WEB_RE, '').replace(/\/+$/, '');
  const data: Record<string, string> = { base: u.origin + path };
  const user = (input.user || '').trim();
  if (user) {
    data.user = user;
    // Sent exactly as typed: a Jellyfin password can be empty.
    data.pass = input.pass || '';
    return [{ kind: 'jellyfin', score: 65, data }];
  }
  // A bare address asks for the login like an Xtream panel; a sub-path only after a playlist probe failed.
  return [{ kind: 'jellyfin', score: path && !WEB_RE.test(u.path) ? 10 : 45, data, needs: ['user', 'pass'] }];
}
