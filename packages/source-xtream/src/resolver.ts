// @tuo/source-xtream/resolver: UI-thread PlayResolver, pure (no network per zap) (DESIGN §2.3, §2.6). Skeleton (w0-scaffold).
import type { PlayerSource } from '@tuo/player-core';
import type { PlayRequest, PlayResolver, ResolveContext } from '@tuo/source-core';
import type { XtreamCfg } from './descriptor';

export const xtreamResolver: PlayResolver<XtreamCfg> = {
  plugin: 'xtream',
  resolve(req: PlayRequest, ctx: ResolveContext<XtreamCfg>): Promise<PlayerSource> {
    void req; void ctx;
    throw new Error('not implemented: xtreamResolver.resolve');
  },
};
