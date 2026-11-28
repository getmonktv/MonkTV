// PlaybackController with a FakePlayer and the REAL Xtream / M3U PlayResolvers (pure, no network) fed exactly what the data
// host's playCfg answers ({ plugin, cfg, account, maxConnections, secrets }), and play() called the way screens call it
// ({ ref, row }: no index). DESIGN §5.11, §2.4, §2.6, §5.12: zap debounce (isolated press tunes at once, a burst within
// 1.5 s waits 500 ms after the last press), CH± from the playing channel through the list on screen (separators never
// tuned), one main lease per account, onRevoke → stop, alternate format swap once, stream-limit retry after 4 s, progress
// writes, layout reset on stop, track selection, canPlay verdict notification.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTracks, makeError, type PlayerError, type PlayerEvents, type PlayerSource, type PlayerState } from '@tuo/player-core';
import {
  RowFlag, createAccountMeter, createConnectionGuard, createLessonStore, createMemoryKv, type PlayResolver, type RowView,
} from '@tuo/source-core';
import { xtreamResolver } from '@tuo/source-xtream/resolver';
import { m3uResolver } from '@tuo/source-m3u/resolver';
import { migrateUser } from '@tuo/catalog-store';
import { createPlaybackController, type PlayerLike } from '../player/controller';
import type { SectionView } from '../contracts';

class FakePlayer implements PlayerLike {
  loads: PlayerSource[] = [];
  stops = 0;
  failNext: PlayerError[] = [];
  picks: string[] = [];
  state = { status: 'idle', currentTime: 0, duration: NaN } as unknown as PlayerState;
  verdictOf: (s: PlayerSource) => 'yes' | 'no' | 'maybe' = (s) => (/\.(mkv|avi)$/.test(s.url) ? 'no' : 'yes');
  private ls = new Map<string, Set<(p: unknown) => void>>();
  attach(): void { /* no media element */ }
  on<E extends keyof PlayerEvents>(e: E, cb: (p: PlayerEvents[E]) => void) {
    const s = this.ls.get(e) ?? new Set(); s.add(cb as (p: unknown) => void); this.ls.set(e, s);
    return () => { s.delete(cb as (p: unknown) => void); };
  }
  emit<E extends keyof PlayerEvents>(e: E, p: PlayerEvents[E]): void { this.ls.get(e)?.forEach((cb) => cb(p)); }
  getState(): PlayerState { return this.state; }
  async load(src: PlayerSource): Promise<void> {
    this.loads.push(src);
    const f = this.failNext.shift();
    if (f) { this.emit('error', f); return; }
    this.state = Object.assign({}, this.state, { status: 'playing' });
    this.emit('statusChange', { status: 'playing', previous: 'loading' });
  }
  async stop(): Promise<void> { this.stops++; this.state = Object.assign({}, this.state, { status: 'idle' }); this.emit('statusChange', { status: 'idle', previous: 'playing' }); }
  async play(): Promise<void> { this.state = Object.assign({}, this.state, { status: 'playing' }); this.emit('statusChange', { status: 'playing', previous: 'paused' }); }
  pause(): void { this.state = Object.assign({}, this.state, { status: 'paused' }); this.emit('statusChange', { status: 'paused', previous: 'playing' }); }
  async seek(pos: number): Promise<void> { this.state = Object.assign({}, this.state, { currentTime: pos }); }
  selectAudioTrack(id: string): void { this.picks.push(`a:${id}`); }
  selectTextTrack(id: string | null): void { this.picks.push(`t:${String(id)}`); }
  async canPlay(s: PlayerSource) { return { verdict: this.verdictOf(s) } as never; }
}

