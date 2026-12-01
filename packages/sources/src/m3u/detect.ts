// Recognizes a playlist URL without any request. Links that look like a stream are never claimed: fetching them to
// look inside would open a connection on the account.
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';
import { isStreamLink, parseUrl } from '../core/url';

export function detectM3u(input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (!u || (u.scheme !== 'http' && u.scheme !== 'https') || /\/manifest\.json$/i.test(u.path) || isStreamLink(url)) return [];
  if (!u.path.replace(/\//g, '') && !u.query) return [];
  const data: Record<string, string> = { url };
  if (input.epg) data.epg = input.epg;
  return [{ kind: 'm3u', score: /\.m3u8?$/i.test(u.path) ? 50 : 20, data }];
}
