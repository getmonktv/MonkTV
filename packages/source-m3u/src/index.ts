// @tuo/source-m3u root entry: worker side (DESIGN §2.3, §2.7, §2.8). Skeleton (w0-scaffold).
import type { ProbeResult, SourceContext, SourcePlugin, SyncSession } from '@tuo/source-core';
import { m3uDescriptor, type M3uCfg } from './descriptor';

export { m3uDescriptor, type M3uCfg } from './descriptor';

export const m3uSource: SourcePlugin<M3uCfg> = {
  ...m3uDescriptor,
  probe(cfg: M3uCfg, ctx: SourceContext): Promise<ProbeResult<M3uCfg>> {
    void cfg; void ctx;
    throw new Error('not implemented: m3uSource.probe');
  },
  open(cfg: M3uCfg, ctx: SourceContext): SyncSession {
    void cfg; void ctx;
    throw new Error('not implemented: m3uSource.open');
  },
};
