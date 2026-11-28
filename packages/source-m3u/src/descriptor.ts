// @tuo/source-m3u/descriptor: pure, ≤ 1 kB gz, importable by every build (DESIGN §1.2, §2.3). Skeleton (w0-scaffold).
import { SOURCE_API_VERSION } from '@tuo/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@tuo/source-core';

/** Config of an M3U source. The whole URL is a secret: get.php URLs embed credentials. */
export interface M3uCfg { url?: string; fileName?: string; epgUrl?: string; userAgent?: string; formatHint?: 'm3u8' | 'ts' }

export const m3uDescriptor: SourceDescriptor<M3uCfg> = {
  id: 'm3u',
  apiVersion: SOURCE_API_VERSION,
  label: 'M3U playlist',
  priority: 10,
  capabilities: { kinds: ['live', 'movie', 'series'], detail: [], epg: ['xmltv-url'], catchup: true, account: false, ids: 'derived', needs: {} },
  form: [{ key: 'url', kind: 'url', label: 'Playlist URL', required: true }],
  secrets: ['url'],
  detect(input: SourceInput): Detection<M3uCfg> | null {
    void input;
    throw new Error('not implemented: m3uDescriptor.detect');
  },
};
