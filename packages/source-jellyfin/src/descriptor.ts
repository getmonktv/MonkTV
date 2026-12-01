// @monktv/source-jellyfin/descriptor: pure, ≤ 1 kB gz, importable by every build.
import { SOURCE_API_VERSION, parseUrl, parseXtreamStreamPath, prepareInput, withDefaultScheme } from '@monktv/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@monktv/source-core';

/**
 * `detect()` fills `base`, `user` and `pass`. A successful `probe()` replaces `user` and `pass` with `token` and `userId`
 * (the password is never stored) and adds `deviceId`, which is random, made at the first sign-in and kept with the source.
 */
export interface JellyfinCfg {
  /** Server address with its sub-path, without a trailing '/'. */
  base: string;
  user?: string;
  pass?: string;
  token?: string;
  userId?: string;
  /** Public, names no person: one per source, because Jellyfin revokes a user's older tokens of the same DeviceId. */
  deviceId?: string;
}

// The form keys are not the shared url/user/pass names: source-core reads those as an Xtream triplet (score 85).
const OTHER_PATH = /\.(php|m3u8?)$|\/c\/?$|stalker_portal/i;
const WEB = /\/web(\/(index\.html)?)?$/i;

export const jellyfinDescriptor: SourceDescriptor<JellyfinCfg> = {
  id: 'jellyfin',
  apiVersion: SOURCE_API_VERSION,
  label: 'Jellyfin',
  priority: 35,
  capabilities: {
    kinds: ['movie', 'series'], detail: ['movie', 'series'], epg: [], catchup: false, account: false, ids: 'string',
    needs: { cors: true }, streamLimit: 'none',
  },
  form: [
    { key: 'jellyfinUrl', kind: 'url', label: 'Server URL', required: true },
    { key: 'jellyfinUser', kind: 'text', label: 'Username', required: true },
    { key: 'jellyfinPassword', kind: 'secret', label: 'Password' },
  ],
  secrets: ['user', 'pass', 'token', 'userId'],
  detect(input: SourceInput): Detection<JellyfinCfg> | null {
    const f = input.fields || {};
    const typed = (f.jellyfinUrl || '').trim();
    const user = (f.jellyfinUser || '').trim();
    const form = !!typed && !!user;
    const p = prepareInput(form ? { text: withDefaultScheme(typed) } : input);
    const u = p.xtreamPrefix ? null : parseUrl(p.text);
    if (!u || /\s/.test(p.text) || !/^https?$/.test(u.scheme) || OTHER_PATH.test(u.path) || parseXtreamStreamPath(p.text)) return null;
    // A web link: jellyfin-web under /web with its hash route. Plex Web has the same path (port 32400, #!/server, #!/media).
    if (!form && (u.port === '32400' || !WEB.test(u.path) || !/^!?\//.test(u.hash) || /^!\/(server|media|settings)\b/.test(u.hash))) return null;
    const cfg: JellyfinCfg = { base: u.origin + u.path.replace(WEB, '').replace(/\/+$/, '') };
    // The password is sent exactly as typed (it can be empty).
    if (form) { cfg.user = user; cfg.pass = f.jellyfinPassword || ''; }
    return { plugin: 'jellyfin', cfg, score: form ? 90 : 80 };
  },
};
