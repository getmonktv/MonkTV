import { evaluateFormat } from '@tuo/player-core';
import type { EngineAdapter, EngineContext, EngineInstance, EngineLoadOptions, AudioTrack, Tracks } from '@tuo/player-core';
import { nativeTextTracks, VideoInstanceBase } from './common';

interface AudioTrackLike { id: string; language: string; label: string; enabled: boolean; kind: string }
interface AudioTrackListLike { length: number; [i: number]: AudioTrackLike; addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void }

class HtmlVideoInstance extends VideoInstanceBase {
  private url = '';
  constructor(ctx: EngineContext) { super(ctx, '<video src>'); }

  load(url: string, opts: EngineLoadOptions): Promise<void> {
    this.url = url;
    const v = this.video;
    return new Promise<void>((resolve, reject) => {
      // listen(): destroy() removes both, so an abandoned load never seeks or settles on a newer one.
      let state: 'loading' | 'loaded' | 'failed' = 'loading';
      this.listen(v, 'loadedmetadata', () => {
        if (state !== 'loading') return;
        state = 'loaded';
        if (opts.startPosition !== undefined && opts.startPosition > 0) v.currentTime = opts.startPosition;
        this.emitTracks();
        resolve();
      });
      this.listen(v, 'error', () => {
        if (state === 'loaded') { this.events.emit('error', this.mapError()); return; }
        state = 'failed';
        reject(this.mapError());
      });
      const at = (v as unknown as { audioTracks?: AudioTrackListLike }).audioTracks;
      if (at && typeof at.addEventListener === 'function') {
        this.listen(at as unknown as EventTarget, 'addtrack', () => this.emitTracks());
        this.listen(at as unknown as EventTarget, 'change', () => this.emitTracks());
      }
      this.listen(v.textTracks, 'addtrack', () => this.emitTracks());
      v.src = url;
      v.load();
    });
  }

  /** MediaError -> code (engines.md table + D4 rule). */
  private mapError() {
    const err = this.video.error;
    const native = { code: err?.code, message: err?.message };
    switch (err?.code) {
      case 1: return this.ctx.makeError('ABORTED', { message: 'Media fetch aborted', native, evidence: 'engine' });
      case 2: return this.ctx.makeError('NETWORK_UNREACHABLE', { message: `<video src>: network error while fetching media (${err.message || 'MEDIA_ERR_NETWORK'})`, native, evidence: 'engine', confidence: 'likely' });
      case 3: return this.ctx.makeError('MEDIA_CORRUPT', { message: `<video src>: decode error (${err.message || 'MEDIA_ERR_DECODE'})`, native, evidence: 'engine' });
      default: {
        // MEDIA_ERR_SRC_NOT_SUPPORTED: the browser hides whether it was the container, a codec, a 404 or CORS.
        const blocking = this.ctx.preflight?.reasons.find((r) => r.code !== 'UNKNOWN' && r.confidence === 'certain');
        if (blocking) return this.ctx.makeError(blocking.code, { message: blocking.message, native, evidence: 'engine', confidence: 'likely' });
        return this.ctx.makeError('UNKNOWN', { message: `<video src>: MEDIA_ERR_SRC_NOT_SUPPORTED (${err?.message || 'no detail'}); the browser does not say if the container, a codec or the HTTP response is the cause`, native, evidence: 'engine', confidence: 'likely' });
      }
    }
  }

  protected engineTracks(): Tracks {
    const audio: AudioTrack[] = [];
    const at = (this.video as unknown as { audioTracks?: AudioTrackListLike }).audioTracks;
    if (at) {
      for (let i = 0; i < at.length; i++) {
        const t = at[i]!;
        audio.push({ id: `a:${i}`, language: t.language || undefined, label: t.label || undefined, default: t.enabled, supported: true });
      }
    }
    return { video: [], audio, text: nativeTextTracks(this.video, this.ownTracks()) };
  }

  selectAudio(id: string): void {
    const at = (this.video as unknown as { audioTracks?: AudioTrackListLike }).audioTracks;
    if (!at) return;
    const idx = Number(id.slice(2));
    for (let i = 0; i < at.length; i++) at[i]!.enabled = i === idx;
    if (!this.destroyed) this.events.emit('state', { selection: this.currentSelection() });
  }

  protected currentSelection() {
    const base = super.currentSelection();
    if (base.text) return base;
    const list = this.video.textTracks;
    const own = this.ownTracks();
    for (let i = 0; i < list.length; i++) if (!own.has(list[i]!) && list[i]!.mode === 'showing') return { ...base, text: `t:${i}` };
    return base;
  }

  selectQuality(): void { /* <video src> has no quality API (native HLS ABR is automatic). */ }

  protected selectEngineText(id: string | null): void {
    const list = this.video.textTracks;
    const own = this.ownTracks();
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      if (own.has(t)) continue;
      t.mode = id === `t:${i}` ? 'showing' : 'disabled';
    }
  }

  protected async teardown(): Promise<void> {
    void this.url;
    this.video.removeAttribute('src');
    this.video.load();
  }
}

export const htmlVideoEngine: EngineAdapter = {
  id: 'html-video',
  kinds: ['progressive', 'hls'],
  isAvailable: () => typeof document !== 'undefined',
  evaluate: (source, kind, caps, container) => evaluateFormat('html-video', source, kind, caps, { container }),
  supportsRequestFilter: false,
  async create(ctx: EngineContext): Promise<EngineInstance> {
    return new HtmlVideoInstance(ctx);
  },
};

export default htmlVideoEngine;
