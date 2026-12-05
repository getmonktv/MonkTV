// A Stremio add-on is its manifest URL (http(s), or a stremio:// link, which is https). The whole URL is a secret.
// When the user chose "Stremio add-on", the add-on's base link stands for its manifest.
import type { Claim } from '../core/registry';
import type { SourceEntry, SourceInput } from '../types';

/** The add-ons every device has, switched on (ARVIO's defaultAddons: OpenSubtitles v3). The app always lists them; the
 *  user can switch one off, never remove it. Their links are in the kind's module (BUILTIN). */
export const builtinAddons = (): SourceEntry[] => [
  {
    id: 'builtin-opensubtitles',
    kind: 'stremio',
    name: 'OpenSubtitles v3',
    enabled: true,
    offers: { video: false, subtitles: true },
  },
];
import { parseUrl } from '../core/url';

export function detectStremio(input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (!u || !/^(https?|stremio)$/.test(u.scheme) || u.userinfo !== undefined) return [];
  const manifest = /\/manifest\.json$/.test(u.path);
  if (!manifest && input.kind !== 'stremio') return [];
  const clean = url.trim().replace(/#.*$/, '');
  const https = u.scheme === 'stremio' ? `https${clean.slice(clean.indexOf(':'))}` : clean;
  // The manifest is one JSON request, never a stream.
  const q = https.indexOf('?');
  const full = manifest
    ? https
    : `${(q < 0 ? https : https.slice(0, q)).replace(/\/+$/, '')}/manifest.json${q < 0 ? '' : https.slice(q)}`;
  return [{ kind: 'stremio', score: 100, data: { url: full } }];
}
