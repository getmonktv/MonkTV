import { evaluateFormat } from '@tuo/player-core';
import type {
  EngineAdapter, EngineContext, PlayerError, EngineInstance, EngineLoadOptions, KeySystem, PlaybackStats, RequestType,
  SourceKind, SubtitleInput, TextTrack, Tracks,
} from '@tuo/player-core';
import { isCrossOrigin, VideoInstanceBase, importPeer } from './common';
import { mapShakaError, type ShakaErrorLike } from './map-shaka';

/* Minimal structural types for the parts of the Shaka 5.3.6 API we call. */
interface ShakaRequest { uris: string[]; headers: Record<string, string> }
interface ShakaPlayer {
  attach(el: HTMLMediaElement): Promise<unknown>;
  configure(cfg: object): boolean;
  load(uri: string, start?: number | null): Promise<unknown>;
  destroy(): Promise<unknown>;
  getNetworkingEngine(): { registerRequestFilter(f: (type: number, req: ShakaRequest) => Promise<void> | void): void } | null;
  addEventListener(t: string, f: (e: Event & { detail?: unknown }) => void): void;
  getAudioTracks(): Array<{ language: string; label: string | null; codecs: string | null; channelsCount: number | null; active: boolean; roles: string[] }>;
  getVideoTracks(): Array<{ width: number | null; height: number | null; bandwidth: number; codecs: string | null; frameRate: number | null; active: boolean }>;
  getTextTracks(): Array<{ id: number; language: string; label: string | null; active: boolean; forced: boolean; kind: string | null; mimeType: string | null }>;
  selectAudioTrack(t: unknown): void;
  selectVideoTrack(t: unknown, clear?: boolean): void;
  selectTextTrack(t?: unknown): void;
  addTextTrackAsync(uri: string, lang: string, kind: string, mime?: string, codec?: string, label?: string, forced?: boolean): Promise<{ id: number }>;
  isLive(): boolean;
  getStats(): { streamBandwidth: number; estimatedBandwidth: number; liveLatency: number };
}
export interface ShakaNs {
  polyfill: { installAll(): void };
  Player: { new (): ShakaPlayer; isBrowserSupported(): boolean };
  net: { NetworkingEngine: { RequestType: Record<string, number> } };
}

const KS: Record<KeySystem, string> = { widevine: 'com.widevine.alpha', playready: 'com.microsoft.playready', fairplay: 'com.apple.fps', clearkey: 'org.w3.clearkey' };
const SUB_MIME: Partial<Record<SubtitleInput['format'], string>> = { vtt: 'text/vtt', srt: 'text/srt', ttml: 'application/ttml+xml' };

class ShakaInstance extends VideoInstanceBase {
  private player: ShakaPlayer | null = null;
  private blobs: string[] = [];
  constructor(ctx: EngineContext, private shaka: ShakaNs) { super(ctx, 'Shaka Player'); }

  async load(url: string, opts: EngineLoadOptions): Promise<void> {
    const shaka = this.shaka;
    shaka.polyfill.installAll();
    const player = new shaka.Player();
    this.player = player;
    await player.attach(this.video);
    const src = this.ctx.source;
    const drm = src.drm;
    const servers: Record<string, string> = {};
    const advanced: Record<string, object> = {};
    let clearKeys: Record<string, string> | undefined;
    const licenseHeaders: Record<string, string> = {};
    if (drm) {
      for (const k of Object.keys(drm.systems) as KeySystem[]) {
        const c = drm.systems[k]!;
        if (c.licenseUrl) servers[KS[k]] = c.licenseUrl;
        if (c.clearKeys) clearKeys = c.clearKeys;
        if (c.licenseHeaders) Object.assign(licenseHeaders, c.licenseHeaders);
        const a: Record<string, unknown> = {};
        if (c.videoRobustness) a.videoRobustness = c.videoRobustness;
        if (c.audioRobustness) a.audioRobustness = c.audioRobustness;
        if (c.certificateUrl) a.serverCertificateUri = c.certificateUrl;
        if (c.persistentLicense) a.persistentStateRequired = true;
        advanced[KS[k]] = a;
      }
    }
    const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);
    // No object spread in this file: spread is ES2018 and the ES2017 build would pull in a helper (Q9 budget).
    const cfg: Record<string, unknown> = {};
    if (drm) cfg.drm = clearKeys ? { servers, advanced, clearKeys } : { servers, advanced };
    if (drm?.systems.fairplay && webkit) cfg.streaming = { useNativeHlsForFairPlay: true };
    player.configure(cfg);
    if (this.ctx.options.engineConfig?.shaka) player.configure(this.ctx.options.engineConfig.shaka);

