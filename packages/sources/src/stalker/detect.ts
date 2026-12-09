// Recognizes a Stalker/Ministra portal without any request: a portal path, a portal stream link (play/live.php?mac=),
// or any address typed together with a MAC. The identity is only what the user entered: nothing is made up.
import { platform } from '@monktv/platform';
import type { Claim } from '../core/registry';
import type { SourceInput } from '../types';
import { parseQuery, parseUrl, queryValue } from '../core/url';

/** Portals need request headers that the browser-based builds cannot send: elsewhere this build has them. */
export const portalsHere = (): boolean => !platform.webSecurity;

const PORTAL_RE = /\/c(\/(index\.html?)?)?$|\/stalker_portal(\/|$)|\/(portal|load)\.php$/i;

/** 00:1A:79:12:34:56, also typed without separators or with dashes; '' when it is not a MAC. */
function normalizeMac(v: string | undefined): string {
  const hex = (v || '').replace(/[\s:-]/g, '').toUpperCase();
  return /^[0-9A-F]{12}$/.test(hex) ? (hex.match(/../g) as string[]).join(':') : '';
}

export function detectStalker(input: SourceInput, url: string): Claim[] {
  const u = parseUrl(url);
  if (!u || (u.scheme !== 'http' && u.scheme !== 'https')) return [];
  const q = parseQuery(u.query);
  const play = /^(.*)\/play\/live\.php$/i.exec(u.path);
  if (!play && !PORTAL_RE.test(u.path) && !(input.mac || '').trim()) return [];
  const data: Record<string, string> = {
    portal: u.origin + (play ? play[1]! : u.path).replace(/\/+$/, ''),
    mac: normalizeMac(input.mac || queryValue(q, ['mac'])),
  };
  // A typed login is for do_auth; serial and device ids only come from the address the user pasted.
  if (input.user) data.login = input.user.trim();
  if (input.pass) data.password = input.pass;
  const extra: Array<[string, string]> = [
    ['sn', 'sn'],
    ['deviceId', 'device_id'],
    ['deviceId2', 'device_id2'],
    ['signature', 'signature'],
  ];
  for (const [k, name] of extra) {
    const v = queryValue(q, [name]);
    if (v) data[k] = v;
  }
  const c: Claim = { kind: 'stalker', score: 95, data };
  // Web builds refuse portals in the probe, before asking for anything.
  if (!data.mac && portalsHere()) c.needs = ['mac'];
  return [c];
}
