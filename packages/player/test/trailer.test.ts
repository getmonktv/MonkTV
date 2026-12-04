import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Driver, DriverEvent } from '../src/trailer';

const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb'];
const box = { width: 390, height: 219 };

/** A fresh module per test: the runner remembers a device YouTube refused. */
const load = async () => {
  vi.resetModules();
  return import('../src/trailer');
};

/** `name` prefixes its log lines (the direct driver and YouTube's player in one log). */
function fakeDriver(log: string[], name = '') {
  let on: (e: DriverEvent) => void = () => undefined;
  const d: Driver = {
    load: (id, muted) => log.push(`${name}load ${id}${muted ? ' muted' : ''}`),
    reveal: () => log.push(`${name}reveal`),
    play: () => log.push(`${name}play`),
    next: (id) => log.push(`${name}next ${id}`),
    mute: (m) => log.push(`${name}${m ? 'mute' : 'unmute'}`),
    destroy: async () => {
      await Promise.resolve();
      log.push(`${name}destroyed`);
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

  it('YouTube player in a box under 200 wide fails at once and loads nothing', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const pb = fakePlayback(log);
    runTrailer(
      { ids, width: 190, height: 107, muted: true, onState: (s) => states.push(s) },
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

  it('cued, then played on the next frame, revealed once it plays; reports playing once', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const d = fakeDriver(log);
    runTrailer({ ids, ...box, muted: true, onState: (s) => states.push(s) }, d.make, fakePlayback(log), shown());
    await flush();
    expect(log).toEqual(['load aaaaaaaaaaa muted']);
    d.emit({ type: 'ready' });
    expect(log).toEqual(['load aaaaaaaaaaa muted']);
    await vi.advanceTimersByTimeAsync(20);
    expect(log).toEqual(['load aaaaaaaaaaa muted', 'play']);
    d.emit({ type: 'playing' });
    d.emit({ type: 'playing' });
    expect(log).toEqual(['load aaaaaaaaaaa muted', 'play', 'reveal']);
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

describe('trailer runner with a direct driver first (phones)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const start = async (opts: { ok?: boolean } = {}) => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const direct = fakeDriver(log, 'direct ');
    const embed = fakeDriver(log, 'embed ');
    const pb = fakePlayback(log, opts.ok ?? true);
    const run = runTrailer(
      { ids, ...box, muted: true, onState: (s) => states.push(s) },
      embed.make,
      pb,
      shown(),
      direct.make,
    );
    await flush();
    return { runTrailer, log, states, direct, embed, pb, run };
  };

  it('plays in the direct driver; YouTube player is never made', async () => {
    const { log, states, direct } = await start();
    direct.emit({ type: 'ready' });
    await vi.advanceTimersByTimeAsync(20);
    direct.emit({ type: 'playing' });
    expect(log).toEqual(['direct load aaaaaaaaaaa muted', 'direct play', 'direct reveal']);
    expect(states).toEqual(['playing']);
  });

  it('fails before playing: the direct player goes first, then YouTube player takes the same id', async () => {
    const { log, states, direct, embed } = await start();
    direct.emit({ type: 'error', code: -1 });
    direct.emit({ type: 'ready' }); // late events of the old player are ignored
    await flush();
    expect(log).toEqual(['direct load aaaaaaaaaaa muted', 'direct destroyed', 'embed load aaaaaaaaaaa muted']);
    embed.emit({ type: 'ready' });
    await vi.advanceTimersByTimeAsync(20);
    embed.emit({ type: 'playing' });
    expect(states).toEqual(['playing']);
    await vi.advanceTimersByTimeAsync(14_999); // the ready limit started again for YouTube's player
    embed.emit({ type: 'ended' });
    await flush();
    expect(states).toEqual(['playing', 'ended']);
    expect(log.slice(-2)).toEqual(['embed destroyed', 'given back']);
  });

  it('no ready within 15 s falls back; the embed then has its own 15 s', async () => {
    const { log, states } = await start();
    await vi.advanceTimersByTimeAsync(15_000);
    await flush();
    expect(log).toEqual(['direct load aaaaaaaaaaa muted', 'direct destroyed', 'embed load aaaaaaaaaaa muted']);
    await vi.advanceTimersByTimeAsync(15_000);
    await flush();
    expect(states).toEqual(['failed']);
    expect(log.slice(-2)).toEqual(['embed destroyed', 'given back']);
  });

  it('whatever the direct driver reports, YouTube player takes the same id and its own codes move on', async () => {
    const { log, states, direct, embed } = await start();
    direct.emit({ type: 'error', code: 100 });
    await flush();
    expect(log).toEqual(['direct load aaaaaaaaaaa muted', 'direct destroyed', 'embed load aaaaaaaaaaa muted']);
    embed.emit({ type: 'error', code: 100 });
    expect(log.slice(-1)).toEqual(['embed next bbbbbbbbbbb']);
    embed.emit({ type: 'error', code: 150 });
    await flush();
    expect(states).toEqual(['failed']);
  });

  it('an error after playing ends it: no fallback', async () => {
    const { log, states, direct } = await start();
    direct.emit({ type: 'ready' });
    direct.emit({ type: 'playing' });
    direct.emit({ type: 'error', code: -1 });
    await flush();
    expect(states).toEqual(['playing', 'failed']);
    expect(log.filter((x) => x.indexOf('embed') === 0)).toEqual([]);
  });

  it('a stream opening during the fallback: the old player goes, YouTube player never loads', async () => {
    const { log, states, direct, pb } = await start();
    direct.emit({ type: 'error', code: -1 }); // destroy in flight
    await pb.stop();
    log.push('stop resolved');
    await flush();
    expect(log).toEqual(['direct load aaaaaaaaaaa muted', 'direct destroyed', 'given back', 'stop resolved']);
    expect(states).toEqual(['stopped']);
  });

  it('mute during the fallback reaches YouTube player', async () => {
    const { log, direct, run } = await start();
    direct.emit({ type: 'error', code: -1 });
    run.mute(false);
    await flush();
    expect(log.slice(-1)).toEqual(['embed load aaaaaaaaaaa']);
  });

  it('where YouTube player was refused (153), the direct driver still plays, without a fallback', async () => {
    const first = await start();
    first.direct.emit({ type: 'error', code: -1 });
    await flush();
    first.embed.emit({ type: 'error', code: 153 });
    await flush();
    // Same module: the device is now known to refuse YouTube's player.
    const log: string[] = [];
    const states: string[] = [];
    const direct = fakeDriver(log, 'direct ');
    first.runTrailer(
      { ids, ...box, muted: true, onState: (s) => states.push(s) },
      fakeDriver(log, 'embed ').make,
      fakePlayback(log),
      shown(),
      direct.make,
    );
    await flush();
    expect(log).toEqual(['direct load aaaaaaaaaaa muted']);
    direct.emit({ type: 'error', code: -1 });
    await flush();
    expect(states).toEqual(['failed']);
    expect(log).toEqual(['direct load aaaaaaaaaaa muted', 'direct destroyed', 'given back']);
  });

  it('nothing lent: failed, nothing loaded', async () => {
    const { log, states } = await start({ ok: false });
    expect(states).toEqual(['failed']);
    expect(log).toEqual([]);
  });

  it('TVs (no YouTube player): a direct failure before playing ends it; a small box still plays', async () => {
    const { runTrailer } = await load();
    const log: string[] = [];
    const states: string[] = [];
    const direct = fakeDriver(log, 'direct ');
    runTrailer(
      { ids, width: 190, height: 107, muted: true, onState: (s) => states.push(s) },
      undefined,
      fakePlayback(log),
      shown(),
      direct.make,
    );
    await flush();
    direct.emit({ type: 'ready' });
    await vi.advanceTimersByTimeAsync(20);
    direct.emit({ type: 'playing' });
    expect(states).toEqual(['playing']);
    const log2: string[] = [];
    const states2: string[] = [];
    const d2 = fakeDriver(log2, 'direct ');
    runTrailer(
      { ids, ...box, muted: true, onState: (s) => states2.push(s) },
      undefined,
      fakePlayback(log2),
      shown(),
      d2.make,
    );
    await flush();
    d2.emit({ type: 'error', code: -1 });
    await flush();
    expect(states2).toEqual(['failed']);
    expect(log2).toEqual(['direct load aaaaaaaaaaa muted', 'direct destroyed', 'given back']);
  });

  it('the embed frame covers the box with room for the chrome above and below', async () => {
    const { embedFrame } = await load();
    const f = embedFrame(720, 405);
    expect(f).toEqual({ left: 0, top: -140, width: 720, height: 685 });
    const g = embedFrame(1085, 400); // wider than 16:9: cropped above and below
    expect(g.width).toBe(1085);
    expect(g.top + (g.height - 610) / 2).toBe((400 - 610) / 2);
  });
});
