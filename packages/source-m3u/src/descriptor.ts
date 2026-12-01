// @monktv/source-m3u/descriptor: pure, ≤ 1 kB gz, importable by every build (DESIGN §1.2, §2.3).
import { SOURCE_API_VERSION, prepareInput } from '@monktv/source-core';
import type { Detection, SourceDescriptor, SourceInput, UrlTemplate } from '@monktv/source-core';

/** Config of an M3U source. `url` and `text` are secrets: get.php URLs and exported files embed credentials. */
export interface M3uCfg {
  /** Playlist URL (http/https). */
  url?: string;
  /** Playlist content of a picked file (form kind 'file'). */
  text?: string;
  fileName?: string;
  /** Overrides the header's url-tvg / x-tvg-url. */
  epgUrl?: string;
  /** Native builds only (forbidden header on web/TV). */
  userAgent?: string;
  formatHint?: 'm3u8' | 'ts';
  /** UI side only (resolver): the templates of the last SyncReport with their pair merged back from the credential record. */
  templates?: readonly UrlTemplate[];
}

const M3U_HEAD = /^\uFEFF?\s*#EXTM3U/;

export const m3uDescriptor: SourceDescriptor<M3uCfg> = {
  id: 'm3u',
  apiVersion: SOURCE_API_VERSION,
  label: 'M3U playlist',
  priority: 10,
  capabilities: { kinds: ['live', 'movie', 'series'], detail: [], epg: ['xmltv-url'], catchup: true, account: false, ids: 'derived', needs: {} },
  form: [
    { key: 'url', kind: 'url', label: 'Playlist URL' },
    { key: 'text', kind: 'file', label: 'Playlist file' },
  ],
  secrets: ['url', 'text'],
  detect(input: SourceInput): Detection<M3uCfg> | null {
    const raw = input.text ?? '';
    if (M3U_HEAD.test(raw.slice(0, 64))) {
      const cfg: M3uCfg = { text: raw };
      if (input.fileName) cfg.fileName = input.fileName;
      return { plugin: 'm3u', cfg, score: 60 };
    }
    const f = input.fields;
    const p = prepareInput(f && f.url && !raw ? { text: f.url } : input);
    const u = p.url;
    if (!u || p.xtreamPrefix || (u.scheme !== 'http' && u.scheme !== 'https')) return null;
    return { plugin: 'm3u', cfg: { url: p.text }, score: /\.m3u8?$/i.test(u.path) ? 50 : 10 };
  },
};
