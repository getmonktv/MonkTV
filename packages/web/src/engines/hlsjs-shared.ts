import { evaluateFormat } from '@tuo/player-core';
import type {
  EngineAdapter, EngineContext, EngineInspectOptions, EngineInspectResult, EngineInstance, EngineLoadOptions,
  PlaybackStats, RequestFilter, RequestType, Tracks,
} from '@tuo/player-core';
import type HlsType from 'hls.js';
import { importPeer, isCrossOrigin, VideoInstanceBase } from './common';
import { mapHlsError, type HlsErrorLike } from './map-hlsjs';

type HlsCtor = typeof HlsType;

/** hls.js documents xhrSetup(xhr, url): the request type is inferred from the URL (manifest = the loaded URL). */
function makeXhrSetup(manifestUrl: () => string, headers: Record<string, string> | undefined, filter: RequestFilter | undefined) {
  const baseHeaders = { ...(headers ?? {}) };
  return (xhr: XMLHttpRequest, reqUrl: string): Promise<void> => {
    const type: RequestType = reqUrl === manifestUrl() || /\.m3u8?(\?|#|$)/i.test(reqUrl) ? 'manifest' : /\.key(\?|#|$)/i.test(reqUrl) ? 'key' : /\.vtt(\?|#|$)/i.test(reqUrl) ? 'subtitle' : 'segment';
    return (async () => {
      let finalUrl = reqUrl;
      let h = baseHeaders;
      if (filter) {
        const patch = await filter({ url: reqUrl, headers: { ...baseHeaders }, type });
        if (patch) { finalUrl = patch.url ?? reqUrl; h = { ...baseHeaders, ...(patch.headers ?? {}) }; }
      }
      if (finalUrl !== reqUrl || Object.keys(h).length > 0) {
        xhr.open('GET', finalUrl, true);
        for (const k of Object.keys(h)) xhr.setRequestHeader(k, h[k]!);
      }
    })();
  };
}

/**
 * inspect: 'manifest' with the same hls.js build the adapter loads (full or light):
 * loadSource() without attachMedia, read levels/audio codecs at MANIFEST_PARSED, then destroy().
 */
async function inspectWith(Hls: HlsCtor, url: string, opts: EngineInspectOptions): Promise<EngineInspectResult | null> {
  const needsSetup = !!opts.requestFilter || Object.keys(opts.headers ?? {}).length > 0;
  const hls = new Hls({ autoStartLoad: false, ...(needsSetup ? { xhrSetup: makeXhrSetup(() => url, opts.headers, opts.requestFilter) } : {}) });
  try {
    return await new Promise<EngineInspectResult | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), opts.timeoutMs ?? 8000);
      if (opts.signal?.aborted) { clearTimeout(timer); resolve(null); return; }
      opts.signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(null); }, { once: true });
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        clearTimeout(timer);
        const set = new Set<string>();
        for (const l of data.levels) {
          if (l.videoCodec) set.add(l.videoCodec);
          if (l.audioCodec) set.add(l.audioCodec);
        }
        for (const t of hls.audioTracks) if (t.audioCodec) set.add(t.audioCodec);
        resolve(set.size ? { codecs: Array.from(set).join(',') } : {});
      });
      hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) { clearTimeout(timer); resolve(null); } });
      hls.loadSource(url);
    });
  } finally {
    hls.destroy();
  }
}

class HlsInstance extends VideoInstanceBase {
  private hls: HlsType | null = null;
  private manifestUrl = '';

  constructor(ctx: EngineContext, private Hls: HlsCtor) { super(ctx, 'hls.js'); }

  load(url: string, opts: EngineLoadOptions): Promise<void> {
    const Hls = this.Hls;
    this.manifestUrl = url;
    const filter = this.ctx.requestFilter;
    const needsSetup = !!filter || Object.keys(opts.headers ?? {}).length > 0;
    // Q8: on Safari 17.1+ hls.js runs on ManagedMediaSource (needed for AirPlay). Feature-detected, no UA sniffing.
    const webkitMms = typeof window !== 'undefined' && 'ManagedMediaSource' in window;
    const xhrSetup = makeXhrSetup(() => this.manifestUrl, opts.headers, filter);
    const licenseXhrSetup = (xhr: XMLHttpRequest, licUrl: string, _k: unknown, challenge: Uint8Array) =>
      (async () => {
        const patch = filter ? await filter({ url: licUrl, headers: {}, type: 'license' }) : undefined;
        xhr.open('POST', patch?.url ?? licUrl, true);
        const h = patch?.headers ?? {};
        for (const k of Object.keys(h)) xhr.setRequestHeader(k, h[k]!);
        return challenge;
      })();
    const hls = new Hls({
      enableWorker: true,
      ...(webkitMms ? { preferManagedMediaSource: true } : {}),
      ...(opts.startPosition !== undefined ? { startPosition: opts.startPosition } : {}),
      ...(needsSetup ? { xhrSetup } : {}),
      ...(filter ? { licenseXhrSetup } : {}),
      ...(this.ctx.options.engineConfig?.hlsjs ?? {}),
    });
    this.hls = hls;
    const E = Hls.Events;
    let settled = false;
    return new Promise<void>((resolve, reject) => {
      hls.on(E.ERROR, (_e, data) => {
        const m = mapHlsError(data as unknown as HlsErrorLike, isCrossOrigin);
        const partial = {
          message: m.message, confidence: m.confidence, scope: m.scope, engine: 'hlsjs' as const,
          native: { code: (data as { details: string }).details, message: (data as { type?: string }).type },
          ...(m.httpStatus !== undefined ? { params: { httpStatus: m.httpStatus } } : {}),
          ...(m.retryAfterMs !== undefined ? { retryAfterMs: m.retryAfterMs } : {}),
        };
        if (!data.fatal) { this.warn(m.code, partial); return; }
        if (!settled) { settled = true; reject(this.ctx.makeError(m.code, { fatal: true, evidence: 'engine', ...partial })); return; }
        this.fail(m.code, partial);
      });
      hls.on(E.MANIFEST_PARSED, () => {
        this.emitTracks();
        if (!settled) { settled = true; resolve(); }
      });
      hls.on(E.LEVEL_LOADED, (_e, data) => {
        if (!this.destroyed) this.events.emit('state', { live: !!data.details.live });
      });
      for (const ev of [E.AUDIO_TRACKS_UPDATED, E.SUBTITLE_TRACKS_UPDATED, E.LEVEL_SWITCHED, E.AUDIO_TRACK_SWITCHED, E.SUBTITLE_TRACK_SWITCH]) {
        hls.on(ev, () => { this.emitTracks(); if (!this.destroyed) this.events.emit('state', { selection: this.selection() }); });
      }
      this.offSetup = this.ctx.options.engineConfig?.hlsjsSetup?.(hls, this.video, url);
      hls.loadSource(url);
      hls.attachMedia(this.video);
    });
  }

