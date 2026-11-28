// @tuo/source-m3u/resolver: UI-thread PlayResolver, pure (no network per zap) (DESIGN §2.3, §2.6). Skeleton (w0-scaffold).
import type { PlayerSource } from '@tuo/player-core';
import type { PlayRequest, PlayResolver, ResolveContext } from '@tuo/source-core';
import type { M3uCfg } from './descriptor';

export const m3uResolver: PlayResolver<M3uCfg> = {
  plugin: 'm3u',
  resolve(req: PlayRequest, ctx: ResolveContext<M3uCfg>): Promise<PlayerSource> {
    void req; void ctx;
    throw new Error('not implemented: m3uResolver.resolve');
  },
};
