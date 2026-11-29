import { evaluateFormat } from '@tuo/player-core';
import type { EngineAdapter, EngineContext, EngineInstance, EngineLoadOptions, PlaybackStats, Tracks } from '@tuo/player-core';
import { isCrossOrigin, VideoInstanceBase, importPeer } from './common';
import { mapMpegtsError } from './map-mpegts';
import { abortingFetchLoader, canUseAbortingLoader, type MpegtsLoaderNs } from './mpegts-loader';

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
interface MpegtsNs extends Partial<MpegtsLoaderNs> {
  createPlayer(src: object, cfg?: object): MpegtsPlayer;
  isSupported(): boolean;
  Events: { ERROR: string; LOADING_COMPLETE: string; MEDIA_INFO: string };
}

let loader: ReturnType<typeof abortingFetchLoader> | undefined;
/** The loader class, built once on the mpegts.js namespace (http(s) URLs only: ws:// keeps the library's WebSocket loader). */
function loaderFor(lib: MpegtsNs, url: string): ReturnType<typeof abortingFetchLoader> | undefined {
  if (!/^https?:/i.test(url) || !canUseAbortingLoader(lib)) return undefined;
  return loader ?? (loader = abortingFetchLoader(lib));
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
      if (this.destroyed) return; // destroyed while the filter ran: nothing could close a stream opened now
    }
    const lib = this.lib;
    const customLoader = loaderFor(lib, finalUrl);
    const player = lib.createPlayer(
      { type: opts.container === 'flv' ? 'flv' : 'mpegts', isLive: live, url: finalUrl, ...(this.ctx.source.hints?.sizeBytes ? { filesize: this.ctx.source.hints.sizeBytes } : {}) },
      // Close-before-open (IPTV providers often allow a single connection): unload()/destroy() must cancel the
      // previous fetch before the next load opens one. enableWorker stays at the mpegts.js default (false), so the
      // abort is not posted to a worker, and `customLoader` (mpegts-loader.ts) always calls AbortController.abort():
      // the library's own FetchStreamLoader skips it on Chrome while buffering and closes only on the next chunk.
      { headers, reuseRedirectedURL: true, liveSync: live, enableStashBuffer: !live, ...(customLoader ? { customLoader } : {}), ...(this.ctx.options.engineConfig?.mpegts ?? {}) },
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
    p.unload();      // aborts the loader's fetch (customLoader: synchronously)
    p.detachMediaElement();
    p.destroy();
    // Unload the media element too (no MSE object URL or buffered data left behind), as the other engines do.
    this.video.removeAttribute('src');
    this.video.load();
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
