// @tuo/source-stalker/descriptor: pure, ships in every build so web/TV can recognise a Stalker input and explain that it
// needs the Android/iOS app (DESIGN §1.1, §3 step 4). The root entry (portal client) is phase 2. Skeleton (w0-scaffold).
import { SOURCE_API_VERSION } from '@tuo/source-core';
import type { Detection, SourceDescriptor, SourceInput } from '@tuo/source-core';

/** `mac` is null when the claimed input carries an invalid MAC (form validation reports it). */
export interface StalkerCfg { portal: string; mac: string | null }

export const stalkerDescriptor: SourceDescriptor<StalkerCfg> = {
  id: 'stalker',
  apiVersion: SOURCE_API_VERSION,
  label: 'Stalker / Ministra portal',
  priority: 40,
  capabilities: { kinds: ['live', 'movie', 'series'], detail: ['movie', 'series'], epg: ['short-epg'], catchup: true, account: true, ids: 'string', needs: { forbiddenHeaders: true } },
  form: [
    { key: 'portal', kind: 'url', label: 'Portal URL', required: true, nativeOnly: true },
    { key: 'mac', kind: 'mac', label: 'MAC address', required: true, nativeOnly: true },
  ],
  secrets: ['mac'],
  detect(input: SourceInput): Detection<StalkerCfg> | null {
    void input;
    throw new Error('not implemented: stalkerDescriptor.detect');
  },
};
