import { codeForHttpStatus, Emitter } from '@monktv/player-core';
import type {
  EngineContext,
  EngineEvents,
  EngineInstance,
  EngineLoadOptions,
  PlaybackReasonCode,
  PlaybackStats,
  PlayerError,
  SubtitleInput,
  TextTrack,
  Tracks,
  Unsubscribe,
} from '@monktv/player-core';
import type { MappedError } from './map-hlsjs';

/**
 * Loads an optional peer with import(). A rejected import (peer not installed, or its chunk failed to load)
 * becomes a typed ENGINE_NOT_INSTALLED with params.package = the npm package to install.
 */
export async function importPeer<T>(ctx: Pick<EngineContext, 'makeError'>, pkg: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (e) {
    throw ctx.makeError('ENGINE_NOT_INSTALLED', {
      message: `import('${pkg}') failed: install the optional peer ${pkg} (${String(e)})`,
      params: { package: pkg },
    });
  }
}

export function isCrossOrigin(url: string): boolean {
  try {
    return new URL(url, location.href).origin !== location.origin;
  } catch {
    return false;
  }
}

/** HTTP status (0 = blocked/unreachable) -> code + confidence. */
export function networkCode(status: number, url: string, crossOrigin: (u: string) => boolean): { code: PlaybackReasonCode; confidence: 'certain' | 'likely' } {
  if (status === 0) {
    return crossOrigin(url) ? { code: 'NETWORK_CORS', confidence: 'likely' } : { code: 'NETWORK_UNREACHABLE', confidence: 'likely' };
  }
  return { code: codeForHttpStatus(status), confidence: 'certain' };
}

export function networkMessage(code: PlaybackReasonCode, status: number, engine: string): string {
  switch (code) {
    case 'NETWORK_CORS': return `${engine}: request failed with status 0 on a cross-origin URL; the server probably lacks Access-Control-Allow-Origin (the browser hides the cause)`;
    case 'NETWORK_UNREACHABLE': return `${engine}: request failed with status 0 (server unreachable, connection reset or blocked)`;
    case 'NETWORK_UNAUTHORIZED': return `${engine}: HTTP 401 Unauthorized (credentials missing or expired)`;
    case 'NETWORK_FORBIDDEN': return `${engine}: HTTP 403 Forbidden (token expired, geo-blocked or connection limit reached)`;
    case 'NETWORK_GONE': return `${engine}: HTTP ${status} (the resource is gone; the link probably expired)`;
    case 'NETWORK_RATE_LIMITED': return `${engine}: HTTP 429 Too Many Requests`;
    default: return `${engine}: HTTP ${status}`;
  }
}

/** The PlayerError fields of a mapped library error. No object spread: it is ES2018 and the ES2017 build would pull in a helper (Q9 budget). */
export function mappedFields(m: MappedError, native: PlayerError['native']): Partial<PlayerError> {
  const p: Partial<PlayerError> = { message: m.message, confidence: m.confidence, scope: m.scope, native };
  if (m.httpStatus !== undefined) p.params = { httpStatus: m.httpStatus };
  if (m.retryAfterMs !== undefined) p.retryAfterMs = m.retryAfterMs;
  return p;
}

export function parseRetryAfter(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const s = Number(value);
  if (!isNaN(s)) return Math.max(0, s * 1000);
  const d = Date.parse(value);
  return isNaN(d) ? undefined : Math.max(0, d - Date.now());
}

const SIDECAR_PREFIX = 'sidecar:';

interface Sidecar {
  id: string;
  /** The <track> element's own TextTrack: removed from video.textTracks together with the element. */
  track: globalThis.TextTrack;
  /** Parsed cues with their original times; startTime/endTime are writable (HTML TextTrackCue), so the offset shifts them in place. */
  original: Array<{ cue: TextTrackCue; start: number; end: number }>;
  meta: TextTrack;
}

/**
 * Shared behaviour for engines that render into the <video> element: transport, volume,
 * WebVTT sidecars (via <track>; the offset shifts the parsed cues in place, and destroy removes the element and its track).
 */
