// WebPlayer ordering with fake engines that count open streams and can close slowly: the newest call wins and a
// superseded load, stop or error never touches the state of a newer one (ARVIO #849, close before open).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  EngineAdapter, EngineContext, EngineEvents, EngineInstance, Player, PlayerError, PlayerOptions, PlayerSource, SessionEndReason,
} from '@tuo/player-core';
import { createPlayer } from '../src/player';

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

interface FakeInstance { url: string; loads: number; destroys: number; fail(err: PlayerError): void }
interface FakeEngine extends EngineAdapter { open: Set<FakeInstance>; maxOpen: number; instances: FakeInstance[]; urls(): string[] }

function fakeEngine(o: { id?: EngineAdapter['id']; createMs?: number; destroyMs?: number; load?: () => Promise<void> } = {}): FakeEngine {
  const open = new Set<FakeInstance>();
  const engine: FakeEngine = {
    id: o.id ?? 'html-video', kinds: ['progressive', 'hls'], supportsRequestFilter: true, isAvailable: () => true,
    evaluate: () => ({ verdict: 'yes', reasons: [], degraded: [], unknowns: [] }),
    open, maxOpen: 0, instances: [], urls: () => Array.from(open, (i) => i.url),
    async create(_ctx: EngineContext): Promise<EngineInstance> {
      if (o.createMs) await sleep(o.createMs);
      const on: { [E in keyof EngineEvents]?: (p: EngineEvents[E]) => void } = {};
      const me: FakeInstance = { url: '', loads: 0, destroys: 0, fail: (err) => on.error?.(err) };
      engine.instances.push(me);
      return {
        on(e, cb) { (on as Record<string, unknown>)[e] = cb; return () => undefined; },
        async load(url) {
          me.url = url; me.loads++;
          open.add(me);
          engine.maxOpen = Math.max(engine.maxOpen, open.size);
          await o.load?.();
        },
        async destroy() {
          me.destroys++;
          if (o.destroyMs) await sleep(o.destroyMs);
          open.delete(me);
        },
        play: async () => undefined, pause() {}, seek() {}, setRate() {}, setVolume() {}, setMuted() {},
        selectAudio() {}, selectText() {}, selectQuality() {},
        getTracks: () => ({ video: [], audio: [], text: [] }), getStats: () => ({}),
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
