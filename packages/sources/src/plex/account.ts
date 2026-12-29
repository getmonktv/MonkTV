// The user's Plex account on plex.tv, which knows their servers and where each one is now. Only the account's own token
// goes there: never a title, nor what plays.
import { getJson } from '../core/http';
import { obj } from '../core/util';
import type { J } from '../core/util';

const API = 'https://plex.tv/api/v2';
const TIMEOUT_MS = 10_000;

/** What plex.tv calls this app in the user's list of devices. `client`: the id a sign-in is given to. */
const identity = (client: string): Record<string, string> => ({
  Accept: 'application/json',
  'X-Plex-Client-Identifier': client,
  'X-Plex-Product': 'MonkTV',
});

/** plex.tv allows these headers from any page (checked: its preflight echoes them). `post`: an empty POST. */
export const account = (
  path: string,
  client: string,
  signal: AbortSignal,
  { token, post }: { token?: string; post?: true } = {},
): Promise<unknown> =>
  getJson(API + path, {
    signal,
    force: true,
    timeout: TIMEOUT_MS,
    preflight: true,
    headers: { ...identity(client), ...(token ? { 'X-Plex-Token': token } : {}) },
    ...(post ? { body: '{}' } : {}),
  });

export interface Server {
  id: string;
  name: string;
  /** The server's own token for this account. */
  token: string;
  /** Where it may answer, the best first: at home, over the internet, then through Plex's relay (slow). */
  bases: string[];
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Every server the account can open: its own first, then those shared with it. */
export async function servers(client: string, token: string, signal: AbortSignal): Promise<Server[]> {
  const list = await account('/resources?includeHttps=1&includeRelay=1', client, signal, { token });
  return (Array.isArray(list) ? list.map(obj) : [])
    .filter(
      (r) => text(r.provides).split(',').indexOf('server') >= 0 && text(r.accessToken) && text(r.clientIdentifier),
    )
    .sort((a, b) => Number(b.owned === true) - Number(a.owned === true))
    .map((r) => ({
      id: text(r.clientIdentifier),
      name: text(r.name) || 'Plex',
      token: text(r.accessToken),
      bases: basesOf(r),
    }));
}

function basesOf(server: J): string[] {
  const at: Array<{ base: string; rank: number }> = [];
  for (const c of (Array.isArray(server.connections) ? server.connections : []).map(obj)) {
    const uri = text(c.uri).replace(/\/+$/, '');
    const rank = c.relay === true ? 4 : c.local === true ? 0 : 2;
    if (/^https?:\/\//i.test(uri)) at.push({ base: uri, rank });
    // At home the plain address too: a router may refuse the secure name, which stands for a private address, and an old
    // TV its certificate. Never over the internet, where anyone on the way could read the token.
    if (c.local === true && server.httpsRequired !== true && text(c.address) && c.IPv6 !== true)
      at.push({ base: `http://${text(c.address)}:${Number(c.port) || 32400}`, rank: 1 });
  }
  at.sort((a, b) => a.rank - b.rank);
  return at.map((x) => x.base).filter((b, i, all) => all.indexOf(b) === i);
}
