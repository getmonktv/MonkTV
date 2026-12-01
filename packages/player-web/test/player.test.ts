// WebPlayer ordering with fake engines that count open streams and can close slowly: the newest call wins and a
// superseded load, stop or error never touches the state of a newer one (ARVIO #849, close before open).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluate, evaluateFormat, makeError, probeRequests } from '@monktv/player-core';
import type {
  CanPlayOptions, EngineAdapter, EngineContext, EngineEvents, EngineInstance, Player, PlayerError, PlayerOptions, PlayerSource, SessionEndReason, Tracks,
} from '@monktv/player-core';
import { caps } from '@monktv/player-core/caps/web';
import { createPlayer } from '../src/player';
import { probeCapabilities } from '../src/probe';

class FakeVideo extends EventTarget {
  currentTime = 0; duration = 100; volume = 1; muted = false; playbackRate = 1; paused = true; ended = false; loop = false;
  buffered = { length: 0 }; seekable = { length: 0 };
  frame: () => void = () => undefined;
  canPlayType() { return ''; }
  requestVideoFrameCallback(cb: () => void) { this.frame = cb; return 1; }
  fire(type: string) { this.dispatchEvent(new Event(type)); }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('location', { href: 'http://localhost/', origin: 'http://localhost', protocol: 'http:' });
  vi.stubGlobal('document', { createElement: () => new FakeVideo() });
  vi.stubGlobal('navigator', { userAgent: 'Chrome/120' });
  vi.stubGlobal('MediaSource', class { static isTypeSupported() { return true; } });
  vi.stubGlobal('HTMLMediaElement', class {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Runs the timers due in `ms` and every microtask they start. */
const run = (ms = 500) => vi.advanceTimersByTimeAsync(ms);

interface FakeInstance {
  url: string; loads: number; destroys: number; plays: number; subtitles: number;
  ctx: EngineContext; loadOptions: unknown;
  /** setVolume/setMuted/setRate and selectAudio/selectText calls, in order. */
  calls: string[];
  fail(err: PlayerError): void; state(patch: EngineEvents['state']): void;
}
interface FakeEngine extends EngineAdapter { open: Set<FakeInstance>; maxOpen: number; instances: FakeInstance[]; urls(): string[] }

function fakeEngine(o: { id?: EngineAdapter['id']; createMs?: number; destroyMs?: number; load?: () => Promise<void>; tracks?: Tracks; subtitle?: (url: string) => Promise<void> } = {}): FakeEngine {
  const open = new Set<FakeInstance>();
  const engine: FakeEngine = {
    id: o.id ?? 'html-video', kinds: ['progressive', 'hls'], supportsRequestFilter: true, isAvailable: () => true,
    evaluate: () => ({ verdict: 'yes', reasons: [], degraded: [], unknowns: [] }),
    open, maxOpen: 0, instances: [], urls: () => Array.from(open, (i) => i.url),
    async create(ctx: EngineContext): Promise<EngineInstance> {
      if (o.createMs) await sleep(o.createMs);
      const on: { [E in keyof EngineEvents]?: (p: EngineEvents[E]) => void } = {};
      const me: FakeInstance = {
        url: '', loads: 0, destroys: 0, plays: 0, subtitles: 0, ctx, loadOptions: undefined, calls: [], fail: (err) => on.error?.(err), state: (patch) => on.state?.(patch),
      };
      engine.instances.push(me);
      return {
        on(e, cb) { (on as Record<string, unknown>)[e] = cb; return () => undefined; },
        async load(url, options) {
          me.url = url; me.loads++; me.loadOptions = options;
          open.add(me);
          engine.maxOpen = Math.max(engine.maxOpen, open.size);
          await o.load?.();
        },
        async destroy() {
          me.destroys++;
          if (o.destroyMs) await sleep(o.destroyMs);
          open.delete(me);
        },
        play: async () => { me.plays++; },
        addSubtitle: async () => { me.subtitles++; await o.subtitle?.(me.url); return { id: 's', origin: 'sidecar', format: 'vtt', supported: true }; },
        pause() {}, seek() {},
        setRate(v) { me.calls.push(`rate ${v}`); }, setVolume(v) { me.calls.push(`volume ${v}`); }, setMuted(v) { me.calls.push(`muted ${v}`); },
        selectAudio(id) { me.calls.push(`audio ${id}`); }, selectText(id) { me.calls.push(`text ${id}`); }, selectQuality() {},
        getTracks: () => o.tracks ?? { video: [], audio: [], text: me.subtitles ? [{ id: me.url, origin: 'sidecar', format: 'vtt', supported: true }] : [] }, getStats: () => ({}),
      };
    },
  };
  return engine;
}

function setup(engines: FakeEngine | EngineAdapter[], options: Partial<PlayerOptions> = {}) {
  const player = createPlayer({ engines: Array.isArray(engines) ? engines : [engines], logLevel: 'silent', ...options });
  const video = new FakeVideo();
  player.attach(video as unknown as HTMLVideoElement);
  const ends: SessionEndReason[] = [];
  const errors: string[] = [];
  player.on('sessionEnd', (e) => ends.push(e.reason));
  player.on('error', (e) => errors.push(e.code));
  return { player, video, ends, errors };
}

const src = (name: string, extra: Partial<PlayerSource> = {}): PlayerSource => ({ url: `http://localhost/${name}.mp4`, ...extra });
const urlOf = (player: Player) => player.getState().source?.url;
const fatal = (code: string, category: string) => ({ code, category, message: code, fatal: true, recovery: 'none' }) as unknown as PlayerError;
/** 'pending' until the promise settles, then 'ok' or the error code. */
function outcome(p: Promise<unknown>): { value: string } {
  const r = { value: 'pending' };
  p.then(() => { r.value = 'ok'; }, (e: PlayerError) => { r.value = e.code; });
  return r;
}
async function loaded(player: Player, source: PlayerSource, signal?: AbortSignal): Promise<void> {
  const r = outcome(player.load(source, signal ? { signal } : {}));
  await run(50);
  expect(r.value).toBe('ok');
}

describe('newest call wins', () => {
  for (const destroyMs of [0, 5, 30]) for (const n of [2, 20]) {
    it(`${n} loads in one tick, engine close ${destroyMs} ms: the last one plays, the others reject ABORTED`, async () => {
      const engine = fakeEngine({ destroyMs });
      const { player, errors } = setup(engine);
      await loaded(player, src('a'));
      const results = Array.from({ length: n }, (_, i) => outcome(player.load(src(`l${i}`))));
      await run();
      expect(results.map((r) => r.value)).toEqual([...Array<string>(n - 1).fill('ABORTED'), 'ok']);
      expect([urlOf(player), player.getState().status]).toEqual([src(`l${n - 1}`).url, 'ready']);
      expect(engine.urls()).toEqual([src(`l${n - 1}`).url]);
      expect(errors).toEqual([]);
    });
  }

  for (const destroyMs of [0, 30]) {
    it(`stop() then load(b) in one tick, engine close ${destroyMs} ms: b is not reset to idle`, async () => {
      const { player } = setup(fakeEngine({ destroyMs }));
      await loaded(player, src('a'));
      const stop = outcome(player.stop());
      const b = outcome(player.load(src('b')));
      await run();
      expect([stop.value, b.value]).toEqual(['ok', 'ok']);
      expect([urlOf(player), player.getState().status, player.getState().engine]).toEqual([src('b').url, 'ready', 'html-video']);
    });
  }

  it('destroy() during the preflight of a load opens nothing', async () => {
    const engine = fakeEngine();
    const { player } = setup(engine);
    const a = outcome(player.load(src('a')));
    const destroyed = outcome(player.destroy());
    await run();
    expect([a.value, destroyed.value, player.getState().status]).toEqual(['ABORTED', 'ok', 'destroyed']);
    expect(engine.instances).toEqual([]);
  });

  it('load() during a slow destroy() opens nothing', async () => {
    const engine = fakeEngine({ destroyMs: 30 });
    const { player } = setup(engine);
    await loaded(player, src('a'));
    const destroyed = outcome(player.destroy());
    await run(1);
    const b = outcome(player.load(src('b')));
    await run();
    expect([b.value, destroyed.value, player.getState().status]).toEqual(['ABORTED', 'ok', 'destroyed']);
    expect([engine.instances.length, engine.open.size]).toEqual([1, 0]);
  });

  it('a slow error teardown does not put its error on the next load or after stop()', async () => {
    for (const next of ['load', 'stop'] as const) {
      const engine = fakeEngine({ destroyMs: 30, load: () => new Promise(() => undefined) });
      const { player, errors, ends } = setup(engine);
      const a = outcome(player.load(src('a')));
      await run(1);
      engine.instances[0]!.fail(fatal('MEDIA_CORRUPT', 'media'));
      if (next === 'load') void player.load(src('b')).catch(() => undefined); else void player.stop();
      await run(100);
      expect(errors).toEqual([]);
      expect([player.getState().error, player.getState().status]).toEqual([null, next === 'load' ? 'loading' : 'idle']);
      // The session that failed still ends: its load() rejects with the error, sessionEnd comes once.
      expect([a.value, ends]).toEqual(['MEDIA_CORRUPT', ['error']]);
    }
  });
});

describe('every close is waited for', () => {
  for (const destroyMs of [0, 5, 30]) for (const n of [2, 20]) for (const gapMs of [0, 10]) {
    it(`${n} loads ${gapMs} ms apart, engine close ${destroyMs} ms: never more than one open stream`, async () => {
      const engine = fakeEngine({ destroyMs });
      const { player } = setup(engine);
      await loaded(player, src('a'));
      const results: Array<{ value: string }> = [];
      for (let i = 0; i < n; i++) {
        results.push(outcome(player.load(src(`l${i}`))));
        if (gapMs) await run(gapMs);
      }
      await run();
      expect(engine.maxOpen).toBe(1);
      expect(engine.urls()).toEqual([src(`l${n - 1}`).url]);
      expect(results[n - 1]!.value).toBe('ok');
      expect(results.map((r) => r.value)).not.toContain('pending');
      const stop = outcome(player.stop());
      await run(50);
      expect([stop.value, engine.open.size, engine.instances.every((i) => i.destroys === 1)]).toEqual(['ok', 0, true]);
    });
  }

  for (const next of ['stop', 'load', 'destroy'] as const) {
    it(`an engine that played to its end stays until ${next}(), which closes it once and waits`, async () => {
      const engine = fakeEngine({ destroyMs: 30 });
      const { player, video, ends } = setup(engine);
      await loaded(player, src('a'));
      video.ended = true;
      video.fire('ended');
      await run(1000);
      // The last frame stays on screen: nothing is destroyed yet.
      expect([ends, engine.instances[0]!.destroys, player.getState().status]).toEqual([['ended'], 0, 'ended']);
      const done = outcome(next === 'load' ? player.load(src('b')) : player[next]());
      await run(29);
      expect([done.value, engine.instances.length, engine.instances[0]!.destroys, engine.open.size]).toEqual(['pending', 1, 1, 1]);
      await run();
      expect([done.value, engine.maxOpen, engine.instances[0]!.destroys, ends]).toEqual(['ok', 1, 1, ['ended']]);
      expect(engine.urls()).toEqual(next === 'load' ? [src('b').url] : []);
      void player.destroy();
      await run();
      expect([engine.open.size, engine.instances[0]!.destroys]).toEqual([0, 1]);
    });
  }

  it('abort closes the engine at once; stop() and the next load() wait for that close', async () => {
    for (const next of ['stop', 'load'] as const) {
      const engine = fakeEngine({ destroyMs: 30 });
      const { player, ends } = setup(engine);
      const ac = new AbortController();
      await loaded(player, src('a'), ac.signal);
      ac.abort();
      expect(engine.instances[0]!.destroys).toBe(1); // synchronous: mpegts.js aborts its fetch there
      const done = outcome(next === 'stop' ? player.stop() : player.load(src('b')));
      await run(29);
      expect([done.value, engine.urls()]).toEqual(['pending', [src('a').url]]);
      await run();
      expect([done.value, engine.maxOpen, ends]).toEqual(['ok', 1, ['stopped']]);
      expect(engine.urls()).toEqual(next === 'load' ? [src('b').url] : []);
    }
  });

  it('stop() and the next load() wait for an engine that failed and is still closing', async () => {
    for (const next of ['stop', 'load'] as const) {
      const engine = fakeEngine({ destroyMs: 30 });
      const { player, errors } = setup(engine);
      await loaded(player, src('a'));
      engine.instances[0]!.fail(fatal('MEDIA_CORRUPT', 'media'));
      const done = outcome(next === 'stop' ? player.stop() : player.load(src('b')));
      await run(29);
      expect([done.value, engine.urls()]).toEqual(['pending', [src('a').url]]);
      await run();
      expect([done.value, engine.maxOpen, errors]).toEqual(['ok', 1, []]);
    }
  });

  it('stop() then load(b) in one tick: b opens after a has closed', async () => {
    const engine = fakeEngine({ destroyMs: 30 });
    const { player } = setup(engine);
    await loaded(player, src('a'));
    void player.stop();
    const b = outcome(player.load(src('b')));
    await run(29);
    expect(engine.urls()).toEqual([src('a').url]);
    await run();
    expect([b.value, engine.maxOpen, engine.urls()]).toEqual(['ok', 1, [src('b').url]]);
  });

  it('destroy() and stop() during a destroy() wait for the close, and the player stays destroyed', async () => {
    const engine = fakeEngine({ destroyMs: 30 });
    const { player, ends } = setup(engine);
    await loaded(player, src('a'));
    const all = [outcome(player.destroy()), outcome(player.destroy()), outcome(player.stop())];
    await run(29);
    expect([all.map((r) => r.value), engine.open.size]).toEqual([['pending', 'pending', 'pending'], 1]);
    await run();
    expect([all.map((r) => r.value), engine.open.size]).toEqual([['ok', 'ok', 'ok'], 0]);
    expect([engine.instances[0]!.destroys, ends, player.getState().status]).toEqual([1, ['destroyed'], 'destroyed']);
  });
});

describe('one live engine start per session', () => {
  const drop = () => fatal('NETWORK_UNREACHABLE', 'network');

  it('a 403 refresh and a reconnect that end together start one engine, and stop() leaves none open', async () => {
    const engine = fakeEngine({ createMs: 1 });
    const { player, video } = setup(engine);
    const refresh = vi.fn(async ({ reason }: { reason: string }) => {
      await sleep(reason === 'auth' ? 1250 : 250);
      return { url: src(`fresh-${reason}`).url };
    });
    await loaded(player, src('a', { live: true, refresh }));
    video.frame();
    engine.instances[0]!.fail(fatal('NETWORK_FORBIDDEN', 'auth'));
    engine.instances[0]!.fail(drop());
    await run(1600);
    expect(refresh.mock.calls.map(([c]) => c.reason)).toEqual(['auth', 'reconnect']);
    expect([engine.maxOpen, engine.urls(), engine.instances.length]).toEqual([1, [src('fresh-reconnect').url], 2]);
    void player.stop();
    await run(50);
    expect(engine.open.size).toBe(0);
  });

  it('a 403 refresh that fails after a reconnect has started does not end the reconnected session', async () => {
    const engine = fakeEngine();
    const { player, video, errors, ends } = setup(engine);
    const refresh = vi.fn(async ({ reason }: { reason: string }) => {
      if (reason === 'reconnect') return { url: src('fresh').url };
      await sleep(1500);
      throw new Error('refresh failed');
    });
    await loaded(player, src('a', { live: true, refresh }));
    video.frame();
    engine.instances[0]!.fail(fatal('NETWORK_FORBIDDEN', 'auth'));
    engine.instances[0]!.fail(drop());
    await run(2000);
    expect([errors, ends, engine.urls(), engine.maxOpen]).toEqual([[], [], [src('fresh').url], 1]);
  });

  it('a second error of an engine that is being replaced starts no second recovery', async () => {
    const engine = fakeEngine({ destroyMs: 30 });
    const { player, video } = setup(engine);
    const attempts: number[] = [];
    player.on('reconnecting', (e) => attempts.push(e.attempt));
    await loaded(player, src('a', { live: true }));
    video.frame();
    engine.instances[0]!.fail(drop());
    engine.instances[0]!.fail(drop());
    await run(5000);
    expect([attempts, engine.instances.length, engine.maxOpen]).toEqual([[1], 2, 1]);
  });

  for (const next of ['stop', 'load'] as const) {
    it(`${next}() from a state listener when the engine is set: the closed engine never loads`, async () => {
      const engine = fakeEngine();
      const { player } = setup(engine);
      let called = false;
      player.subscribe(() => {
        if (called || !player.getState().engine) return;
        called = true;
        if (next === 'stop') void player.stop(); else void player.load(src('b')).catch(() => undefined);
      });
      const a = outcome(player.load(src('a')));
      await run();
      expect([a.value, engine.instances[0]!.loads, engine.instances[0]!.destroys]).toEqual(['ABORTED', 0, 1]);
      expect([engine.urls(), engine.maxOpen]).toEqual(next === 'stop' ? [[], 0] : [[src('b').url], 1]);
    });
  }

  for (const next of ['stop', 'load'] as const) {
    it(`${next}() from a 'ready' listener: load(a) rejects ABORTED and the closed engine is not used again`, async () => {
      const engine = fakeEngine({ destroyMs: 5 });
      const { player } = setup(engine);
      let called = false;
      player.on('statusChange', ({ status }) => {
        if (called || status !== 'ready') return;
        called = true;
        if (next === 'stop') void player.stop(); else void player.load(src('b'));
      });
      const a = outcome(player.load(src('a', { live: true, subtitles: [{ format: 'vtt', url: 'http://localhost/a.vtt' }] })));
      await run();
      const first = engine.instances[0]!;
      expect([a.value, first.destroys, first.plays, first.subtitles]).toEqual(['ABORTED', 1, 0, 0]);
      expect([engine.urls(), engine.maxOpen]).toEqual([next === 'stop' ? [] : [src('b').url], 1]);
      void player.destroy();
      await run();
      expect(vi.getTimerCount()).toBe(0);
    });

    it(`${next}() from a state listener when the engine reports live: no stall timer stays`, async () => {
      const engine = fakeEngine();
      const { player } = setup(engine);
      await loaded(player, src('a'));
      let called = false;
      player.subscribe(() => {
        if (called || !player.getState().live) return;
        called = true;
        if (next === 'stop') void player.stop(); else void player.load(src('b'));
      });
      engine.instances[0]!.state({ live: true });
      await run();
      expect([engine.urls(), engine.maxOpen]).toEqual([next === 'stop' ? [] : [src('b').url], 1]);
      if (next === 'load') void player.stop();
      await run();
      expect(vi.getTimerCount()).toBe(0);
    });
  }

  const hls = (name: string): PlayerSource => ({ url: `http://localhost/${name}.m3u8` });
  const order: Partial<PlayerOptions> = { engineOrder: { hls: ['html-video', 'hlsjs'] }, startupTimeoutMs: 1000 };

  for (const late of ['resolve', 'reject'] as const) {
    it(`a late ${late} of the native engine load does not settle the hls.js load after the fallback`, async () => {
      let settle: () => void = () => undefined;
      const native = fakeEngine({ load: () => new Promise((resolve, reject) => { settle = late === 'resolve' ? resolve : () => reject(drop()); }) });
      const next = fakeEngine({ id: 'hlsjs', load: () => sleep(200) });
      const { player, errors } = setup([native, next], order);
      const a = outcome(player.load(hls('a')));
      await run(1010);
      expect([native.open.size, next.open.size]).toEqual([0, 1]);
      settle();
      await run(50);
      expect([a.value, player.getState().status, errors]).toEqual(['pending', 'loading', []]);
      await run(200);
      expect([a.value, player.getState().status, next.open.size]).toEqual(['ok', 'ready', 1]);
      void player.stop();
      await run(50);
    });
  }

  it('after the fallback, errors carry the new engine id; those of the old engine keep the old one and are ignored', async () => {
    const pending = () => new Promise<void>(() => undefined);
    const native = fakeEngine({ load: pending });
    const next = fakeEngine({ id: 'hlsjs', load: pending });
    const { player, errors } = setup([native, next], order);
    const seen: unknown[] = [];
    player.on('warning', (w) => seen.push(['warning', w.code, w.engine]));
    player.load(hls('a')).catch((e: PlayerError) => seen.push(['rejected', e.code, e.engine]));
    await run(1010);
    const [old, now] = [native.instances[0]!, next.instances[0]!];
    expect([old.ctx.makeError('UNKNOWN').engine, now.ctx.makeError('UNKNOWN').engine, player.getState().engine]).toEqual(['html-video', 'hlsjs', 'hlsjs']);
    old.fail(old.ctx.makeError('MEDIA_CORRUPT'));
    old.state({ live: true });
    await run(50);
    expect([next.open.size, player.getState().live, errors]).toEqual([1, false, []]);
    await run(1000);
    expect(seen).toEqual([['warning', 'STARTUP_TIMEOUT', 'html-video'], ['rejected', 'STARTUP_TIMEOUT', 'hlsjs']]);
  });

  it('an engine created after the fallback has started is destroyed without loading', async () => {
    const native = fakeEngine({ createMs: 1500 });
    const next = fakeEngine({ id: 'hlsjs' });
    const { player } = setup([native, next], order);
    const a = outcome(player.load(hls('a')));
    await run(1600);
    expect(a.value).toBe('ok');
    expect([native.instances[0]!.loads, native.instances[0]!.destroys, next.open.size]).toEqual([0, 1, 1]);
    void player.stop();
    await run();
    expect([native.open.size, next.open.size]).toEqual([0, 0]);
  });

  it('stop() while the fallback closes the native engine starts no other engine', async () => {
    const native = fakeEngine({ destroyMs: 30, load: () => new Promise(() => undefined) });
    const next = fakeEngine({ id: 'hlsjs' });
    const { player } = setup([native, next], order);
    const a = outcome(player.load(hls('a')));
    await run(1010);
    expect([native.instances[0]!.destroys, native.open.size]).toEqual([1, 1]);
    const stop = outcome(player.stop());
    await run();
    expect([a.value, stop.value, native.open.size, next.instances.length]).toEqual(['ABORTED', 'ok', 0, 0]);
  });

  for (const [when, waitMs] of [['close', 10], ['delay', 500], ['refresh', 1100]] as const) {
    it(`stop() during the ${when} of a reconnect starts no engine`, async () => {
      const engine = fakeEngine({ destroyMs: 30 });
      const { player, video } = setup(engine);
      await loaded(player, src('a', { live: true, refresh: async () => { await sleep(200); return { url: src('fresh').url }; } }));
      video.frame();
      engine.instances[0]!.fail(drop());
      await run(waitMs);
      void player.stop();
      await run(5000);
      expect([engine.instances.length, engine.open.size, player.getState().status]).toEqual([1, 0, 'idle']);
    });
  }

  it('stop() while a 403 refresh closes the old engine starts no engine', async () => {
    const engine = fakeEngine({ destroyMs: 30 });
    const { player } = setup(engine);
    await loaded(player, src('a', { refresh: async () => ({ url: src('fresh').url }) }));
    engine.instances[0]!.fail(fatal('NETWORK_FORBIDDEN', 'auth'));
    await run(10);
    expect(engine.instances[0]!.destroys).toBe(1);
    void player.stop();
    await run();
    expect([engine.instances.length, engine.open.size, player.getState().status]).toEqual([1, 0, 'idle']);
  });
});

describe('restart', () => {
  const tracks: Tracks = {
    video: [],
    audio: [{ id: 'A0', language: 'it', default: true, supported: true }, { id: 'A1', language: 'en', supported: true }],
    text: [{ id: 'T0', language: 'en', origin: 'embedded', supported: true }],
  };

  for (const why of ['refresh', 'reconnect'] as const) {
    it(`${why}: the new engine gets the volume, mute, rate and languages of before`, async () => {
      const engine = fakeEngine({ tracks });
      const { player, video } = setup(engine);
      await loaded(player, src('a', { live: true, headers: { 'X-A': '1' }, ...(why === 'refresh' ? { refresh: async () => ({ url: src('fresh').url }) } : {}) }));
      engine.instances[0]!.state({ tracks, selection: { video: 'auto', audio: 'A1', text: 'T0' } });
      Object.assign(video, { volume: 0.5, muted: true, playbackRate: 1.25, currentTime: 42 });
      video.fire('volumechange');
      video.fire('ratechange');
      video.frame();
      engine.instances[0]!.fail(why === 'refresh' ? fatal('NETWORK_FORBIDDEN', 'auth') : fatal('NETWORK_UNREACHABLE', 'network'));
      await run(1100);
      const again = engine.instances[1]!;
      expect(again.calls).toEqual(['volume 0.5', 'muted true', 'rate 1.25']);
      again.state({ tracks });
      expect(again.calls.slice(3)).toEqual(['audio A1', 'text T0']);
      expect([again.url, engine.maxOpen]).toEqual([src(why === 'refresh' ? 'fresh' : 'a').url, 1]);
      // A reconnect goes to the live edge, a refresh back to its position.
      expect(again.loadOptions).toStrictEqual({ ...(why === 'refresh' ? { startPosition: 42 } : {}), headers: { 'X-A': '1' }, live: true, container: 'mp4' });
      await player.destroy();
    });
  }
});

describe('the error of a pending load()', () => {
  const aborted = (message: string, p: Partial<PlayerError> = {}) => makeError('ABORTED', { message, phase: 'startup', everPlayed: false, ...p });
  const outcomes: Array<[string, (player: Player, engine: FakeEngine, abort: AbortController) => unknown, string]> = [
    ['replaced', (player) => player.load(src('b')).catch(() => undefined), 'Superseded by another load()'],
    ['stopped', (player) => player.stop(), 'Player stopped'],
    ['destroyed', (player) => player.destroy(), 'Player destroyed'],
    ['aborted', (_player, _engine, abort) => abort.abort(), 'Load aborted by signal'],
  ];
  async function pendingLoad(source: PlayerSource) {
    const engine = fakeEngine({ load: () => new Promise(() => undefined) });
    const { player, video } = setup(engine);
    const abort = new AbortController();
    const seen: unknown[] = [];
    player.load(source, { signal: abort.signal }).catch((e: unknown) => seen.push(e));
    await run(1);
    return { engine, player, video, abort, seen };
  }

  it.each(outcomes)('%s', async (_reason, act, message) => {
    const a = await pendingLoad(src('a'));
    void act(a.player, a.engine, a.abort);
    await run();
    // The signal's own error always has the sourceId key.
    expect(a.seen).toStrictEqual([aborted(message, message === 'Load aborted by signal' ? { sourceId: undefined } : {})]);
    await a.player.destroy();

    const b = await pendingLoad(src('a', { id: 's1' }));
    void act(b.player, b.engine, b.abort);
    await run();
    expect(b.seen).toStrictEqual([aborted(message, { sourceId: 's1' })]);
    await b.player.destroy();
  });

  it('stopped after the first frame: phase playback', async () => {
    const a = await pendingLoad(src('a'));
    a.video.frame();
    void a.player.stop();
    await run();
    expect(a.seen).toStrictEqual([aborted('Player stopped', { phase: 'playback', everPlayed: true })]);
  });

  it('an engine error rejects with that error, as the state and the error event', async () => {
    const a = await pendingLoad(src('a'));
    a.player.on('error', (e) => a.seen.push(e));
    a.engine.instances[0]!.fail(a.engine.instances[0]!.ctx.makeError('MEDIA_CORRUPT', { message: 'm' }));
    await run();
    const want = makeError('MEDIA_CORRUPT', { engine: 'html-video', message: 'm', phase: 'startup', everPlayed: false, position: 0, recovery: 'other-source' });
    expect(a.seen).toEqual([want, want]);
    expect(a.player.getState().error).toEqual(want);
  });
});

describe('a sidecar that is ready after its video was replaced', () => {
  const sub = { url: 'http://localhost/s.vtt', format: 'vtt' } as const;

  for (const how of ['source.subtitles', 'addSubtitle()'] as const) for (const result of ['loads', 'fails'] as const) {
    it(`${how}, ${result}: the new video keeps its tracks and gets no warning`, async () => {
      const { player } = setup(fakeEngine({ subtitle: async () => { await sleep(100); if (result === 'fails') throw makeError('UNSUPPORTED_SUBTITLE_FORMAT', { fatal: false }); } }));
      const warnings: string[] = [];
      player.on('warning', (w) => warnings.push(w.code));
      await loaded(player, src('a', how === 'addSubtitle()' ? {} : { subtitles: [sub] }));
      const added = how === 'addSubtitle()' ? outcome(player.addSubtitle(sub)) : undefined;
      await loaded(player, src('b'));
      await run();
      expect(player.getState().tracks.text).toEqual([]);
      expect(warnings).toEqual([]);
      if (added) expect(added.value).toBe(result === 'loads' ? 'ABORTED' : 'UNSUPPORTED_SUBTITLE_FORMAT');
    });
  }

  it('the engine of the same video was replaced: its late sidecar, and that of a renderer, are dropped', async () => {
    const engine = fakeEngine({ subtitle: () => sleep(5000) });
    const destroy = vi.fn();
    const { player } = setup(engine, { subtitleRenderers: [{
      id: 'r', formats: ['ass'], isAvailable: () => true,
      attach: async () => { await sleep(5000); return { track: { id: 'ass', origin: 'sidecar', format: 'ass', supported: true }, destroy }; },
    } as never] });
    await loaded(player, src('a', { refresh: async () => ({ url: 'http://localhost/fresh.mp4' }) }));
    const added = [outcome(player.addSubtitle(sub)), outcome(player.addSubtitle({ url: 'http://localhost/s.ass', format: 'ass' }))];
    engine.instances[0]!.fail(fatal('NETWORK_FORBIDDEN', 'network'));
    await run(1000);
    expect(engine.urls()).toEqual(['http://localhost/fresh.mp4']);
    await run(5000);
    expect(added.map((r) => r.value)).toEqual(['ABORTED', 'ABORTED']);
    expect(player.getState().tracks.text).toEqual([]);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('a sidecar of the current video is listed', async () => {
    const { player } = setup(fakeEngine());
    await loaded(player, src('a', { subtitles: [sub] }));
    expect(player.getState().tracks.text.map((t) => t.id)).toEqual([src('a').url]);
  });
});

describe('canPlay({ inspect }) never opens a request beside a stream', () => {
  const page = { url: 'http://localhost/list.m3u8' };
  let fetch: ReturnType<typeof vi.fn>;
  beforeEach(() => { vi.stubGlobal('fetch', fetch = vi.fn(async () => new Response(new Uint8Array(4)))); });
  function inspecting(o: Parameters<typeof fakeEngine>[0] = {}) {
    const inspect = vi.fn(async (_u: string, _k: unknown, _o: { signal?: unknown }) => ({ codecs: 'avc1.640028' }));
    const engine: FakeEngine = Object.assign(fakeEngine(o), { inspect });
    const s = setup(engine);
    /** Requests made by both kinds of inspection (each canPlay() still resolves). */
    const requests = async (): Promise<number> => {
      const before = fetch.mock.calls.length + inspect.mock.calls.length;
      const all = [outcome(s.player.canPlay(page, { inspect: 'sniff' })), outcome(s.player.canPlay(page, { inspect: 'manifest' }))];
      await run(1);
      expect(all.map((r) => r.value)).toEqual(['ok', 'ok']);
      return fetch.mock.calls.length + inspect.mock.calls.length - before;
    };
    return { ...s, engine, inspect, requests };
  }

  it.each(['ready', 'playing', 'paused', 'buffering', 'ended'])('%s: no request, the verdict without inspection', async (status) => {
    const { player, video, requests, engine } = inspecting();
    expect(await requests()).toBe(2); // idle
    await loaded(player, src('a'));
    if (status !== 'ready') video.fire({ playing: 'playing', paused: 'pause', buffering: 'waiting', ended: 'ended' }[status]!);
    expect(player.getState().status).toBe(status);
    expect(await requests()).toBe(0);
    const [plain, sniffed, manifest] = await Promise.all([{}, { inspect: 'sniff' }, { inspect: 'manifest' }].map((o) => player.canPlay(page, o as CanPlayOptions)));
    expect(sniffed).toEqual(plain);
    expect(manifest).toEqual({ ...plain, unknowns: plain!.unknowns.concat('manifest') });
    expect(engine.open.size).toBe(1);
    void player.stop();
    await run();
    expect(await requests()).toBe(2);
  });

  it('while a load() starts (from its first tick), an engine closes or a reconnect waits: no request', async () => {
    const { player, engine, video, requests } = inspecting({ destroyMs: 30, createMs: 5 });
    const load = outcome(player.load(src('live', { live: true })));
    expect(await requests()).toBe(0);
    await run(50);
    expect(load.value).toBe('ok');
    video.frame();
    engine.instances[0]!.fail(fatal('NETWORK_UNREACHABLE', 'network'));
    await run(500);
    expect([engine.open.size, player.getState().status]).toEqual([0, 'buffering']);
    expect(await requests()).toBe(0);
    await run(1000);
    void player.stop();
    expect(await requests()).toBe(0); // still closing
    await run();
    expect(await requests()).toBe(2);
  });

  it('a load() that failed, was aborted in its preflight or stopped: inspection works again', async () => {
    const { player, requests } = inspecting();
    const ac = new AbortController();
    const aborted = outcome(player.load(src('a'), { signal: ac.signal }));
    ac.abort();
    await run();
    expect(aborted.value).toBe('ABORTED');
    expect(await requests()).toBe(2);
    const stopped = outcome(player.load(src('b')));
    void player.stop();
    await run();
    expect(stopped.value).toBe('ABORTED');
    expect(await requests()).toBe(2);
    const none = outcome(player.load({ url: 'http://localhost/c.mpd' })); // no engine plays it
    await run();
    expect([none.value === 'ok', player.getState().status]).toEqual([false, 'error']);
    expect(await requests()).toBe(2);
  });

  it('a load() ends the inspections in progress first', async () => {
    const { player, inspect, engine } = inspecting();
    let sniffSignal: AbortSignal | undefined;
    fetch.mockImplementation((_u: string, init: RequestInit) => new Promise((_r, reject) => {
      sniffSignal = init.signal!;
      sniffSignal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    let manifestSignal: AbortSignal | undefined;
    inspect.mockImplementation((_u, _k, o) => new Promise((resolve) => {
      manifestSignal = o.signal as AbortSignal;
      manifestSignal.addEventListener('abort', () => resolve(null as never));
    }));
    const results = [outcome(player.canPlay(page, { inspect: 'sniff' })), outcome(player.canPlay(page, { inspect: 'manifest' }))];
    await run(1);
    const load = outcome(player.load(src('a')));
    expect([sniffSignal?.aborted, manifestSignal?.aborted, engine.open.size]).toEqual([true, true, 0]);
    await run(50);
    expect([...results, load].map((r) => r.value)).toEqual(['ok', 'ok', 'ok']);
  });
});

describe('canPlay', () => {
  /** A real format check, with an optional inspect() that finds codecs. */
  const real = (id: EngineAdapter['id'], kinds: EngineAdapter['kinds'], inspect?: EngineAdapter['inspect']): EngineAdapter => ({
    ...fakeEngine({ id }), kinds, evaluate: (source, kind, c, container) => evaluateFormat(id, source, kind, c, { container }), ...(inspect ? { inspect } : {}),
  });
  const inspected = vi.fn(async (..._args: Parameters<NonNullable<EngineAdapter['inspect']>>) => ({ codecs: 'hvc1.1.6.L93.B0,ec-3' }));
  const engines = [real('hlsjs', ['hls'], inspected), real('html-video', ['progressive', 'hls']), real('shaka', ['dash', 'hls'])];
  const drm: PlayerSource['drm'] = { systems: { widevine: { licenseUrl: 'http://localhost/lic' }, clearkey: { clearKeys: {} } } };
  const eme = { userAgent: 'Chrome/120', requestMediaKeySystemAccess: async (ks: string) => { if (ks !== 'com.widevine.alpha') throw new Error(ks); } };
  beforeEach(() => {
    inspected.mockClear();
    vi.stubGlobal('navigator', eme);
    vi.stubGlobal('MediaSource', class { static isTypeSupported(mime: string) { return !/ec-3/.test(mime); } });
  });

  const cases: Array<[string, PlayerSource, CanPlayOptions, Partial<PlayerOptions>, string?]> = [
    ['no codecs', { url: 'http://localhost/a.m3u8' }, {}, {}],
    ['declared codecs', { url: 'http://localhost/a.m3u8', codecs: 'avc1.640028,mp4a.40.2' }, {}, {}],
    ['codecs from inspect', { url: 'http://localhost/a.m3u8' }, { inspect: 'manifest' }, {}, 'hvc1.1.6.L93.B0,ec-3'],
    ['DRM without codecs', { url: 'http://localhost/a.mpd', drm }, {}, {}],
    ['DRM with codecs', { url: 'http://localhost/a.mpd', codecs: 'avc1.640028', drm }, {}, {}],
    ['some engines', { url: 'http://localhost/a.m3u8', codecs: 'avc1.640028' }, { engines: ['html-video'] }, {}],
    ['no engines', { url: 'http://localhost/a.m3u8', codecs: 'avc1.640028' }, { engines: [] }, {}],
    ['a forced engine', { url: 'http://localhost/a.m3u8', codecs: 'avc1.640028' }, { engines: ['html-video', 'hlsjs'] }, { engine: 'hlsjs' }],
  ];
  for (const table of [caps, undefined]) {
    it.each(cases)(`%s, ${table ? 'with' : 'without'} a caps table: the whole result`, async (_name, source, canPlay, options, codecs) => {
      const player = createPlayer({ engines, logLevel: 'silent', ...(table ? { caps: table } : {}), ...options });
      const forced = options.engine as EngineAdapter['id'] | undefined;
      const used = engines.filter((e) => (!canPlay.engines || canPlay.engines.includes(e.id)) && (!forced || e.id === forced));
      const probed = await probeCapabilities({
        caps: table,
        requests: probeRequests(source, used.map((e) => e.id), await probeCapabilities({ caps: table }), codecs),
        drm: source.drm ? ['widevine', 'clearkey'] : [],
      });
      const only = forced ? [forced] : canPlay.engines;
      const want = evaluate(source, probed, used, {
        hasRequestFilter: false, ...(table ? { engineOrder: table.engineOrder } : {}), ...(only ? { only } : {}), ...(codecs ? { inspectedCodecs: codecs } : {}),
      });
      expect(await player.canPlay(source, canPlay)).toStrictEqual(want);
      expect(await player.canPlay(source, canPlay)).toStrictEqual(want); // from the cached base
    });
  }

  it('inspect() gets only the options that are set, and a signal that follows the one of the caller', async () => {
    const source = { url: 'http://localhost/a.m3u8' };
    await createPlayer({ engines }).canPlay(source, { inspect: 'manifest' });
    const headers = { 'X-A': '1' }, ac = new AbortController(), requestFilter = () => undefined;
    inspected.mockImplementationOnce(async (_u, _k, o) => {
      expect(o.signal!.aborted).toBe(false);
      ac.abort();
      expect(o.signal!.aborted).toBe(true);
      return { codecs: 'avc1.640028' };
    });
    await createPlayer({ engines, requestFilter }).canPlay({ ...source, headers }, { inspect: 'manifest', timeoutMs: 9, signal: ac.signal });
    const signal = expect.any(AbortSignal);
    expect(inspected.mock.calls).toStrictEqual([[source.url, 'hls', { signal }], [source.url, 'hls', { timeoutMs: 9, signal, headers, requestFilter }]]);
  });

  it('a player keeps the browser flags of its first check: EME added later (Shaka polyfills) changes nothing', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Chrome/120' });
    const player = createPlayer({ engines, caps });
    await player.canPlay({ url: 'http://localhost/a.mpd' });
    vi.stubGlobal('navigator', eme);
    const res = await player.canPlay({ url: 'http://localhost/a.mpd', drm });
    expect([res.verdict, res.reasons[0]?.code, /has no EME/.test(res.reasons[0]?.message ?? '')]).toEqual(['no', 'DRM_UNSUPPORTED_KEY_SYSTEM', true]);
  });
});