const N = 10;
const SEP = 2; // row 2 is a separator ("---Top---")
const flags = new Uint8Array(N); flags[SEP] = RowFlag.separator;
const section: SectionView = {
  kind: 'live', count: N, categories: [], rev: 0, name: (i) => `Ch ${i}`, icon: () => undefined,
  flags, ext: new Uint8Array(N).fill(1), members: () => new Uint32Array(0), reps: () => new Uint32Array(0),
  order: () => Uint32Array.from({ length: N }, (_, i) => i),
};
const rowOf = (i: number): RowView => ({ ref: { source: 'src_a', kind: 'live', rid: 100 + i }, name: `Ch ${i}`, ext: 1 });

// What the data host's playCfg answers for an Xtream source (worker-main.ts `playCfg`).
const xtreamPlayCfg = (max: number) => ({
  plugin: 'xtream', cfg: { base: 'https://h.example:8443/sub', user: 'u1', pass: 'p@ss/1', formatHint: 'm3u8' },
  account: 'h.example:8443', maxConnections: max, secrets: ['u1', 'p@ss/1'],
});

function setup(o: { maxConnections?: number; plugin?: 'xtream' | 'm3u'; settings?: Record<string, unknown>; languages?: { audio?: string; text?: string } } = {}) {
  const player = new FakePlayer();
  const meter = createAccountMeter(o.maxConnections ?? 1);
  const guard = createConnectionGuard(meter);
  const progress: { k: string; pos: number }[] = [];
  const marks: string[] = [];
  const awake: string[] = [];
  const user = {
    rec: migrateUser({}),
    progress: () => undefined, isWatched: () => false,
    setProgress: async (k: string, p: { pos: number }) => { progress.push({ k, pos: p.pos }); },
    pushHistory: async () => undefined,
  };
  const c = createPlaybackController({
    createPlayer: async () => player,
    resolvers: {
      xtream: async () => xtreamResolver as unknown as PlayResolver,
      m3u: async () => m3uResolver as unknown as PlayResolver,
    },
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
    data: {
      section: () => section,
      row: async (_s, _k, i) => rowOf(i),
      // The worker's rid lookup (screens never pass an index).
      indexOf: async (ref) => Number(ref.rid) - 100,
      playCfg: async () => (o.plugin === 'm3u'
        ? { plugin: 'm3u', cfg: { url: 'https://m.example/list.m3u' }, account: 'm.example', maxConnections: 1, secrets: [] }
        : xtreamPlayCfg(o.maxConnections ?? 1)),
      user: user as never,
      setActivity: () => undefined,
    },
    lessons: createLessonStore(createMemoryKv()),
    marks: (m) => marks.push(m),
    keepAwake: { on: () => awake.push('on'), off: () => awake.push('off') },
    guard,
    ...(o.settings ? { sourceSettings: () => o.settings } : {}),
    ...(o.languages ? { languages: () => o.languages! } : {}),
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as never),
  });
  return { c, player, guard, meter, progress, marks, awake };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T20:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const rid = (s: PlayerSource) => s.url.replace(/^.*\/(\d+)\.\w+$/, '$1');
const play = async (c: ReturnType<typeof setup>['c'], i: number) => { await c.play({ ref: rowOf(i).ref, row: rowOf(i) }); await vi.advanceTimersByTimeAsync(0); };

