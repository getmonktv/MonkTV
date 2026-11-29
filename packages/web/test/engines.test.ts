// Engine adapters on one shared <video> (fake libraries, no network): an instance that was destroyed or never loaded
// must not touch the network, the video or a newer load.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineAdapter, EngineContext, EngineInstance, PlaybackReasonCode, PlayerError } from '@tuo/player-core';

const log = vi.hoisted(() => [] as string[]);
/** The library instance made last: `fire` runs the handler the engine registered for an event. */
const lib = vi.hoisted(() => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  return { on(ev: string, cb: (...args: unknown[]) => void) { handlers[ev] = cb; }, fire(ev: string, ...args: unknown[]) { handlers[ev]!(...args); } };
});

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
        on: lib.on,
        load() { log.push('mpegts.load'); }, pause() { log.push('mpegts.pause'); }, unload() { log.push('mpegts.unload'); },
        attachMediaElement() { log.push('mpegts.attach'); }, detachMediaElement() { log.push('mpegts.detach'); },
        destroy() { log.push('mpegts.destroy'); },
      };
    },
  },
}));

const { htmlVideoEngine } = await import('../src/engines/html-video');
const { hlsjsEngine } = await import('../src/engines/hlsjs');
const { mpegtsEngine } = await import('../src/engines/mpegts');
const { createPlayer } = await import('../src/player');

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

  /** A load() with its settled values, and the engine events, in order. */
  async function start(video: FakeVideo, live: boolean) {
    const seen: string[] = [];
    const i = await mpegtsEngine.create(ctxOf(video));
    i.on('state', (p) => { seen.push(p.tracks ? 'tracks' : `live ${p.live}`); });
    i.on('error', (e) => seen.push(`error ${e.code}`));
    i.load('http://localhost/a.ts', { live }).then(() => seen.push('loaded'), (e: PlayerError) => seen.push(`rejected ${e.code}`));
    return { i, seen };
  }
  const http458 = () => lib.fire('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: 458 });

  it.each([true, false])('the metadata reports live=%s, then the tracks, then resolves once; a later error is one engine error', async (live) => {
    const video = new FakeVideo();
    const a = await start(video, live);
    video.fire('loadedmetadata');
    await tick();
    video.fire('loadedmetadata');
    http458();
    await tick();
    expect(a.seen).toEqual([`live ${live}`, 'tracks', 'loaded', 'error NETWORK_HTTP_STATUS']);
    await a.i.destroy();
    video.fire('loadedmetadata');
    expect([a.seen.length, video.listening]).toEqual([4, []]);
  });

  it('an error before the metadata rejects once; later metadata does nothing and destroy() leaves no listener', async () => {
    const video = new FakeVideo();
    const a = await start(video, true);
    http458();
    video.fire('loadedmetadata');
    await a.i.destroy();
    video.fire('loadedmetadata');
    await tick();
    expect([a.seen, video.listening]).toEqual([['rejected NETWORK_HTTP_STATUS'], []]);
  });

  it('destroy() before the metadata leaves no listener; the metadata of a newer load does not settle this one', async () => {
    const video = new FakeVideo();
    const a = await start(video, true);
    await a.i.destroy();
    video.fire('loadedmetadata');
    await tick();
    expect([a.seen, video.listening]).toEqual([[], []]);
  });
});

describe('html-video', () => {
  /** A load() with its settled values, and the engine events, in order. */
  async function start(video: FakeVideo, url: string, startPosition?: number) {
    const seen: string[] = [];
    const i = await htmlVideoEngine.create(ctxOf(video));
    i.on('state', (p) => { if (p.tracks) seen.push(`tracks at ${video.currentTime}`); });
    i.on('error', (e) => seen.push(`error ${e.code}`));
    i.load(url, startPosition === undefined ? {} : { startPosition }).then(() => seen.push('loaded'), (e: PlayerError) => seen.push(`rejected ${e.code}`));
    return { i, seen };
  }

  it('a load destroyed before its metadata neither seeks nor settles on the next load, and no listener stays', async () => {
    const video = new FakeVideo();
    const a = await start(video, 'http://localhost/a.mp4', 500);
    await a.i.destroy();
    const b = await start(video, 'http://localhost/b.mp4');
    video.fire('loadedmetadata');
    await tick();
    expect([video.currentTime, a.seen, b.seen]).toEqual([0, [], ['tracks at 0', 'loaded']]);
    await b.i.destroy();
    expect([video.listening, video.textTracks.listening]).toEqual([[], []]);
  });

  it('an error before the metadata rejects once; later metadata does nothing', async () => {
    const video = new FakeVideo();
    const a = await start(video, 'http://localhost/a.mp4', 500);
    video.error = { code: 3, message: 'decode' };
    video.fire('error');
    video.fire('error');
    video.fire('loadedmetadata');
    await tick();
    expect([video.currentTime, a.seen]).toEqual([0, ['rejected MEDIA_CORRUPT']]);
  });

  it('seeks, reports the tracks, then resolves; a later error is one engine error and more metadata does nothing', async () => {
    const video = new FakeVideo();
    const a = await start(video, 'http://localhost/a.mp4', 500);
    video.fire('loadedmetadata');
    await tick();
    video.currentTime = 510;
    video.fire('loadedmetadata');
    video.error = { code: 2, message: 'network' };
    video.fire('error');
    await tick();
    expect([video.currentTime, a.seen]).toEqual([510, ['tracks at 500', 'loaded', 'error NETWORK_UNREACHABLE']]);
  });

  it('native HLS timeout, then hls.js: the metadata of hls.js neither seeks nor settles the pending load', async () => {
    vi.stubGlobal('document', { createElement: () => ({ canPlayType: () => 'maybe' }) });
    vi.stubGlobal('navigator', { userAgent: 'Safari' });
    vi.stubGlobal('HTMLMediaElement', class {});
    const evaluate: EngineAdapter['evaluate'] = () => ({ verdict: 'yes', reasons: [], degraded: [], unknowns: [] });
    let loads = 0;
    const next: EngineAdapter = {
      id: 'hlsjs', kinds: ['hls'], supportsRequestFilter: true, isAvailable: () => true, evaluate,
      create: async () => ({
        load: () => { loads++; return new Promise(() => undefined); },
        on: () => () => undefined, setVolume() {}, setMuted() {}, setRate() {}, destroy: async () => undefined,
      }) as unknown as EngineInstance,
    };
    const video = new FakeVideo();
    const player = createPlayer({
      engines: [{ ...htmlVideoEngine, evaluate }, next], engineOrder: { hls: ['html-video', 'hlsjs'] }, startupTimeoutMs: 200, logLevel: 'silent',
    });
    player.attach(video as unknown as HTMLVideoElement);
    let result = 'pending';
    player.load({ url: 'http://localhost/a.m3u8' }, { startPosition: 77 }).then(() => { result = 'ok'; }, () => { result = 'rejected'; });
    await vi.waitFor(() => expect(loads).toBe(1));
    video.fire('loadedmetadata');
    await tick();
    expect([video.currentTime, result, player.getState().status]).toEqual([0, 'pending', 'loading']);
    await player.destroy();
  });
});
