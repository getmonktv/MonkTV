import type { Capabilities, ContainerId, EngineAdapter, EngineId, PlayerSource, SourceKind } from './types';

export interface SelectContext {
  hasRequestFilter?: boolean;
  engineOrder?: Partial<Record<SourceKind, readonly EngineId[]>>;
}

/**
 * Q8: native HLS goes first only where Apple's pipeline is the better choice and hls.js would run on
 * ManagedMediaSource anyway (Safari 17.1+), or where no MSE exists at all (iOS 15-17.0, best effort).
 */
export function nativeHlsFirst(caps: Capabilities): boolean {
  const w = caps.runtime.web;
  if (w.nativeHls === '') return false;
  return w.managedMediaSource || (!w.mse && !w.managedMediaSource);
}

/** Drops native HLS when the app needs audio switching and the element exposes no audioTracks. */
function audioOk(order: readonly EngineId[], kind: SourceKind, source: PlayerSource, caps: Capabilities): EngineId[] {
  if (kind !== 'hls' || !source.needsAudioTracks || caps.runtime.web.audioTracks !== false) return order.slice();
  const rest: EngineId[] = order.filter((e) => e !== 'html-video');
  return rest.length ? rest.concat(order.indexOf('html-video') >= 0 ? ['html-video'] : []) : order.slice();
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
      if (nativeHlsFirst(caps)) return ['html-video', 'hlsjs'];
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
  const headers = (source.headers && Object.keys(source.headers).length) || ctx.hasRequestFilter;
  // Native <video> cannot send headers: a table order that starts with html-video still yields to hls.js then.
  const base: readonly EngineId[] = source.drm ? ['shaka'] : kind === 'hls' && headers ? ['hlsjs'] : override ?? defaultEngineOrder(kind, container, source, caps, ctx);
  const order = audioOk(base, kind, source, caps);
  const out: RankedEngine[] = [];
  for (const id of order) {
    const adapter = registered.find((a) => a.id === id && a.kinds.indexOf(kind) >= 0) ?? registered.find((a) => a.id === id);
    out.push(adapter ? { engine: id, adapter, installed: true } : { engine: id, installed: false });
  }
  return out;
}
