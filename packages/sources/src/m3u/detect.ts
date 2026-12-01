// Recognizes a playlist URL without any request. Links that look like a stream are never claimed, and a link that does
// not look like a list is claimed only once the user said it is a playlist: fetching a video to look inside would open
// a connection on the account.
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';
import { isStreamLink, parseUrl } from '../core/url';

/** A list by its name or its query (get.php is the panel's playlist), or a host that serves text files. */
const LIST_RE = /\.(m3u8?|txt)$|m3u|playlist|get\.php|[?&](type|output)=/i;
const TEXT_HOSTS_RE = /(^|\.)(github\.io|githubusercontent\.com|gitlab\.com|pastebin\.com|codeberg\.page)$/i;

export function detectM3u(input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (
    !u ||
    (u.scheme !== 'http' && u.scheme !== 'https') ||
    /\/manifest\.json$/i.test(u.path) ||
    isStreamLink(url) ||
    input.playlist === false
  )
    return [];
  if (!u.path.replace(/\//g, '') && !u.query) return [];
  const data: Record<string, string> = { url };
  if (input.epg) data.epg = input.epg;
  const named = LIST_RE.test(`${u.path}?${u.query}`) || TEXT_HOSTS_RE.test(u.host);
  const claim: Claim = { kind: 'm3u', score: /\.m3u8?$/i.test(u.path) ? 50 : 20, data };
  if (!named && !input.playlist) {
    // A sign-in typed with it: a panel or a server, not a playlist (which carries its own access in the link).
    if ((input.user || '').trim() || input.pass) return [];
    claim.needs = ['playlist'];
  }
  return [claim];
}
