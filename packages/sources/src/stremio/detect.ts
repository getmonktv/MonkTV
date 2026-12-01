// A Stremio add-on is its manifest URL (http(s), or a stremio:// link, which is https). The whole URL is a secret.
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';
import { parseUrl } from '../core/url';

export function detectStremio(_input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (!u || !/^(https?|stremio)$/.test(u.scheme) || u.userinfo !== undefined || !/\/manifest\.json$/.test(u.path))
    return [];
  const clean = url.trim().replace(/#.*$/, '');
  return [
    {
      kind: 'stremio',
      score: 100,
      data: { url: u.scheme === 'stremio' ? `https${clean.slice(clean.indexOf(':'))}` : clean },
    },
  ];
}
