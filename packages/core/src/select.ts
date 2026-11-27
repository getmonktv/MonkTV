import type { Capabilities, ContainerId, EngineAdapter, EngineId, PlayerSource, SourceKind } from './types';

export interface SelectContext {
  hasRequestFilter?: boolean;
  engineOrder?: Partial<Record<SourceKind, EngineId[]>>;
}

const TS_LIKE: ContainerId[] = ['mpegts', 'm2ts', 'flv'];

/** Web default engine order (spec 2.3). */
export function defaultEngineOrder(
  kind: SourceKind,
  container: ContainerId | undefined,
  source: PlayerSource,
  caps: Capabilities,
  ctx: SelectContext = {},
): EngineId[] {
  if (source.drm) return ['shaka'];
  switch (kind) {
    case 'hls': {
      const native = caps.runtime.web.nativeHls !== '';
      if ((source.headers && Object.keys(source.headers).length) || ctx.hasRequestFilter) return ['hlsjs'];
      if (native && caps.runtime.web.managedMediaSource) return ['html-video', 'hlsjs'];
      return native ? ['hlsjs', 'html-video'] : ['hlsjs'];
    }
    case 'dash':
      return ['shaka'];
    case 'mpegts-live':
    case 'flv-live':
      return ['mpegts'];
    case 'progressive':
      return container && TS_LIKE.indexOf(container) >= 0 ? ['mpegts'] : ['html-video'];
    default:
      return [];
  }
}

export interface RankedEngine {
  engine: EngineId;
  adapter?: EngineAdapter;
  installed: boolean;
}

/** Ranked candidates. Only registered engines can be chosen; unregistered ones are reported so evaluate() can say ENGINE_NOT_INSTALLED. */
export function selectEngine(
  kind: SourceKind,
  container: ContainerId | undefined,
  registered: EngineAdapter[],
  caps: Capabilities,
  source: PlayerSource,
  ctx: SelectContext = {},
): RankedEngine[] {
  const override = ctx.engineOrder?.[kind] ?? caps.engineOrder?.[kind];
  const order = source.drm ? ['shaka' as const] : override ?? defaultEngineOrder(kind, container, source, caps, ctx);
  const out: RankedEngine[] = [];
  for (const id of order) {
    const adapter = registered.find((a) => a.id === id && a.kinds.indexOf(kind) >= 0) ?? registered.find((a) => a.id === id);
    out.push(adapter ? { engine: id, adapter, installed: true } : { engine: id, installed: false });
  }
  return out;
}
