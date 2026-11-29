// Engine adapters on one shared <video> (fake libraries, no network): an instance that was destroyed or never loaded
// must not touch the network, the video or a newer load.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineContext, PlaybackReasonCode, PlayerError } from '@tuo/player-core';

const log = vi.hoisted(() => [] as string[]);

vi.mock('hls.js', () => ({
  default: class {
    static Events = { ERROR: 'error', MANIFEST_PARSED: 'parsed', LEVEL_LOADED: 'level' };
    on() { /* no events */ }
    loadSource(url: string) { log.push(`hls.loadSource ${url}`); }
    attachMedia() { log.push('hls.attachMedia'); }
    detachMedia() { log.push('hls.detachMedia'); }
    destroy() { log.push('hls.destroy'); }
  },
}));
vi.mock('mpegts.js', () => ({
  default: {
    Events: { ERROR: 'error', LOADING_COMPLETE: 'complete', MEDIA_INFO: 'info' },
    isSupported: () => true,
    createPlayer(src: { url: string }) {
      log.push(`mpegts.createPlayer ${src.url}`);
      return {
        on() { /* no events */ },
        load() { log.push('mpegts.load'); }, pause() { log.push('mpegts.pause'); }, unload() { log.push('mpegts.unload'); },
        attachMediaElement() { log.push('mpegts.attach'); }, detachMediaElement() { log.push('mpegts.detach'); },
        destroy() { log.push('mpegts.destroy'); },
      };
    },
  },
}));

const { hlsjsEngine } = await import('../src/engines/hlsjs');
const { mpegtsEngine } = await import('../src/engines/mpegts');

/** EventTarget that counts its listeners. */
class Target extends EventTarget {
  listeners: Record<string, number> = {};
  addEventListener(...a: Parameters<EventTarget['addEventListener']>) { this.listeners[a[0]] = (this.listeners[a[0]] ?? 0) + 1; super.addEventListener(...a); }
  removeEventListener(...a: Parameters<EventTarget['removeEventListener']>) { this.listeners[a[0]] = (this.listeners[a[0]] ?? 0) - 1; super.removeEventListener(...a); }
  get listening() { return Object.keys(this.listeners).filter((k) => this.listeners[k] !== 0); }
}

class FakeVideo extends Target {
  currentTime = 0;
  error: { code: number; message: string } | null = null;
  textTracks = Object.assign(new Target(), { length: 0 });
  private url = '';
  get src() { return this.url; }
  set src(v: string) { this.url = v; log.push(`video.src ${v}`); }
  removeAttribute(name: string) { this.url = ''; log.push(`video.remove ${name}`); }
  load() { log.push('video.load'); }
  fire(type: string) { this.dispatchEvent(new Event(type)); }
}

const ctxOf = (video: FakeVideo, extra: Partial<EngineContext> = {}): EngineContext => ({
  video, source: { url: 'http://localhost/a' }, options: { engines: [] }, signal: new AbortController().signal,
  makeError: (code: PlaybackReasonCode, p: Partial<PlayerError> = {}) => ({ code, ...p }) as PlayerError,
  ...extra,
} as unknown as EngineContext);
const tick = () => new Promise((r) => setTimeout(r, 5));

beforeEach(() => {
  log.length = 0;
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { href: 'http://localhost/', origin: 'http://localhost' });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('hls.js', () => {
  it('destroy() of an instance that never loaded leaves the shared video alone', async () => {
    const video = new FakeVideo();
    const old = await hlsjsEngine.create(ctxOf(video));
    video.src = 'http://localhost/b.mp4';
    log.length = 0;
    await old.destroy();
    expect([log, video.src]).toEqual([[], 'http://localhost/b.mp4']);
  });

  it('destroy() after load(): hlsjsSetup clean-up, detach, destroy, then the video is unloaded', async () => {
    const video = new FakeVideo();
    const hlsjsSetup = () => () => { log.push('offSetup'); };
    const i = await hlsjsEngine.create(ctxOf(video, { options: { engines: [], engineConfig: { hlsjsSetup } } }));
    void i.load('http://localhost/a.m3u8', {});
    expect(log).toEqual(['hls.loadSource http://localhost/a.m3u8', 'hls.attachMedia']);
    log.length = 0;
    await i.destroy();
    await i.destroy();
    expect(log).toEqual(['offSetup', 'hls.detachMedia', 'hls.destroy', 'video.remove src', 'video.load']);
  });
});

describe('mpegts.js', () => {
  it('destroy() while requestFilter is pending: no player and no request when the filter ends', async () => {
    const video = new FakeVideo();
    let filtered!: (patch: { url: string }) => void;
    const requestFilter = () => new Promise<{ url: string }>((r) => { filtered = r; });
    const i = await mpegtsEngine.create(ctxOf(video, { requestFilter }));
    void i.load('http://localhost/a.ts', { live: true }).catch(() => undefined);
    await i.destroy();
    filtered({ url: 'http://localhost/b.ts' });
    await tick();
    expect([log, video.listening]).toEqual([[], []]);
  });

  it('requestFilter still patches the request; destroy() keeps its order', async () => {
    const video = new FakeVideo();
    const i = await mpegtsEngine.create(ctxOf(video, { requestFilter: async () => ({ url: 'http://localhost/b.ts' }) }));
    void i.load('http://localhost/a.ts', { live: true }).catch(() => undefined);
    await tick();
    expect(log).toEqual(['mpegts.createPlayer http://localhost/b.ts', 'mpegts.attach', 'mpegts.load']);
    log.length = 0;
    await i.destroy();
    expect(log).toEqual(['mpegts.pause', 'mpegts.unload', 'mpegts.detach', 'mpegts.destroy', 'video.remove src', 'video.load']);
  });
});
