// Engine adapters on one shared <video> (fake libraries, no network): an instance that was destroyed or never loaded
// must not touch the network, the video or a newer load.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeError } from '@monktv/player-core';
import type { EngineAdapter, EngineContext, EngineInstance, PlaybackReasonCode, PlayerError } from '@monktv/player-core';

const log = vi.hoisted(() => [] as string[]);
/** The library instance made last: `fire` runs the handler the engine registered for an event. */
const lib = vi.hoisted(() => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  return { config: {} as Record<string, unknown>, on(ev: string, cb: (...args: unknown[]) => void) { handlers[ev] = cb; }, fire(ev: string, ...args: unknown[]) { handlers[ev]!(...args); } };
});

vi.mock('hls.js', () => ({
  default: class {
    static Events = { ERROR: 'error', MANIFEST_PARSED: 'parsed', LEVEL_LOADED: 'level' };
    levels = [];
    audioTracks = [{ audioCodec: 'ac-3' }, {}];
    subtitleTracks = [];
    constructor(config: Record<string, unknown>) { lib.config = config; }
    on = lib.on;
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
/** What the fake Shaka player returns from load(), and its tracks (selecting one makes it the active one). */
const shaka = vi.hoisted(() => {
  type Track = { id?: number; language?: string; kind?: string; active: boolean };
  return { load: () => Promise.resolve() as Promise<void>, video: [] as Track[], audio: [] as Track[], text: [] as Track[] };
});
vi.mock('shaka-player/dist/shaka-player.compiled.js', () => ({
  default: {
    polyfill: { installAll() {} },
    net: { NetworkingEngine: { RequestType: {} } },
    Player: class {
      addEventListener = lib.on;
      load() { return shaka.load(); }
      async attach() {}
      async destroy() {}
      configure() { return true; }
      isLive() { return false; }
      getVideoTracks() { return shaka.video; }
      getAudioTracks() { return shaka.audio; }
      getTextTracks() { return shaka.text; }
      selectVideoTrack() {}
      selectTextTrack(t: object | null) { for (const x of shaka.text) x.active = x === t; }
      async addTextTrackAsync(_uri: string, language: string, kind: string) {
        const t = { id: 10 + shaka.text.length, language, kind, active: false };
        shaka.text.push(t);
        return t;
      }
    },
  },
}));

const { mappedFields } = await import('../src/engines/common');
const { htmlVideoEngine } = await import('../src/engines/html-video');
const { hlsjsEngine } = await import('../src/engines/hlsjs');
const { mpegtsEngine } = await import('../src/engines/mpegts');
const { shakaEngine } = await import('../src/engines/shaka');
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

  const URL_A = 'http://localhost/live/a';
  type Headers = Record<string, string>;
  type Filter = NonNullable<EngineContext['requestFilter']>;
  type XhrSetup = (xhr: unknown, url: string) => Promise<void>;
  /** The config hls.js gets from load() or from inspect() for the same headers and filter. */
  const configs: Array<[string, (headers?: Headers, requestFilter?: Filter) => Promise<Record<string, unknown>>]> = [
    ['load()', async (headers, requestFilter) => {
      const i = await hlsjsEngine.create(ctxOf(new FakeVideo(), requestFilter ? { requestFilter } : {}));
      void i.load(URL_A, headers ? { headers } : {});
      return lib.config;
    }],
    ['inspect()', async (headers, requestFilter) => {
      log.length = 0;
      const p = hlsjsEngine.inspect!(URL_A, 'hls', { headers, requestFilter });
      await vi.waitFor(() => expect(log).toContain(`hls.loadSource ${URL_A}`));
      lib.fire('error', 'error', { fatal: true });
      await p;
      return lib.config;
    }],
  ];
  /** What xhrSetup (or licenseXhrSetup) does to the XHR. */
  const fakeXhr = () => {
    const calls: string[] = [];
    return { calls, open: (m: string, u: string) => calls.push(`${m} ${u}`), setRequestHeader: (k: string, v: string) => calls.push(`${k}: ${v}`) };
  };
  const request = async (config: Record<string, unknown>, url: string) => {
    const xhr = fakeXhr();
    expect(await (config.xhrSetup as XhrSetup)(xhr, url)).toBeUndefined();
    return xhr.calls;
  };

  describe.each(configs)('requests of %s', (_name, configOf) => {
    it('no headers and no filter: no xhrSetup key', async () => {
      expect(Object.keys(await configOf()).filter((k) => /xhrSetup/i.test(k))).toEqual([]);
      expect(Object.keys(await configOf({})).filter((k) => /xhrSetup/i.test(k))).toEqual([]);
    });

    it('headers only: every request is opened with them, copied when the load starts', async () => {
      const headers: Headers = { Referer: 'http://p.test/', 'X-A': '1' };
      const config = await configOf(headers);
      headers['X-A'] = '2';
      expect(await request(config, 'http://localhost/1.ts')).toEqual(['GET http://localhost/1.ts', 'Referer: http://p.test/', 'X-A: 1']);
      expect('licenseXhrSetup' in config).toBe(false);
    });

    it('a filter gets the request type, in this order: loaded URL or playlist, key, subtitle, segment', async () => {
      const types: string[] = [];
      const config = await configOf(undefined, ({ url, type }) => { types.push(`${type} ${url}`); });
      const urls = [URL_A, 'http://localhost/v.m3u8?t=1', 'http://localhost/v.m3u', 'http://localhost/k.key', 'http://localhost/s.vtt#x', 'http://localhost/1.ts', `${URL_A}/`];
      for (const u of urls) expect(await request(config, u)).toEqual([]); // nothing changed: hls.js opens the request itself
      expect(types).toEqual(['manifest', 'manifest', 'manifest', 'key', 'subtitle', 'segment', 'segment'].map((t, n) => `${t} ${urls[n]}`));
    });

    it('sync and async filters patch the URL and headers; each call gets its own copy of the headers', async () => {
      const got: Headers[] = [];
      const config = await configOf({ 'X-A': '1' }, ({ url, headers }) => {
        got.push({ ...headers });
        headers['X-Leak'] = 'x';
        if (/url/.test(url)) return { url: `${url}?t=2` };
        return /async/.test(url) ? tick().then(() => ({ headers: { 'X-A': '2', 'X-B': '3' } })) : undefined;
      });
      expect(await request(config, 'http://localhost/url.ts')).toEqual(['GET http://localhost/url.ts?t=2', 'X-A: 1']);
      expect(await request(config, 'http://localhost/async.ts')).toEqual(['GET http://localhost/async.ts', 'X-A: 2', 'X-B: 3']);
      expect(await request(config, 'http://localhost/same.ts')).toEqual(['GET http://localhost/same.ts', 'X-A: 1']);
      expect(got).toEqual([{ 'X-A': '1' }, { 'X-A': '1' }, { 'X-A': '1' }]);
    });

    it('a filter that throws or rejects makes xhrSetup reject and nothing is opened', async () => {
      const config = await configOf({ 'X-A': '1' }, ({ url }) => {
        if (/sync/.test(url)) throw new Error('sync');
        return Promise.reject(new Error('later'));
      });
      const xhr = fakeXhr();
      await expect((config.xhrSetup as XhrSetup)(xhr, 'http://localhost/sync.ts')).rejects.toThrow('sync');
      await expect((config.xhrSetup as XhrSetup)(xhr, 'http://localhost/1.ts')).rejects.toThrow('later');
      expect(xhr.calls).toEqual([]);
    });
  });

  it('engineConfig.hlsjs overrides xhrSetup and licenseXhrSetup', async () => {
    const hlsjs = { xhrSetup: () => undefined, licenseXhrSetup: () => undefined, enableWorker: false };
    const i = await hlsjsEngine.create(ctxOf(new FakeVideo(), { requestFilter: () => undefined, options: { engines: [], engineConfig: { hlsjs } } }));
    void i.load(URL_A, { headers: { 'X-A': '1' }, startPosition: 7 });
    expect(lib.config).toEqual({ startPosition: 7, ...hlsjs });
  });

  it('license: POST to the patched URL with only the patched headers, and the challenge is returned', async () => {
    const seen: unknown[] = [];
    const i = await hlsjsEngine.create(ctxOf(new FakeVideo(), {
      requestFilter: (r) => { seen.push(r); return /patch/.test(r.url) ? { url: 'http://localhost/lic2', headers: { 'X-L': '1' } } : undefined; },
    }));
    void i.load(URL_A, { headers: { 'X-A': '1' } });
    const challenge = new Uint8Array([1, 2]);
    const license = lib.config.licenseXhrSetup as (xhr: unknown, url: string, ks: unknown, c: Uint8Array) => Promise<Uint8Array>;
    const a = fakeXhr(), b = fakeXhr();
    expect(await license(a, 'http://localhost/patch', null, challenge)).toBe(challenge);
    expect(await license(b, 'http://localhost/plain', null, challenge)).toBe(challenge);
    expect([a.calls, b.calls]).toEqual([['POST http://localhost/lic2', 'X-L: 1'], ['POST http://localhost/plain']]);
    expect(seen).toEqual(['patch', 'plain'].map((u) => ({ url: `http://localhost/${u}`, headers: {}, type: 'license' })));
  });

  describe('inspect()', () => {
    const parsed = (...levels: object[]) => lib.fire('parsed', 'parsed', { levels });
    const outcomes: Array<[string, (abort: AbortController) => void, unknown]> = [
      ['manifest with codecs', () => parsed({ videoCodec: 'avc1', audioCodec: 'mp4a' }, { videoCodec: 'avc1' }), { codecs: 'avc1,mp4a,ac-3' }],
      ['fatal error after a non-fatal one', () => { lib.fire('error', 'error', { fatal: false }); lib.fire('error', 'error', { fatal: true }); }, null],
      ['abort during it', (abort) => abort.abort(), null],
    ];
    afterEach(() => { vi.useRealTimers(); });

    it.each(outcomes)('%s: one result, no timer left, hls.js destroyed once', async (_name, act, result) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const abort = new AbortController();
      const p = hlsjsEngine.inspect!(URL_A, 'hls', { signal: abort.signal });
      await vi.waitFor(() => expect(log).toContain(`hls.loadSource ${URL_A}`));
      expect([lib.config.autoStartLoad, vi.getTimerCount()]).toEqual([false, 1]);
      act(abort);
      expect(await p).toEqual(result);
      expect([log, vi.getTimerCount()]).toEqual([[`hls.loadSource ${URL_A}`, 'hls.destroy'], 0]);
    });

    it('already aborted: null without a request', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const p = hlsjsEngine.inspect!(URL_A, 'hls', { signal: AbortSignal.abort() });
      expect(await p).toBeNull();
      expect([log, vi.getTimerCount()]).toEqual([['hls.destroy'], 0]);
    });

    it('timeout: null; later events change nothing', async () => {
      expect(await hlsjsEngine.inspect!(URL_A, 'hls', { timeoutMs: 5 })).toBeNull();
      parsed({ videoCodec: 'avc1' });
      lib.fire('error', 'error', { fatal: true });
      await tick();
      expect(log).toEqual([`hls.loadSource ${URL_A}`, 'hls.destroy']);
    });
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

describe('WebVTT sidecars on the shared video', () => {
  class FakeTrack extends Target {
    track = { mode: 'disabled', cues: [] };
    constructor(private list: FakeTrack[]) { super(); }
    remove() { const i = this.list.indexOf(this); if (i >= 0) this.list.splice(i, 1); }
    fire(type: string) { this.dispatchEvent(new Event(type)); }
  }
  async function setup() {
    const list: FakeTrack[] = [], revoked: string[] = [];
    const video = Object.assign(new FakeVideo(), { appendChild: (el: FakeTrack) => { list.push(el); } });
    vi.stubGlobal('document', { createElement: () => new FakeTrack(list) });
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:1', revokeObjectURL: (u: string) => { revoked.push(u); } }));
    const i = await htmlVideoEngine.create(ctxOf(video));
    const selections: unknown[] = [];
    i.on('state', (p) => { if (p.selection) selections.push(p.selection.text); });
    const add = () => {
      const r = { value: 'pending' };
      i.addSubtitle!({ content: 'WEBVTT', format: 'vtt', default: true }).then((t) => { r.value = t.id; }, (e: PlayerError) => { r.value = e.code; });
      return r;
    };
    return { i, list, revoked, selections, add };
  }

  it('destroy() while it loads removes the <track> at once, frees its blob and rejects; its load event changes nothing', async () => {
    const { i, list, revoked, selections, add } = await setup();
    const r = add();
    const el = list[0]!;
    await i.destroy();
    expect([list.length, revoked]).toEqual([0, ['blob:1']]);
    el.fire('load');
    await tick();
    expect([r.value, el.track.mode, selections, i.getTracks().text]).toEqual(['ABORTED', 'disabled', [], []]);
  });

  it('destroy() in the same tick as its load event, and addSubtitle() after destroy(): nothing stays', async () => {
    const { i, list, revoked, selections, add } = await setup();
    const r = add();
    list[0]!.fire('load');
    const destroyed = i.destroy();
    await destroyed;
    await tick();
    expect([r.value, list.length, selections]).toEqual(['ABORTED', 0, []]);
    const late = add();
    await tick();
    expect([late.value, list.length, revoked]).toEqual(['ABORTED', 0, ['blob:1']]);
  });

  it('a failed one is removed; a loaded one stays until destroy()', async () => {
    const { i, list, revoked, selections, add } = await setup();
    const bad = add();
    list[0]!.fire('error');
    await tick();
    expect([bad.value, list.length, revoked]).toEqual(['UNSUPPORTED_SUBTITLE_FORMAT', 0, ['blob:1']]);
    const good = add();
    const el = list[0]!;
    el.fire('load');
    await tick();
    expect([good.value, list.length, selections, el.track.mode]).toEqual(['sidecar:0', 1, ['sidecar:0'], 'showing']);
    await i.destroy();
    expect([list.length, el.track.mode, revoked]).toEqual([0, 'disabled', ['blob:1', 'blob:1']]);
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

describe('Shaka', () => {
  it('selection: auto and manual quality, the active audio, the active text from the manifest or addTextTrackAsync', async () => {
    Object.assign(shaka, {
      video: [{ active: true }, { active: false }], audio: [{ language: 'it', active: false }, { language: 'en', active: true }],
      text: [{ id: 1, language: 'it', active: false }, { id: 2, language: 'en', active: false }],
    });
    const seen: unknown[] = [];
    const i = await shakaEngine.create(ctxOf(new FakeVideo()));
    i.on('state', (p) => { if (p.selection) seen.push(p.selection); });
    const selected = () => seen.splice(0);

    i.selectText(null); // before load(): no Shaka player yet
    expect(selected()).toStrictEqual([{ video: 'auto', audio: null, text: null }]);
    await i.load('http://localhost/a.mpd', {});
    for (const ev of ['trackschanged', 'variantchanged', 'adaptation', 'textchanged']) lib.fire(ev);
    expect(selected()).toStrictEqual(Array(4).fill({ video: 'auto', audio: 'A1', text: null }));

    i.selectText('T2');
    i.selectQuality('V1');
    expect(selected()).toStrictEqual([{ video: 'auto', audio: 'A1', text: 'T2' }, { video: 'V1', audio: 'A1', text: 'T2' }]);

    const sub = await i.addSubtitle!({ url: 'http://localhost/a.srt', format: 'srt', language: 'fr' });
    expect(sub).toMatchObject({ id: 'T12', origin: 'sidecar' });
    lib.fire('textchanged');
    i.selectText('T12');
    shaka.audio[1]!.active = false;
    i.selectQuality('auto');
    i.selectText(null);
    expect(selected()).toStrictEqual([
      { video: 'V1', audio: 'A1', text: 'T2' }, { video: 'V1', audio: 'A1', text: 'T12' },
      { video: 'auto', audio: null, text: 'T12' }, { video: 'auto', audio: null, text: null },
    ]);
    await i.destroy();
    Object.assign(shaka, { video: [], audio: [], text: [] });
  });
});

it('mappedFields: status 0 is kept, unset params and retryAfterMs add no key, scope and native are passed on', () => {
  const m = { code: 'NETWORK_CORS', confidence: 'likely', message: 'm' } as const;
  const native = { code: 1, message: 'n' };
  expect(mappedFields({ ...m, httpStatus: 0, scope: 'network' }, native)).toStrictEqual({ message: 'm', confidence: 'likely', scope: 'network', native, params: { httpStatus: 0 } });
  expect(mappedFields({ ...m, retryAfterMs: 0 }, native)).toStrictEqual({ message: 'm', confidence: 'likely', scope: undefined, native, retryAfterMs: 0 });
});

describe('the whole error of an engine', () => {
  /** As player.ts: the engine id first, then what the engine passes. */
  const at = { phase: 'playback', everPlayed: true, position: 3 } as const;
  async function start(engine: EngineAdapter) {
    const seen: unknown[] = [];
    const i = await engine.create(ctxOf(new FakeVideo(), { makeError: (code, p = {}) => makeError(code, { engine: engine.id, ...p, ...at }) }));
    i.on('error', (e) => seen.push(['error', e]));
    i.on('warning', (e) => seen.push(['warning', e]));
    return { i, seen, load: (live = false) => i.load('http://localhost/a', { live }).then(() => seen.push(['loaded']), (e: unknown) => seen.push(['rejected', e])) };
  }
  const error = (code: PlaybackReasonCode, p: Partial<PlayerError>) => makeError(code, { evidence: 'engine', fatal: true, ...p, ...at });
  const codeOf = { 403: 'NETWORK_FORBIDDEN', 429: 'NETWORK_RATE_LIMITED', 458: 'NETWORK_HTTP_STATUS', 509: 'NETWORK_HTTP_STATUS' } as const;
  const textOf = { 403: 'HTTP 403 Forbidden (token expired, geo-blocked or connection limit reached)', 429: 'HTTP 429 Too Many Requests', 458: 'HTTP 458', 509: 'HTTP 509' } as const;
  const unreachable = 'request failed with status 0 (server unreachable, connection reset or blocked)';
  const statuses = [403, 429, 458, 509] as const;

  const hlsHttp = (code: number, isFatal = true) => lib.fire('error', 'error', {
    details: 'fragLoadError', type: 'networkError', fatal: isFatal, url: 'http://localhost/1.ts', response: { code }, networkDetails: { getResponseHeader: () => '7' },
  });

  it.each(statuses)('hls.js HTTP %s: before the manifest, after it, and as a warning', async (status) => {
    const want = (isFatal = true) => error(codeOf[status], {
      engine: 'hlsjs', message: `hls.js: ${textOf[status]} (fragLoadError)`, confidence: 'certain', scope: 'network', fatal: isFatal,
      native: { code: 'fragLoadError', message: 'networkError' }, params: { httpStatus: status }, ...(status === 429 ? { retryAfterMs: 7000 } : {}),
    });
    const a = await start(hlsjsEngine);
    void a.load();
    hlsHttp(status, false);
    hlsHttp(status);
    await tick();
    expect(a.seen).toStrictEqual([['warning', want(false)], ['rejected', want()]]);
    const b = await start(hlsjsEngine);
    void b.load();
    lib.fire('parsed');
    await tick();
    hlsHttp(status);
    hlsHttp(status, false);
    expect(b.seen).toStrictEqual([['loaded'], ['error', want()], ['warning', want(false)]]);
  });

  it('hls.js: status 0 is kept; an error without a status has no params and no retryAfterMs', async () => {
    const a = await start(hlsjsEngine);
    void a.load();
    lib.fire('parsed');
    await tick();
    hlsHttp(0);
    lib.fire('error', 'error', { details: 'bufferStalledError', type: 'mediaError', fatal: false });
    expect(a.seen).toStrictEqual([
      ['loaded'],
      ['error', error('NETWORK_UNREACHABLE', {
        engine: 'hlsjs', message: `hls.js: ${unreachable} (fragLoadError)`, confidence: 'likely', scope: 'network',
        native: { code: 'fragLoadError', message: 'networkError' }, params: { httpStatus: 0 },
      })],
      ['warning', error('MEDIA_CORRUPT', {
        engine: 'hlsjs', message: 'hls.js: media error (bufferStalledError)', confidence: 'likely', scope: undefined, fatal: false,
        native: { code: 'bufferStalledError', message: 'mediaError' },
      })],
    ]);
  });

  it.each(statuses)('mpegts.js HTTP %s: before the metadata and after it', async (status) => {
    const want = error(codeOf[status], {
      engine: 'mpegts', message: `mpegts.js: ${textOf[status]} (HttpStatusCodeInvalid)`, confidence: 'certain', scope: 'network',
      native: { code: 'HttpStatusCodeInvalid', message: 'NetworkError' }, params: { httpStatus: status },
    });
    const http = () => lib.fire('error', 'NetworkError', 'HttpStatusCodeInvalid', { code: status });
    const a = await start(mpegtsEngine);
    void a.load();
    http();
    http();
    await tick();
    // The second one is reported first: the rejection of load() is a promise.
    expect(a.seen).toStrictEqual([['error', want], ['rejected', want]]);
  });

  it('mpegts.js: a fetch exception keeps status 0, a format error has no params, and a closed live stream is an error', async () => {
    const a = await start(mpegtsEngine);
    void a.load(true);
    lib.fire('error', 'NetworkError', 'Exception', { code: -1, msg: 'm' });
    lib.fire('error', 'MediaError', 'CodecUnsupported');
    lib.fire('complete');
    await tick();
    expect(a.seen).toStrictEqual([
      ['error', error('UNSUPPORTED_CODEC', {
        engine: 'mpegts', message: 'mpegts.js: CodecUnsupported; mpegts.js passes H.264/H.265/AV1 + AAC/Opus/AC-3/E-AC-3/MP3 to MSE only', confidence: 'certain', scope: 'video',
        native: { code: 'CodecUnsupported', message: 'MediaError' },
      })],
      ['error', error('NETWORK_UNREACHABLE', {
        engine: 'mpegts', message: 'mpegts.js: the live stream connection closed (LOADING_COMPLETE on a live source)', confidence: 'likely', scope: 'network',
      })],
      ['rejected', error('NETWORK_UNREACHABLE', {
        engine: 'mpegts', message: `mpegts.js: ${unreachable} (Exception: m)`, confidence: 'likely', scope: 'network',
        native: { code: 'Exception', message: 'NetworkError' }, params: { httpStatus: 0 },
      })],
    ]);
  });

  it.each([...statuses, 0] as const)('Shaka HTTP %s: from load(), as a fatal event and as a warning', async (status) => {
    const want = (isFatal = true) => error(status ? codeOf[status] : 'NETWORK_UNREACHABLE', {
      engine: 'shaka', message: `Shaka: ${status ? textOf[status] : unreachable} (Shaka error 1001 BAD_HTTP_STATUS)`, confidence: status ? 'certain' : 'likely', scope: 'network', fatal: isFatal,
      native: { code: 1001, message: 'category 1' }, params: { httpStatus: status }, ...(status === 429 ? { retryAfterMs: 7000 } : {}),
    });
    const http = (severity: number) => ({ severity, category: 1, code: 1001, data: ['http://localhost/1.mp4', status, '', { 'retry-after': '7' }] });
    const a = await start(shakaEngine);
    shaka.load = () => Promise.reject(http(1));
    await a.load();
    shaka.load = () => Promise.resolve();
    lib.fire('error', { detail: http(2) });
    lib.fire('error', { detail: http(1) });
    lib.fire('error', { detail: { severity: 1, category: 2, code: 2000 } });
    expect(a.seen).toStrictEqual([
      ['rejected', want()], ['error', want()], ['warning', want(false)],
      ['warning', error('MANIFEST_PARSE', {
        engine: 'shaka', message: 'Shaka: text parsing error (Shaka error 2000)', confidence: 'certain', scope: undefined, fatal: false,
        native: { code: 2000, message: 'category 2' },
      })],
    ]);
  });
});
