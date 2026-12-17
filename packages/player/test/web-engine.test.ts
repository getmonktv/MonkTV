import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Format } from '../src/types';
import type { AddOn, Extra } from '../src/web/engine';
import { liveConfig } from '../src/web/mse';
import { extra as webos } from '../src/web/webos';

const device = vi.hoisted(() => ({ isTV: false }));
vi.mock('@monktv/platform', () => ({ platform: device }));

/** A fresh copy of the engine module on a <video> that claims `claims`. */
async function load(claims: string[], isTV: boolean) {
  device.isTV = isTV;
  vi.stubGlobal('document', {
    createElement: () => ({ canPlayType: (t: string) => (claims.includes(t) ? 'maybe' : '') }),
  });
  vi.resetModules();
  return import('../src/web/engine');
}

/** A fake <video>: what the engine sets and calls on it. */
function fakeVideo() {
  const calls: string[] = [];
  const v = Object.assign(new EventTarget(), {
    textTracks: Object.assign(new EventTarget(), { length: 0 }),
    error: null as { code: number; message: string } | null,
    preload: '',
    playbackRate: 1,
    volume: 1,
    duration: 120,
    readyState: 1,
    networkState: 2,
    calls,
    removeAttribute: (a: string) => calls.push(`remove ${a}`),
    /** As the load algorithm: the fetch dropped, nothing held. */
    load: (() => {
      calls.push('load');
      v.readyState = 0;
      v.networkState = 3;
    }) as (() => void) | undefined,
    play: () => Promise.resolve(),
  });
  /** Setting a source runs the load algorithm; `src = ""` (VIDAA's release) leaves no source, unless `stuck`. */
  let stuck = false;
  return Object.defineProperty(Object.assign(v, { stick: (on: boolean) => (stuck = on) }), 'src', {
    set(u: string) {
      calls.push(`src=${u}`);
      if (u === '' && !stuck) {
        v.readyState = 0;
        v.networkState = 3;
      }
    },
  });
}

/** An add-on that says it takes HLS and TS and records what it was asked. */
function fakeAddOn() {
  const loaded: Format[] = [];
  const addOn: AddOn = {
    takes: (f) => f === 'hls' || f === 'ts',
    load(stream) {
      loaded.push(stream.format);
      return Promise.resolve(() => ({
        range: () => ({ back: 0, ahead: 0 }),
        teardown: () => loaded.push(stream.format),
        seek: () => undefined,
        audio: () => undefined,
        text: () => undefined,
      }));
    },
  };
  return { addOn, loaded };
}

/** An engine on a fake <video>; `open` opens a URL of a format, then fails it before any data (by default code 4 with
 *  no message, as Chromium gives for a stream from another origin). */
function setup({ createWebEngine }: Awaited<ReturnType<typeof load>>, extra?: Extra) {
  const v = fakeVideo();
  const engine = createWebEngine(extra);
  engine.attach(v as unknown as HTMLVideoElement);
  const open = async (format: Format, error = { code: 4, message: '' }) => {
    const opened = engine.open(
      { url: 'http://example.com/file', format, live: false },
      new AbortController().signal,
      () => undefined,
    );
    await new Promise((r) => setTimeout(r));
    v.error = error;
    v.dispatchEvent(new Event('error'));
    return opened.then(
      () => 'opened',
      (e: { reason: string }) => e.reason,
    );
  };
  return { engine, v, open };
}

afterEach(() => {
  device.isTV = false;
  vi.unstubAllGlobals();
});

describe('web engine: Matroska', () => {
  it('a TV that answers nothing for it tries it; a browser that answers nothing does not', async () => {
    expect(setup(await load([], false)).engine.support('mkv')).toBe('no');
    const tv = setup(await load([], true)).engine;
    expect(tv.support('mkv')).toBe('maybe');
    expect(tv.support('mp4')).toBe('no');
  });

  it('a TV that could not open it says unsupported (the next candidate), a claimed format unknown', async () => {
    const { open } = setup(await load(['video/mp4'], true));
    expect(await open('mkv')).toBe('unsupported');
    expect(await open('mp4')).toBe('unknown');
  });
});

