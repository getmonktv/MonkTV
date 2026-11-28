// @tuo/source-xtream/descriptor: pure, ≤ 1 kB gz, importable by every build (DESIGN §1.2, §2.3, §3). Skeleton (w0-scaffold).
import { SOURCE_API_VERSION } from '@tuo/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@tuo/source-core';

/** Xtream config. `user` and `pass` live in the credential record only. Scheme and port of `base` are kept as typed. */
export interface XtreamCfg { base: string; user: string; pass: string; formatHint?: 'm3u8' | 'ts'; epgUrl?: string; userAgent?: string }

export const xtreamDescriptor: SourceDescriptor<XtreamCfg> = {
  id: 'xtream',
  apiVersion: SOURCE_API_VERSION,
  label: 'Xtream Codes',
  priority: 30,
  capabilities: { kinds: ['live', 'movie', 'series'], detail: ['movie', 'series'], epg: ['xmltv-url', 'short-epg', 'archive-table'], catchup: true, account: true, ids: 'numeric', needs: {} },
  form: [
    { key: 'base', kind: 'url', label: 'Server', required: true },
    { key: 'user', kind: 'text', label: 'Username', required: true },
    { key: 'pass', kind: 'secret', label: 'Password', required: true },
  ],
  secrets: ['user', 'pass'],
  detect(input: SourceInput): Detection<XtreamCfg> | null {
    void input;
    throw new Error('not implemented: xtreamDescriptor.detect');
  },
};
