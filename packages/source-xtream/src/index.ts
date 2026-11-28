// @tuo/source-xtream root entry: worker side (DESIGN §2.3, §2.8, §3). Skeleton (w0-scaffold).
import type { ProbeResult, SourceContext, SourcePlugin, SyncSession } from '@tuo/source-core';
import { xtreamDescriptor, type XtreamCfg } from './descriptor';

export { xtreamDescriptor, type XtreamCfg } from './descriptor';

export const xtreamSource: SourcePlugin<XtreamCfg> = {
  ...xtreamDescriptor,
  probe(cfg: XtreamCfg, ctx: SourceContext): Promise<ProbeResult<XtreamCfg>> {
    void cfg; void ctx;
    throw new Error('not implemented: xtreamSource.probe');
  },
  open(cfg: XtreamCfg, ctx: SourceContext): SyncSession {
    void cfg; void ctx;
    throw new Error('not implemented: xtreamSource.open');
  },
};
