// @monktv/source-stalker/descriptor: pure, ships in every build so web/TV can recognise a Stalker input and explain that it
// needs the Android/iOS app (DESIGN §1.1, §3 step 4).
import { SOURCE_API_VERSION, parseQuery, prepareInput, withDefaultScheme } from '@monktv/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@monktv/source-core';

/** Identity is only what the user enters. Nothing here is ever generated, derived or changed. */
export interface StalkerCfg {
  portal: string;
  /** Null when the claimed input carries an invalid MAC (form validation reports it). */
  mac: string | null;
  login?: string; password?: string;
  sn?: string; deviceId?: string; deviceId2?: string; signature?: string;
  /** Replace the documented headers for this source. */
  userAgent?: string; xUserAgent?: string;
  /** Set by the probe: the API address (always on the portal's origin), and whether it wants `mac=` in the query. */
  endpoint?: string; macInQuery?: boolean;
}

export const MAC_RE = /^[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/i;

/** Form validator for the MAC field: null when valid, else the message. */
export function validateMac(v: string): string | null {
  return MAC_RE.test(v.trim()) ? null : 'MAC address must look like 00:1A:79:12:34:56';
}

const IDS = ['login', 'password', 'sn', 'deviceId', 'deviceId2', 'signature'] as const;
const OPTIONAL = [...IDS, 'userAgent', 'xUserAgent'] as const;
const LABELS = ['Login', 'Password', 'Serial number', 'Device ID', 'Device ID 2', 'Signature', 'User-Agent', 'X-User-Agent'];
const blank = (v: string | undefined): boolean => !v || !v.trim();

export const stalkerDescriptor: SourceDescriptor<StalkerCfg> = {
  id: 'stalker',
  apiVersion: SOURCE_API_VERSION,
  label: 'Stalker / Ministra portal',
  priority: 40,
  capabilities: {
    kinds: ['live', 'movie', 'series'], detail: ['series'], epg: ['short-epg'], catchup: true, account: true, ids: 'string',
    needs: { forbiddenHeaders: true }, probeRequests: 9,
  },
  form: [
    { key: 'portal', kind: 'url', label: 'Portal URL', required: true, nativeOnly: true },
    { key: 'mac', kind: 'mac', label: 'MAC address', required: true, nativeOnly: true, validate: validateMac },
    ...OPTIONAL.map((key, i) => ({ key, kind: key === 'password' ? 'secret' as const : 'text' as const, label: LABELS[i]!, nativeOnly: true })),
  ],
  secrets: ['mac', ...IDS],
  detect(input: SourceInput): Detection<StalkerCfg> | null {
    const f = input.fields || {};
    const form = !blank(f.portal) && !blank(f.mac);
    const p = prepareInput(form ? { text: withDefaultScheme(f.portal!) } : input);
    const u = p.url;
    if (!u || !/^https?$/.test(u.scheme)) return null;
    const q = parseQuery(u.query);
    const pw = q.password || '';
    // StreamVault ValidateAndAddProvider.kt:555-570: the route may sit nested in the password's own query.
    const n = /^live\.php\?/i.test(pw) ? parseQuery(pw.slice(pw.indexOf('?') + 1)) : {};
    const has = (k: string): boolean => !blank(q[k]) || !blank(n[k]);
    const route = has('stream') && has('extension');
    const get = /^(.*)\/get\.php$/i.exec(u.path);
    const play = /^(.*)\/play\/live\.php$/i.exec(u.path);
    let prefix: string | undefined, score = 95;
    let mac = q.mac || n.mac;
    if (get && route && !blank(q.username) && /^m3u(_plus)?$/i.test(q.type || '') && /^live\.php\?/i.test(pw)) {
      prefix = get[1];
      if (blank(mac)) mac = q.username;
    } else if (play && route) {
      prefix = play[1];
    } else if (form || /\/c(\/|$)|stalker_portal/i.test(u.path)) {
      mac = !blank(f.mac) ? f.mac : mac;
      if (blank(mac)) return null;
      prefix = u.path.replace(/\/+$/, '');
      score = 90;
    } else {
      return null;
    }
    const m = (mac || '').trim();
    const cfg: StalkerCfg = { portal: u.origin + prefix, mac: MAC_RE.test(m) ? m.toUpperCase() : null };
    // The password is kept exactly as typed.
    for (const k of OPTIONAL) {
      const v = k === 'password' ? f[k] : (f[k] || '').trim();
      if (v) cfg[k] = v;
    }
    return { plugin: 'stalker', score, cfg };
  },
};
