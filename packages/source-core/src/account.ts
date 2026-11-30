// Provider account identity (DESIGN §2.4; ARVIO IptvProviderAccount.kt:8-48, PR #866 point 3). It comes from the saved
// cfg, never from the URL that plays, so a 302 to a CDN edge never splits an account and duplicate playlists of one
// account share one key: Xtream = host + user + pass, Stalker = host + portal path + MAC, M3U = host + path + query.
// An M3U whose entries are Xtream stream URLs (a credential pair in its templates) is that Xtream account. The host is
// the lowercased hostname (scheme and port dropped: one panel answers on http and https). Secrets only enter a hash.
import { parseUrl } from './input';
import { fnv1a32 } from './rid';

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
/** 64 bits of FNV-1a over two seeds: enough to tell a household's accounts apart, and no secret in the key. The seed comes
 *  first: after the text, the second half would follow from the first. The keys are only kept in memory. */
const digest = (s: string): string => `${hex(fnv1a32(s))}${hex(fnv1a32(`\u0001${s}`))}`;
const hostOf = (u: string | undefined): string | undefined => {
  const p = u ? parseUrl(u) : null;
  return p && p.host ? p.host.toLowerCase() : undefined;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/**
 * Account key of a source cfg (the playCfg answer: secrets and template pairs merged), or undefined when the cfg names
 * no remote account (an M3U picked from a file). Equal keys = one connection budget on this device.
 */
export function accountIdentity(plugin: string, cfg: Readonly<Record<string, unknown>>): string | undefined {
  if (plugin === 'xtream') {
    const host = hostOf(str(cfg.base));
    const user = str(cfg.user), pass = str(cfg.pass);
    return host && user && pass !== undefined ? `xtream:${host}:${digest(`${user}\n${pass}`)}` : undefined;
  }
  if (plugin === 'stalker') {
    const p = parseUrl(str(cfg.portal) ?? '');
    if (!p || !p.host) return undefined;
    const mac = (str(cfg.mac) ?? '').toUpperCase();
    return `stalker:${p.host.toLowerCase()}:${digest(`${p.path.replace(/\/+$/, '').toLowerCase()}\n${mac}`)}`;
  }
  if (plugin === 'm3u') {
    const tpls = Array.isArray(cfg.templates) ? (cfg.templates as { base?: unknown; pair?: { u?: unknown; p?: unknown } }[]) : [];
    const t = tpls.find((x) => x && x.pair && typeof x.pair.u === 'string' && typeof x.pair.p === 'string');
    if (t) {
      const host = hostOf(str(t.base));
      if (host) return `xtream:${host}:${digest(`${String(t.pair!.u)}\n${String(t.pair!.p)}`)}`;
    }
    const p = parseUrl(str(cfg.url) ?? '');
    if (!p || !p.host) return undefined;
    return `m3u:${p.host.toLowerCase()}:${digest(`${p.path}?${p.query ?? ''}`)}`;
  }
  if (plugin === 'jellyfin') {
    const host = hostOf(str(cfg.base)), id = str(cfg.userId);
    return host && id ? `jellyfin:${host}:${digest(id)}` : undefined;
  }
  return undefined;
}