export abstract class VideoInstanceBase implements EngineInstance {
  protected events = new Emitter<EngineEvents>();
  protected video: HTMLVideoElement;
  protected sidecars: Sidecar[] = [];
  protected offset = 0;
  protected destroyed = false;
  /** Run once by destroy(): the DOM listeners and the sidecars, also those still loading. */
  private cleanups: Array<() => void> = [];

  constructor(protected ctx: EngineContext, protected engineName: string) {
    this.video = ctx.video as HTMLVideoElement; // core keeps the element opaque (no DOM lib)
  }

  abstract load(url: string, opts: EngineLoadOptions): Promise<void>;
  abstract selectAudio(id: string): void;
  abstract selectQuality(id: string | 'auto'): void;
  protected abstract engineTracks(): Tracks;
  protected abstract selectEngineText(id: string | null): void;
  protected abstract teardown(): Promise<void>;

  on<E extends keyof EngineEvents>(event: E, cb: (payload: EngineEvents[E]) => void): Unsubscribe {
    return this.events.on(event, cb);
  }

  protected listen(target: EventTarget, type: string, fn: (e: Event) => void): void {
    target.addEventListener(type, fn);
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }

  protected fail(code: PlaybackReasonCode, partial: Partial<PlayerError>): void {
    if (this.destroyed) return;
    this.events.emit('error', this.ctx.makeError(code, Object.assign({ fatal: true, evidence: 'engine' as const }, partial)));
  }

  protected warn(code: PlaybackReasonCode, partial: Partial<PlayerError>): void {
    if (this.destroyed) return;
    this.events.emit('warning', this.ctx.makeError(code, Object.assign({ fatal: false, evidence: 'engine' as const }, partial)));
  }

  protected emitTracks(): void {
    if (this.destroyed) return;
    this.events.emit('state', { tracks: this.getTracks() });
  }

  play(): Promise<void> {
    return this.video.play();
  }
  pause(): void {
    this.video.pause();
  }
  seek(position: number): void {
    this.video.currentTime = position;
  }
  setRate(rate: number): void {
    this.video.playbackRate = rate;
  }
  setVolume(volume: number): void {
    this.video.volume = volume;
  }
  setMuted(muted: boolean): void {
    this.video.muted = muted;
  }

  getTracks(): Tracks {
    const t = this.engineTracks();
    return { video: t.video, audio: t.audio, text: t.text.concat(this.sidecars.map((s) => s.meta)) };
  }

  getStats(): Partial<PlaybackStats> {
    const q = typeof this.video.getVideoPlaybackQuality === 'function' ? this.video.getVideoPlaybackQuality() : undefined;
    const b = this.video.buffered;
    let ahead = 0;
    for (let i = 0; i < b.length; i++) {
      if (b.start(i) <= this.video.currentTime && b.end(i) >= this.video.currentTime) ahead = b.end(i) - this.video.currentTime;
    }
    return { bufferAhead: ahead, droppedFrames: q?.droppedVideoFrames, decodedFrames: q?.totalVideoFrames };
  }

  selectText(id: string | null): void {
    for (const s of this.sidecars) s.track.mode = s.id === id ? 'showing' : 'disabled';
    this.selectEngineText(id && id.indexOf(SIDECAR_PREFIX) === 0 ? null : id);
    if (!this.destroyed) this.events.emit('state', { selection: this.currentSelection() });
  }

  protected ownTracks(): Set<globalThis.TextTrack> {
    const set = new Set<globalThis.TextTrack>();
    for (const s of this.sidecars) set.add(s.track);
    return set;
  }

  protected currentSelection(): { video: string; audio: string | null; text: string | null } {
    const t = this.getTracks();
    const showing = this.sidecars.find((s) => s.track.mode === 'showing');
    return { video: 'auto', audio: t.audio.find((a) => a.default)?.id ?? null, text: showing ? showing.id : null };
  }

