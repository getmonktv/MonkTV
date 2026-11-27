import { evaluateFormat } from '@tuo/player-core';
import type { EngineAdapter, EngineContext, EngineInstance, EngineLoadOptions, PlaybackStats, Tracks } from '@tuo/player-core';
import { isCrossOrigin, VideoInstanceBase, importPeer } from './common';
import { mapMpegtsError } from './map-mpegts';

interface MpegtsPlayer {
  pause?(): void;
  attachMediaElement(el: HTMLMediaElement): void;
  detachMediaElement(): void;
  load(): void;
  unload(): void;
  destroy(): void;
  on(ev: string, cb: (...args: unknown[]) => void): void;
  statisticsInfo?: { speed?: number; droppedFrames?: number; decodedFrames?: number };
}
interface MpegtsNs {
  createPlayer(src: object, cfg?: object): MpegtsPlayer;
  isSupported(): boolean;
  Events: { ERROR: string; LOADING_COMPLETE: string; MEDIA_INFO: string };
}

class MpegtsInstance extends VideoInstanceBase {
  private player: MpegtsPlayer | null = null;
  constructor(ctx: EngineContext, private lib: MpegtsNs) { super(ctx, 'mpegts.js'); }

  async load(url: string, opts: EngineLoadOptions): Promise<void> {
    const live = !!opts.live;
    let finalUrl = url;
    let headers = { ...(opts.headers ?? {}) };
    // mpegts.js takes static headers only: requestFilter runs once for the initial media request.
    if (this.ctx.requestFilter) {
      const patch = await this.ctx.requestFilter({ url, headers: { ...headers }, type: 'media' });
      if (patch) { finalUrl = patch.url ?? url; headers = { ...headers, ...(patch.headers ?? {}) }; }
    }
    const lib = this.lib;
    const player = lib.createPlayer(
      { type: opts.container === 'flv' ? 'flv' : 'mpegts', isLive: live, url: finalUrl, ...(this.ctx.source.hints?.sizeBytes ? { filesize: this.ctx.source.hints.sizeBytes } : {}) },
      // enableWorker stays at the mpegts.js default (false): unload()/destroy() then abort the loader's fetch
      // synchronously, so the previous connection is cancelled before the next load opens one (IPTV
      // providers often allow a single connection). With the worker, the abort is posted and lands later.
      { headers, reuseRedirectedURL: true, liveSync: live, enableStashBuffer: !live, ...(this.ctx.options.engineConfig?.mpegts ?? {}) },
    );
    this.player = player;
    player.attachMediaElement(this.video);
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const onMeta = () => {
        if (settled) return;
        settled = true;
        this.video.removeEventListener('loadedmetadata', onMeta);
        this.events.emit('state', { live });
        this.emitTracks();
        resolve();
      };
      this.video.addEventListener('loadedmetadata', onMeta);
      player.on(lib.Events.ERROR, (type, detail, info) => {
        const m = mapMpegtsError(String(type), String(detail), info as { code?: number; msg?: string }, finalUrl, isCrossOrigin);
        const partial = {
          message: m.message, confidence: m.confidence, scope: m.scope, engine: 'mpegts' as const,
          native: { code: String(detail), message: String(type) },
          ...(m.httpStatus !== undefined ? { params: { httpStatus: m.httpStatus } } : {}),
        };
        if (!settled) { settled = true; reject(this.ctx.makeError(m.code, { fatal: true, evidence: 'engine', ...partial })); return; }
        this.fail(m.code, partial);
      });
      if (live) {
        // A live HTTP stream that completes has dropped: report it so the player reconnects.
        player.on(lib.Events.LOADING_COMPLETE, () => {
          this.fail('NETWORK_UNREACHABLE', { message: 'mpegts.js: the live stream connection closed (LOADING_COMPLETE on a live source)', scope: 'network', engine: 'mpegts', confidence: 'likely' });
        });
      }
      player.load();
    });
  }

  protected engineTracks(): Tracks { return { video: [], audio: [], text: [] }; }
  selectAudio(): void { /* single program */ }
  selectQuality(): void { /* single rendition */ }
  protected selectEngineText(): void { /* no in-band text */ }

  getStats(): Partial<PlaybackStats> {
    const base = super.getStats();
    const s = this.player?.statisticsInfo;
    return s?.speed ? { ...base, bandwidthEstimate: Math.round(s.speed * 8 * 1024) } : base;
  }

  protected async teardown(): Promise<void> {
    const p = this.player;
    this.player = null;
    if (!p) return;
    try { p.pause?.(); } catch { /* ignore */ }
    p.unload();
    p.detachMediaElement();
    p.destroy();
  }
}

export const mpegtsEngine: EngineAdapter = {
  id: 'mpegts',
  kinds: ['mpegts-live', 'flv-live', 'progressive'],
  isAvailable: () => typeof window !== 'undefined' && ('MediaSource' in window || 'ManagedMediaSource' in window),
  evaluate: (source, kind, caps, container) => evaluateFormat('mpegts', source, kind, caps, { container }),
  // Static headers only (config.headers): no async per-request patches.
  supportsRequestFilter: false,
  async create(ctx: EngineContext): Promise<EngineInstance> {
    const mod = (await importPeer(ctx, 'mpegts.js', () => import('mpegts.js'))) as unknown as { default?: MpegtsNs } & Partial<MpegtsNs>;
    return new MpegtsInstance(ctx, (mod.default ?? mod) as MpegtsNs);
  },
};
export default mpegtsEngine;