    const RT = shaka.net.NetworkingEngine.RequestType;
    const typeOf = (t: number): RequestType | null =>
      t === RT.MANIFEST || t === RT.PLAYLIST ? 'manifest' : t === RT.SEGMENT ? 'segment' : t === RT.LICENSE ? 'license' : t === RT.KEY ? 'key' : t === RT.TIMING ? 'manifest' : null;
    const filter = this.ctx.requestFilter;
    const headers = opts.headers ?? {};
    if (filter || Object.keys(headers).length || Object.keys(licenseHeaders).length) {
      player.getNetworkingEngine()?.registerRequestFilter(async (type, request) => {
        const t = typeOf(type);
        if (!t) return;
        Object.assign(request.headers, t === 'license' ? licenseHeaders : headers);
        if (!filter) return;
        const patch = await filter({ url: request.uris[0] ?? '', headers: Object.assign({}, request.headers), type: t });
        if (!patch) return;
        if (patch.url) request.uris[0] = patch.url;
        if (patch.headers) Object.assign(request.headers, patch.headers);
      });
    }
    player.addEventListener('error', (e) => {
      const se = e.detail as ShakaErrorLike;
      const m = mapShakaError(se, isCrossOrigin);
      const partial = this.partial(m, se);
      if (m.fatal) this.fail(m.code, partial);
      else this.warn(m.code, partial);
    });
    for (const ev of ['trackschanged', 'variantchanged', 'adaptation', 'textchanged']) {
      player.addEventListener(ev, () => { this.emitTracks(); if (!this.destroyed) this.events.emit('state', { selection: this.currentSelection() }); });
    }
    try {
      await player.load(url, opts.startPosition ?? null);
    } catch (err) {
      const se = err as ShakaErrorLike;
      if (typeof se?.code !== 'number') throw err;
      const m = mapShakaError(Object.assign({}, se, { severity: 2 }), isCrossOrigin);
      throw this.ctx.makeError(m.code, Object.assign({ fatal: true, evidence: 'engine' as const }, this.partial(m, se)));
    }
    this.events.emit('state', { live: player.isLive() });
    this.emitTracks();
  }

  private partial(m: ReturnType<typeof mapShakaError>, se: ShakaErrorLike) {
    const p: Partial<PlayerError> = {
      message: m.message, confidence: m.confidence, scope: m.scope, engine: 'shaka',
      native: { code: se.code, message: `category ${se.category}` },
    };
    if (m.httpStatus !== undefined) p.params = { httpStatus: m.httpStatus };
    if (m.retryAfterMs !== undefined) p.retryAfterMs = m.retryAfterMs;
    return p;
  }

  protected engineTracks(): Tracks {
    const p = this.player;
    if (!p) return { video: [], audio: [], text: [] };
    return {
      video: p.getVideoTracks().map((t, i) => ({ id: `V${i}`, width: t.width ?? undefined, height: t.height ?? undefined, bitrate: t.bandwidth, codec: t.codecs ?? undefined, frameRate: t.frameRate ?? undefined, supported: true })),
      audio: p.getAudioTracks().map((t, i) => ({ id: `A${i}`, language: t.language, label: t.label ?? undefined, codec: t.codecs ?? undefined, channels: t.channelsCount ?? undefined, default: t.active, supported: true })),
      text: p.getTextTracks().map((t) => ({ id: `T${t.id}`, language: t.language, label: t.label ?? undefined, origin: 'embedded' as const, forced: t.forced, default: t.active, supported: true })),
    };
  }

  protected currentSelection() {
    const t = this.getTracks();
    const sidecar = this.sidecars.find((s) => s.track.mode === 'showing');
    const engineText = t.text.find((x) => x.default && x.origin !== 'sidecar');
    return { video: this.manualVideo ?? 'auto', audio: t.audio.find((a) => a.default)?.id ?? null, text: sidecar ? sidecar.id : engineText ? engineText.id : null };
  }

  private manualVideo: string | null = null;

  selectAudio(id: string): void {
    const t = this.player?.getAudioTracks()[Number(id.slice(1))];
    if (t) this.player!.selectAudioTrack(t);
  }

  selectQuality(id: string | 'auto'): void {
    const p = this.player;
    if (!p) return;
    if (id === 'auto') { p.configure({ abr: { enabled: true } }); this.manualVideo = null; }
    else {
      const t = p.getVideoTracks()[Number(id.slice(1))];
      if (!t) return;
      p.configure({ abr: { enabled: false } });
      p.selectVideoTrack(t, true);
      this.manualVideo = id;
    }
    if (!this.destroyed) this.events.emit('state', { selection: this.currentSelection() });
  }

  protected selectEngineText(id: string | null): void {
    const p = this.player;
    if (!p) return;
    if (id === null) { p.selectTextTrack(null); return; }
    const t = p.getTextTracks().find((x) => `T${x.id}` === id);
    if (t) p.selectTextTrack(t);
  }

  /** Sidecars go through Shaka's addTextTrackAsync (WebVTT, SRT, TTML). */
  async addSubtitle(sub: SubtitleInput): Promise<TextTrack> {
    const mime = SUB_MIME[sub.format];
    if (!mime || !this.player) {
      throw this.ctx.makeError('UNSUPPORTED_SUBTITLE_FORMAT', { fatal: false, scope: 'text', message: `Shaka Player does not parse '${sub.format}' sidecars; ASS/SSA need a subtitles plugin`, params: { format: sub.format } });
    }
    let uri: string;
    if ('url' in sub) uri = sub.url;
    else {
      const blob = typeof sub.content === 'string' ? new Blob([sub.content], { type: mime }) : (sub.content as Blob);
      uri = URL.createObjectURL(blob);
      this.blobs.push(uri);
    }
    const t = await this.player.addTextTrackAsync(uri, sub.language ?? 'und', 'subtitle', mime, undefined, sub.label, sub.forced);
    this.emitTracks();
    return { id: `T${t.id}`, language: sub.language, label: sub.label, format: sub.format, origin: 'sidecar', supported: true };
  }

  setSubtitleOffset(seconds: number): void {
    if (seconds !== 0) this.warn('UNSUPPORTED_FEATURE', { message: 'Subtitle offset applies only to WebVTT sidecars added through <track>; Shaka text tracks are not shifted in phase 1', params: { feature: 'subtitleOffset' } });
  }

  getStats(): Partial<PlaybackStats> {
    const base = super.getStats();
    const s = this.player?.getStats();
    return s ? Object.assign(base, { currentBitrate: s.streamBandwidth || undefined, bandwidthEstimate: s.estimatedBandwidth || undefined, liveLatency: s.liveLatency || undefined }) : base;
  }

  protected async teardown(): Promise<void> {
    const p = this.player;
    this.player = null;
    if (p) await p.destroy();
    for (const b of this.blobs) URL.revokeObjectURL(b);
    this.blobs = [];
  }
}

export function makeShakaAdapter(kinds: SourceKind[], importer: () => Promise<unknown>): EngineAdapter {
  return {
    id: 'shaka',
    kinds,
    isAvailable: () => typeof window !== 'undefined' && ('MediaSource' in window || 'ManagedMediaSource' in window),
    evaluate: (source, kind, caps, container) =>
      kinds.indexOf(kind) < 0
        ? { verdict: 'no', reasons: [{ code: 'UNSUPPORTED_STREAMING_PROTOCOL', message: `This Shaka build (${kinds.join('/')}) does not play ${kind}; register '@tuo/player-web/engines/shaka'`, engine: 'shaka', evidence: 'static', confidence: 'certain' }], degraded: [] }
        : evaluateFormat('shaka', source, kind, caps, { container }),
    supportsRequestFilter: true,
    async create(ctx: EngineContext): Promise<EngineInstance> {
      const mod = (await importPeer(ctx, 'shaka-player', importer)) as { default?: ShakaNs } & Partial<ShakaNs>;
      const shaka = (mod.default ?? mod) as ShakaNs;
      return new ShakaInstance(ctx, shaka);
    },
  };
}