  private offSetup?: (() => void) | void;

  protected currentSelection() { return this.hls ? this.selection() : super.currentSelection(); }

  private selection() {
    const h = this.hls!;
    const sidecar = this.sidecars.find((s) => s.track.mode === 'showing');
    return {
      video: h.autoLevelEnabled ? 'auto' : `L${h.currentLevel}`,
      audio: h.audioTrack >= 0 ? `A${h.audioTrack}` : null,
      text: sidecar ? sidecar.id : h.subtitleTrack >= 0 && h.subtitleDisplay ? `S${h.subtitleTrack}` : null,
    };
  }

  protected engineTracks(): Tracks {
    const h = this.hls;
    if (!h) return { video: [], audio: [], text: [] };
    return {
      video: h.levels.map((l, i) => ({ id: `L${i}`, width: l.width, height: l.height, bitrate: l.bitrate, codec: l.videoCodec, frameRate: l.frameRate || undefined, supported: true })),
      audio: h.audioTracks.map((t, i) => ({ id: `A${i}`, language: t.lang, label: t.name, codec: t.audioCodec, default: i === h.audioTrack, supported: true })),
      text: h.subtitleTracks.map((t, i) => ({ id: `S${i}`, language: t.lang, label: t.name, format: 'webvtt-hls' as const, origin: 'embedded' as const, forced: t.forced, default: t.default, supported: true })),
    };
  }

  selectAudio(id: string): void {
    if (this.hls) this.hls.audioTrack = Number(id.slice(1));
  }

  selectQuality(id: string | 'auto'): void {
    if (!this.hls) return;
    this.hls.currentLevel = id === 'auto' ? -1 : Number(id.slice(1));
    // Switching to auto fires no LEVEL_SWITCHED: report hls.js's own autoLevelEnabled.
    if (id === 'auto' && !this.destroyed) this.events.emit('state', { selection: this.selection() });
  }

  protected selectEngineText(id: string | null): void {
    if (!this.hls) return;
    if (id === null) { this.hls.subtitleDisplay = false; this.hls.subtitleTrack = -1; return; }
    this.hls.subtitleTrack = Number(id.slice(1));
    this.hls.subtitleDisplay = true;
  }

  getStats(): Partial<PlaybackStats> {
    const base = super.getStats();
    const h = this.hls;
    if (!h) return base;
    const lvl = h.levels[h.currentLevel];
    return { ...base, currentBitrate: lvl?.bitrate, bandwidthEstimate: h.bandwidthEstimate, liveLatency: h.latency || undefined };
  }

  protected async teardown(): Promise<void> {
    const h = this.hls;
    this.hls = null;
    if (this.offSetup) this.offSetup();
    if (!h) return; // never loaded: the shared <video> may already belong to a newer engine
    h.detachMedia();
    h.destroy();
    this.video.removeAttribute('src');
    this.video.load();
  }
}

export function makeHlsAdapter(importer: () => Promise<{ default: HlsCtor }>): EngineAdapter {
  return {
    id: 'hlsjs',
    kinds: ['hls'],
    isAvailable: () => typeof window !== 'undefined' && ('MediaSource' in window || 'ManagedMediaSource' in window),
    evaluate: (source, kind, caps, container) => evaluateFormat('hlsjs', source, kind, caps, { container }),
    supportsRequestFilter: true,
    async create(ctx: EngineContext): Promise<EngineInstance> {
      const mod = await importPeer(ctx, 'hls.js', importer);
      return new HlsInstance(ctx, mod.default);
    },
    async inspect(url, _kind, opts) {
      const mod = await importer();
      return inspectWith(mod.default, url, opts);
    },
  };
}
