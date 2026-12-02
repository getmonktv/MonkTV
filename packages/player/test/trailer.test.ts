import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Driver, DriverEvent } from '../src/trailer';

const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb'];
const box = { width: 390, height: 219 };

/** A fresh module per test: the runner remembers a device YouTube refused. */
const load = async () => {
  vi.resetModules();
  return import('../src/trailer');
};

function fakeDriver(log: string[]) {
  let on: (e: DriverEvent) => void = () => undefined;
  const d: Driver = {
    load: (id, muted) => log.push(`load ${id}${muted ? ' muted' : ''}`),
    reveal: () => log.push('reveal'),
    play: () => log.push('play'),
    next: (id) => log.push(`next ${id}`),
    mute: (m) => log.push(m ? 'mute' : 'unmute'),
    destroy: async () => {
      await Promise.resolve();
      log.push('destroyed');
    },
  };
  return { make: (cb: (e: DriverEvent) => void) => ((on = cb), d), emit: (e: DriverEvent) => on(e) };
}

function fakePlayback(log: string[], ok = true) {
  let stop: (() => Promise<void>) | undefined;
  return {
    lend: vi.fn(async (s: () => Promise<void>) => {
      stop = s;
      return ok ? () => log.push('given back') : undefined;
    }),
    stop: () => stop!(),
  };
}
const shown = () => {
  let h: (v: boolean) => void = () => undefined;
  return { onVisibility: (f: (v: boolean) => void) => ((h = f), () => undefined), hide: () => h(false) };
};
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('trailer runner', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a box under 200×200 fails at once and loads nothing', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const pb = fakePlayback(log);
    runTrailer(
      { ids, width: 300, height: 169, muted: true, onState: (s) => states.push(s) },
      fakeDriver(log).make,
      pb,
      shown(),
    );
    await flush();
    expect(states).toEqual(['failed']);
    expect(pb.lend).not.toHaveBeenCalled();
    expect(log).toEqual([]);
  });

  it('the video refused (something plays): failed, nothing loaded', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    runTrailer(
      { ids, ...box, muted: true, onState: (s) => states.push(s) },
      fakeDriver(log).make,
      fakePlayback(log, false),
      shown(),
    );
    await flush();
    expect(states).toEqual(['failed']);
    expect(log).toEqual([]);
  });

  it('cued, then revealed, then played on the next frame; reports playing once', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const d = fakeDriver(log);
    runTrailer({ ids, ...box, muted: true, onState: (s) => states.push(s) }, d.make, fakePlayback(log), shown());
    await flush();
    expect(log).toEqual(['load aaaaaaaaaaa muted']);
    d.emit({ type: 'ready' });
    expect(log).toEqual(['load aaaaaaaaaaa muted', 'reveal']);
    await vi.advanceTimersByTimeAsync(20);
    expect(log).toEqual(['load aaaaaaaaaaa muted', 'reveal', 'play']);
    d.emit({ type: 'playing' });
    d.emit({ type: 'playing' });
    expect(states).toEqual(['playing']);
    await vi.advanceTimersByTimeAsync(60_000); // playing: no limit runs any more
    expect(states).toEqual(['playing']);
  });

  it('no ready within 15 s: failed, destroyed, the video given back', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    runTrailer(
      { ids, ...box, muted: true, onState: (s) => states.push(s) },
      fakeDriver(log).make,
      fakePlayback(log),
      shown(),
    );
    await flush();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(states).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(states).toEqual(['failed']);
    expect(log.slice(1)).toEqual(['destroyed', 'given back']);
  });

  it('error 150 cues the next id; ENDED reports ended', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const d = fakeDriver(log);
    runTrailer({ ids, ...box, muted: true, onState: (s) => states.push(s) }, d.make, fakePlayback(log), shown());
    await flush();
    d.emit({ type: 'ready' });
    d.emit({ type: 'error', code: 150 });
    expect(log).toContain('next bbbbbbbbbbb');
    d.emit({ type: 'ready' });
    await vi.advanceTimersByTimeAsync(20);
    d.emit({ type: 'playing' });
    d.emit({ type: 'ended' });
    await flush();
    expect(states).toEqual(['playing', 'ended']);
    expect(log.slice(-2)).toEqual(['destroyed', 'given back']);
  });

  it('153 fails, and later trailers on this device fail without loading', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const d = fakeDriver(log);
    runTrailer({ ids, ...box, muted: true, onState: (s) => states.push(s) }, d.make, fakePlayback(log), shown());
    await flush();
    d.emit({ type: 'error', code: 153 });
    await flush();
    const pb = fakePlayback(log);
    runTrailer({ ids, ...box, muted: true, onState: (s) => states.push(s) }, fakeDriver(log).make, pb, shown());
    await flush();
    expect(states).toEqual(['failed', 'failed']);
    expect(pb.lend).not.toHaveBeenCalled();
    expect(log.filter((x) => x.indexOf('load') === 0)).toHaveLength(1);
  });

  it('the gate stops it: destroyed before the stop resolves, then stopped', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const pb = fakePlayback(log);
    runTrailer({ ids, ...box, muted: true, onState: (s) => states.push(s) }, fakeDriver(log).make, pb, shown());
    await flush();
    await pb.stop();
    log.push('stop resolved');
    expect(log.slice(1)).toEqual(['destroyed', 'given back', 'stop resolved']);
    expect(states).toEqual(['stopped']);
  });

  it('hidden: stopped', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const vis = shown();
    runTrailer(
      { ids, ...box, muted: true, onState: (s) => states.push(s) },
      fakeDriver(log).make,
      fakePlayback(log),
      vis,
    );
    await flush();
    vis.hide();
    await flush();
    expect(states).toEqual(['stopped']);
  });

  it('unmount reports nothing; a lend that answers after it is given back at once', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    let answer: (v: () => void) => void = () => undefined;
    const pb = { lend: () => new Promise<(() => void) | undefined>((r) => (answer = r)) };
    const run = runTrailer(
      { ids, ...box, muted: true, onState: (s) => states.push(s) },
      fakeDriver(log).make,
      pb,
      shown(),
    );
    run.stop();
    answer(() => log.push('given back'));
    await flush();
    expect(states).toEqual([]);
    expect(log).toEqual(['given back']);
  });

  it('mute follows the prop once loaded', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const run = runTrailer(
      { ids, ...box, muted: true, onState: () => undefined },
      fakeDriver(log).make,
      fakePlayback(log),
      shown(),
    );
    run.mute(false); // before the load: the player is created with sound
    await flush();
    run.mute(true);
    expect(log).toEqual(['load aaaaaaaaaaa', 'mute']);
  });
});