describe('web engine: why <video> failed before any data', () => {
  // It hides the HTTP status: only what the element itself says is claimed (measured in Chromium 151, 17 Dec 2026).
  it.each([
    // Decoding failed: the device cannot play this format.
    [{ code: 3, message: 'PIPELINE_ERROR_DECODE' }, 'unsupported'],
    [{ code: 4, message: 'DEMUXER_ERROR_NO_SUPPORTED_STREAMS' }, 'unsupported'],
    [{ code: 4, message: 'video codec not supported' }, 'unsupported'],
    // The connection failed.
    [{ code: 2, message: '' }, 'network'],
    // A 403 or 458, no answer, a page instead of a video or a format it cannot read, all alike: never "refused",
    // which would say the account is in use, nor "unsupported", which would open the next candidate.
    [{ code: 4, message: '' }, 'unknown'],
    [{ code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' }, 'unknown'],
    [{ code: 4, message: 'PipelineStatus::DEMUXER_ERROR_COULD_NOT_PARSE' }, 'unknown'],
  ])('%j → %s', async (error, reason) => {
    const { open } = setup(await load([], true), webos);
    expect(await open('hls', error)).toBe(reason);
  });
});

describe('web engine: who plays a stream, chosen before opening', () => {
  it('webOS: HLS and TS go to its own <video> by URL, no add-on is asked, speed is hidden', async () => {
    const { engine, v, open } = setup(await load([], true), webos);
    expect(engine.support('hls')).toBe('yes');
    expect(engine.support('ts')).toBe('yes');
    expect(engine.controls.speed).toBe(false);
    expect(await open('ts')).toBe('unknown'); // a claimed format failing before data
    expect(await open('hls')).toBe('unknown');
    expect(v.calls.filter((c) => c.startsWith('src='))).toEqual([
      'src=http://example.com/file',
      'src=http://example.com/file',
    ]);
  });

  it('the web: the add-on plays HLS and TS where it takes them; <video> plays HLS only where nothing else can', async () => {
    const m = await load(['application/vnd.apple.mpegurl'], false);
    const { addOn, loaded } = fakeAddOn();
    const { engine, v } = setup(m, { pipeline: [], addOn });
    expect(engine.controls.speed).toBe(true);
    for (const format of ['hls', 'ts'] as const)
      void engine.open({ url: 'http://example.com/file', format, live: true }, new AbortController().signal, () => 0);
    await new Promise((r) => setTimeout(r, 10));
    expect(loaded).toEqual(['hls', 'ts']);
    expect(v.calls.some((c) => c.startsWith('src='))).toBe(false);
    // No add-on (no MSE): Safari's own HLS, and no TS.
    const bare = setup(m, { pipeline: [] }).engine;
    expect(bare.support('hls')).toBe('yes');
    expect(bare.support('ts')).toBe('no');
    expect(setup(await load([], false), { pipeline: [] }).engine.support('hls')).toBe('no');
  });

  it('VIDAA: TS goes to its own <video> when it says it plays video/mp2t, else to the add-on', async () => {
    const own = fakeAddOn();
    const yes = setup(await load(['video/mp2t'], true), { pipeline: ['ts'], addOn: own.addOn });
    expect(await yes.open('ts')).toBe('unknown');
    expect(own.loaded).toEqual([]);
    expect(yes.v.calls).toContain('src=http://example.com/file');
    const other = fakeAddOn();
    const no = setup(await load([], true), { pipeline: ['ts'], addOn: other.addOn });
    void no.engine.open(
      { url: 'http://example.com/file', format: 'ts', live: true },
      new AbortController().signal,
      () => 0,
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(other.loaded[0]).toBe('ts');
    expect(no.v.calls.some((c) => c.startsWith('src='))).toBe(false);
  });

  it("VIDAA's build: TS to its own player only where its <video> says video/mp2t, HLS always to the add-on", async () => {
    const { extra } = await import('../src/web/vidaa');
    expect(extra.pipeline).toEqual(['ts']);
    expect(extra.addOn).toBeDefined();
  });

  it('a stop drops the source and runs the load algorithm, which aborts the fetch', async () => {
    const { v, open } = setup(await load([], true), webos);
    await open('ts');
    expect(v.calls.slice(-2)).toEqual(['remove src', 'load']);
  });
});

describe('web engine: close confirmed by the element, duration without durationchange', () => {
  /** Opens a film on the fake <video> and lets it load its metadata. */
  async function opened(extra: Extra = webos) {
    const s = setup(await load(['video/mp4'], true), extra);
    const states: unknown[] = [];
    const p = s.engine.open(
      { url: 'http://example.com/film.mp4', format: 'mp4', live: false },
      new AbortController().signal,
      (e) => states.push(e),
    );
    await new Promise((r) => setTimeout(r));
    s.v.dispatchEvent(new Event('loadedmetadata'));
    await p;
    return { ...s, states };
  }

  it('sends the duration at loadedmetadata (VIDAA fires no durationchange)', async () => {
    const { states } = await opened();
    expect(states).toContainEqual({ type: 'state', patch: { duration: 120 } });
  });

  it('confirms a close once the element holds nothing and loads nothing', async () => {
    const { engine } = await opened();
    expect(await engine.close()).toBe(true);
  });

  it("where load() does nothing, releases with an empty source (VIDAA's own recipe) and confirms", async () => {
    const { engine, v } = await opened();
    v.load = () => v.calls.push('load');
    expect(await engine.close()).toBe(true);
    expect(v.calls.slice(-4)).toEqual(['remove src', 'load', 'src=', 'load']);
  });

  it("without load(), sets an empty source (VIDAA's own recipe)", async () => {
    const { engine, v } = await opened();
    v.load = undefined;
    expect(await engine.close()).toBe(true);
    expect(v.calls.slice(-2)).toEqual(['remove src', 'src=']);
  });

  it('does not confirm a close while the element still says it is loading, at every close, until it lets go', async () => {
    const { engine, v } = await opened();
    v.load = () => v.calls.push('load');
    v.stick(true);
    expect(await engine.close()).toBe(false);
    expect(await engine.close()).toBe(false); // asked again, never taken as closed
    v.networkState = 1;
    v.readyState = 0;
    expect(await engine.close()).toBe(true);
    expect(await engine.close()).toBe(true);
  });

  it('stops the stream even when its <video> was detached, and asks that element', async () => {
    const { engine, v } = await opened();
    engine.attach(null);
    expect(await engine.close()).toBe(true);
    expect(v.calls.slice(-2)).toEqual(['remove src', 'load']);
  });
});

// mpegts.js cannot run in Node (it needs MSE): its seam is checked in its own source, as hls.js's is in gate.test.ts.
const root = dirname(createRequire(import.meta.url).resolve('mpegts.js/package.json'));
const src = (f: string) => readFileSync(join(root, 'src', f), 'utf8');

describe('mpegts.js', () => {
  it('still keeps the config its live sync reads at each timeupdate where liveConfig finds it (recheck after every update)', () => {
    expect(src('player/mse-player.ts')).toMatch(/_player_engine/);
    expect(src('player/player-engine-main-thread.ts')).toMatch(/new LiveLatencySynchronizer\(\s*this\._config/);
    expect(src('player/live-latency-synchronizer.ts')).toMatch(/_onMediaTimeUpdate[\s\S]*this\._config\.liveSync/);
    const cfg = { liveSync: true };
    expect(liveConfig({ _player_engine: { _config: cfg } })).toBe(cfg);
    expect(liveConfig({})).toBeUndefined();
  });
});