  /** WebVTT sidecar via <track>; other formats -> UNSUPPORTED_SUBTITLE_FORMAT (non-fatal reject). */
  async addSubtitle(sub: SubtitleInput): Promise<TextTrack> {
    if (sub.format !== 'vtt') {
      throw this.ctx.makeError('UNSUPPORTED_SUBTITLE_FORMAT', {
        fatal: false,
        message: `${this.engineName} renders only WebVTT sidecars through <track>; '${sub.format}' needs Shaka (addTextTrackAsync) or a subtitles plugin`,
        params: { format: sub.format },
        scope: 'text',
      });
    }
    const closed = () => this.ctx.makeError('ABORTED', { fatal: false });
    if (this.destroyed) throw closed();
    let src: string;
    let blobUrl: string | undefined;
    if ('url' in sub) src = sub.url;
    else {
      const blob = typeof sub.content === 'string' ? new Blob([sub.content], { type: 'text/vtt' }) : (sub.content as Blob);
      src = blobUrl = URL.createObjectURL(blob);
    }
    const el = document.createElement('track');
    el.kind = 'subtitles';
    el.src = src;
    if (sub.language) el.srclang = sub.language;
    if (sub.label) el.label = sub.label;
    this.video.appendChild(el);
    // No addTextTrack() copy: a script-created track can never be removed from the media element.
    const track = el.track;
    track.mode = 'hidden'; // makes the browser fetch and parse it
    await new Promise<void>((resolve, reject) => {
      const remove = () => {
        track.mode = 'disabled';
        el.remove(); // also removes its TextTrack from video.textTracks
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        blobUrl = undefined;
        resolve();
      };
      this.cleanups.push(remove);
      el.addEventListener('load', () => resolve(), { once: true });
      el.addEventListener('error', () => {
        reject(this.ctx.makeError('UNSUPPORTED_SUBTITLE_FORMAT', {
          fatal: false, message: `${this.engineName}: the WebVTT sidecar failed to load or parse`, scope: 'text',
        }));
        remove();
      }, { once: true });
    });
    if (this.destroyed) throw closed();
    const original: Sidecar['original'] = [];
    const cues = track.cues;
    for (let i = 0; cues && i < cues.length; i++) {
      const c = cues[i]!;
      original.push({ cue: c, start: c.startTime, end: c.endTime });
    }
    track.mode = 'disabled';
    const id = `${SIDECAR_PREFIX}${this.sidecars.length}`;
    const meta: TextTrack = { id, origin: 'sidecar', format: 'vtt', supported: true, language: sub.language, label: sub.label, forced: sub.forced, default: sub.default };
    const s: Sidecar = { id, track, original, meta };
    this.sidecars.push(s);
    this.fillCues(s);
    this.emitTracks();
    if (sub.default) this.selectText(id);
    return meta;
  }

  private fillCues(s: Sidecar): void {
    for (const c of s.original) {
      const start = Math.max(0, c.start + this.offset);
      const end = Math.max(start, c.end + this.offset);
      // Assign in an order that never leaves endTime < startTime.
      if (start > c.cue.endTime) { c.cue.endTime = end; c.cue.startTime = start; }
      else { c.cue.startTime = start; c.cue.endTime = end; }
    }
  }

  setSubtitleOffset(seconds: number): void {
    this.offset = seconds;
    for (const s of this.sidecars) this.fillCues(s);
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const off of this.cleanups) off();
    this.cleanups = [];
    this.sidecars = [];
    try {
      await this.teardown();
    } finally {
      this.events.clear();
    }
  }
}

/** Embedded text tracks the browser exposes (native HLS, in-band), excluding this session's sidecar <track> elements. */
export function nativeTextTracks(video: HTMLVideoElement, exclude: Set<globalThis.TextTrack>): TextTrack[] {
  const out: TextTrack[] = [];
  const list = video.textTracks;
  for (let i = 0; i < list.length; i++) {
    const t = list[i]!;
    if (exclude.has(t) || (t.kind !== 'subtitles' && t.kind !== 'captions')) continue;
    out.push({ id: `t:${i}`, language: t.language || undefined, label: t.label || undefined, origin: t.kind === 'captions' ? 'closed-caption' : 'embedded', supported: true });
  }
  return out;
}