describe('PlaybackController', () => {
  it('passes the source cfg (not the playCfg wrapper) to the real Xtream resolver', async () => {
    const { c, player } = setup();
    await play(c, 5);
    expect(c.state().status).toBe('playing');
    expect(c.state().error).toBeNull();
    // Scheme, port and sub-path as typed; credentials path-encoded; m3u8 from the detection hint.
    expect(player.loads.map((s) => s.url)).toEqual(['https://h.example:8443/sub/live/u1/p%40ss%2F1/105.m3u8']);
  });

  it('per-source settings reach the resolver cfg (format preference ts)', async () => {
    const { c, player } = setup({ settings: { formatPreference: 'ts', epgUrl: '' } });
    await play(c, 1);
    expect(player.loads[0]!.url.endsWith('/101.ts')).toBe(true);
  });

  it('the real M3U resolver plays the row locator', async () => {
    const { c, player } = setup({ plugin: 'm3u' });
    const row: RowView = { ref: { source: 'src_a', kind: 'live', rid: 7 }, name: 'M', ext: 1, loc: { k: 'url', url: 'https://cdn.example/a/7.ts' } };
    await c.play({ ref: row.ref, row });
    expect(c.state().error).toBeNull();
    expect(player.loads.map((s) => s.url)).toEqual(['https://cdn.example/a/7.ts']);
  });

  it('first CH± after play({ ref, row }) tunes the neighbour of the playing channel', async () => {
    const { c, player } = setup();
    await play(c, 5);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid)).toEqual(['105', '106']);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-1)).toEqual(['105']);
  });

  it('an isolated CH± tunes at once; a burst within 1.5 s loads only the last channel, 500 ms after the last press', async () => {
    const { c, player, marks } = setup();
    await play(c, 3);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);                                         // isolated: at once
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid)).toEqual(['103', '104']);
    for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(200); c.zap(1); } // 4 presses 200 ms apart
    await vi.advanceTimersByTimeAsync(499);
    expect(player.loads.length).toBe(2);              // still waiting
    await vi.advanceTimersByTimeAsync(2);
    expect(player.loads.map(rid)).toEqual(['103', '104', '108']);
    expect(marks.filter((m) => m === 'zap:load-called').length).toBe(3);
  });

  it('never tunes a separator row and wraps around the channel order', async () => {
    const { c, player } = setup();
    await play(c, 3);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);                                        // 3 → 1 (row 2 is a separator)
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-1)).toEqual(['101']);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(-1);                                        // 0 → 9 (wrap)
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-2)).toEqual(['100', '109']);
  });

  it('CH± walks the list on screen (setZapList) when it holds the playing channel', async () => {
    const { c, player } = setup();
    c.setZapList('src_a', [9, 4, 7]);
    await play(c, 4);
    await vi.advanceTimersByTimeAsync(5_000);
    c.zap(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map(rid).slice(-1)).toEqual(['107']);
  });

  it('one main lease per account: the previous stream is stopped and released before the next load', async () => {
    const { c, player, guard, meter } = setup();
    await play(c, 0);
    expect(guard.leases('h.example:8443')).toEqual([{ purpose: 'main' }]);
    expect(meter.streams).toBe(1);
    await play(c, 3);
    expect(player.stops).toBe(1);
    expect(guard.leases('h.example:8443').length).toBe(1);
    expect(meter.streams).toBe(1);
    await c.stop();
    expect(guard.leases('h.example:8443').length).toBe(0);
    expect(meter.streams).toBe(0);
  });

  it('stop() puts the layer back to hidden; layout() without a rect keeps the last preview box', async () => {
    const { c } = setup();
    await play(c, 1);
    c.layout('preview', { x: 900, y: 120, width: 400, height: 225 });
    c.layout('full');
    c.layout('preview');
    expect(c.rect()).toEqual({ x: 900, y: 120, width: 400, height: 225 });
    c.layout('full');
    await c.stop();
    expect(c.state().layout).toBe('hidden');
  });

  it('onRevoke → stop: another main acquire on the account revokes the controller lease', async () => {
    const { c, player, guard } = setup();
    await play(c, 0);
    const other = await guard.acquire('h.example:8443', 'main');
    await vi.advanceTimersByTimeAsync(0);
    expect(c.state().status).toBe('idle');
    expect(player.stops).toBeGreaterThanOrEqual(1);
    other.release();
  });

  it('UNSUPPORTED_* / MANIFEST_PARSE / NETWORK_GONE → one alternate-format attempt', async () => {
    const { c, player } = setup();
    player.failNext = [makeError('UNSUPPORTED_CONTAINER')];
    await play(c, 4);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.loads.map((s) => s.url.split('.').pop())).toEqual(['m3u8', 'ts']);
    expect(c.state().status).toBe('playing');
  });

  it('stream limit (NETWORK_FORBIDDEN / 458): release, retry once after 4 s, then surface stream-limit', async () => {
    const { c, player, meter } = setup();
    const limit = makeError('NETWORK_HTTP_STATUS', { params: { status: 458 } });
    player.failNext = [limit, limit];
    await play(c, 1);
    expect(meter.streams).toBe(0);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(player.loads.length).toBe(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(player.loads.length).toBe(2);
    expect(c.state().error?.params).toMatchObject({ reason: 'stream-limit' });
    expect(meter.streams).toBe(0);
  });

  it('progress is written every 10 s for VOD and on stop; keep-awake follows playback; pause/seek drive the player', async () => {
    const { c, player, progress, awake } = setup();
    const row: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 7 }, name: 'M', ext: 3, containerExt: 3 };
    await c.play({ ref: row.ref, row });
    expect(player.loads[0]!.url).toBe('https://h.example:8443/sub/movie/u1/p%40ss%2F1/7.mp4');
    player.state = Object.assign({}, player.state, { currentTime: 30, duration: 3600 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(progress).toEqual([{ k: 'src_a|movie|7', pos: 30 }]);
    c.seekBy(30);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.state.currentTime).toBe(60);
    c.togglePause();
    expect(c.state().status).toBe('paused');
    c.togglePause();
    expect(c.state().status).toBe('playing');
    player.state = Object.assign({}, player.state, { currentTime: 45 });
    await c.stop();
    expect(progress[progress.length - 1]).toEqual({ k: 'src_a|movie|7', pos: 45 });
    expect(awake.slice(0, 2)).toEqual(['on', 'off']);
    expect(awake[awake.length - 1]).toBe('off');
  });

  it('setHidden(true) stops and releases; setHidden(false) re-resolves, plays again and restores the layout', async () => {
    const { c, player, guard } = setup();
    await play(c, 4);
    c.layout('full');
    await c.setHidden(true);
    expect(guard.leases('h.example:8443').length).toBe(0);
    await c.setHidden(false);
    expect(player.loads.length).toBe(2);
    expect(rid(player.loads[player.loads.length - 1]!)).toBe('104');
    expect(c.state().layout).toBe('full');
  });

  it('audio/subtitle pickers and the default languages reach the player', async () => {
    const { c, player } = setup({ languages: { audio: 'it', text: 'en' } });
    await play(c, 1);
    player.emit('tracksChange', { video: [], audio: [{ id: 'a0', language: 'en' }, { id: 'a1', language: 'it-IT' }], text: [{ id: 't0', language: 'en', origin: 'embedded' }] } as never);
    expect(player.picks).toEqual(['a:a1', 't:t0']);
    player.emit('tracksChange', { video: [], audio: [{ id: 'a0', language: 'en' }], text: [] } as never);
    expect(player.picks.length).toBe(2);             // once per session: a manual pick is never overridden
    c.selectAudio('a0');
    c.selectText(null);
    expect(player.picks.slice(2)).toEqual(['a:a0', 't:null']);
  });

  it('canPlay answers unknown first, then notifies once every verdict landed', async () => {
    const { c } = setup();
    const mkv: RowView = { ref: { source: 'src_a', kind: 'movie', rid: 1 }, name: 'M', ext: 4, containerExt: 4 };
    const seen: number[] = [];
    c.on(() => seen.push(c.verdictRev()));
    expect(c.canPlay(mkv)).toBe('unknown');
    await vi.advanceTimersByTimeAsync(0);
    expect(c.verdictRev()).toBe(1);
    expect(seen).toContain(1);
    expect(c.canPlay(mkv)).toBe('no');
    expect(c.canPlay({ ...mkv, ext: 3, containerExt: 3 })).toBe('yes');
  });

  it('tracks emptyTracks shape stays valid', () => {
    const { c } = setup();
    expect(c.state().tracks).toEqual(emptyTracks());
  });
});
