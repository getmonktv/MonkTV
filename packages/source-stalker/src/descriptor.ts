// @tuo/source-stalker/descriptor: pure, ships in every build so web/TV can recognise a Stalker input and explain that it
// needs the Android/iOS app (DESIGN §1.1, §3 step 4). The root entry (portal client) is phase 2.
import { SOURCE_API_VERSION, parseQuery, prepareInput } from '@tuo/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@tuo/source-core';

/** `mac` is null when the claimed input carries an invalid MAC (form validation reports it). */
export interface StalkerCfg { portal: string; mac: string | null }

export const MAC_RE = /^[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/i;

/** Form validator for the MAC field: null when valid, else the message. */
export function validateMac(v: string): string | null {
  return MAC_RE.test(v.trim()) ? null : 'MAC address must look like 00:1A:79:12:34:56';
}

const blank = (v: string | undefined): boolean => !v || !v.trim();

export const stalkerDescriptor: SourceDescriptor<StalkerCfg> = {
  id: 'stalker',
  apiVersion: SOURCE_API_VERSION,
  label: 'Stalker / Ministra portal',
  priority: 40,
  capabilities: {
    kinds: ['live', 'movie', 'series'], detail: ['movie', 'series'], epg: ['short-epg'], catchup: true, account: true, ids: 'string',
    needs: { forbiddenHeaders: true },
  },
  form: [
    { key: 'portal', kind: 'url', label: 'Portal URL', required: true, nativeOnly: true },
    { key: 'mac', kind: 'mac', label: 'MAC address', required: true, nativeOnly: true, validate: validateMac },
  ],
  secrets: ['mac'],
  detect(input: SourceInput): Detection<StalkerCfg> | null {
    const p = prepareInput(input);
    const u = p.url;
    if (!u) return null;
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
    } else if (/\/c(\/|$)|stalker_portal/i.test(u.path)) {
      const f = input.fields && input.fields.mac;
      mac = !blank(f) ? f : mac;
      if (blank(mac)) return null;
      prefix = u.path.replace(/\/+$/, '');
      score = 90;
    } else {
      return null;
    }
    const m = (mac || '').trim();
    return { plugin: 'stalker', score, cfg: { portal: u.origin + prefix, mac: MAC_RE.test(m) ? m.toUpperCase() : null } };
  },
};
