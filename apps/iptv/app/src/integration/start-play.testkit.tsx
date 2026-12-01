// The whole app in a test: the real Shell, screens, nav and PlaybackController over synthetic data, a panel that answers as
// told, and a player that counts its open streams (one that is still closing is open). Not imported by app code.
import { act, cleanup } from '@testing-library/react';
import { makeError, type PlayerError, type PlayerSource, type PlayerState } from '@monktv/player-core';
import { createLessonStore, createMemoryKv, type PlayResolver } from '@monktv/source-core';
import { vi } from 'vitest';
import type { ItemRef, MediaKind, RowView, SectionView } from '../contracts';
import { isBlocked } from '../data/access';
import { createNavStore } from '../nav/store';
import { createPlaybackController, type ControllerDeps, type PlayerLike } from '../player/controller';
import { Shell, type ShellProps } from '../shell/Shell';
import { FAKE_SOURCE_ID } from '../testing/fake-data';
import { harness, installLayout, renderWith } from '../screens/live/testkit';
import { PREF } from '../settings/prefs';

export const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const wait = (ms: number) => (ms ? new Promise<void>((r) => { setTimeout(r, ms); }) : Promise.resolve());
const aborted = () => makeError('ABORTED', {});

/** How long each service takes (ms, read at every use) and what the account has. */
export interface Timing {
  stop: number; load: number; admit: number;
  /** Row reads of the screens, and of CH± in the controller. */
  row(): number; tuneRow(): number; index(): number;
  max: number; others: number;
  /** The error of the stream that opens now, if it fails. */
  fails?: () => PlayerError | undefined;
  /** load() is called (the controller's last step: only an abort stops it now), and then its stream opens. */
  onLoad?: (rid: number) => void;
  onOpen?: (rid: number) => void;
  /** The panel answered: the streams it counts. */
  onAnswer?: (active: number) => void;
}

/** The player as the controller sees it: one stream, whose close takes `stop` ms; an aborted load never opens it. */
class SimPlayer {
  /** Open streams, and the rid of each one opened. */
  open = 0;
  readonly opened: number[] = [];
  /** The rid of the stream that plays or opens (not one that closes). */
  now: number | undefined;
  private token = 0;
  private closing: Promise<void> | undefined;
  private st = { status: 'idle', currentTime: 0, duration: NaN };
  private readonly subs = new Map<string, (p: unknown) => void>();
  constructor(private readonly t: Timing) {}
  attach(): void { /* no element */ }
  on(e: string, cb: (p: unknown) => void) { this.subs.set(e, cb); return () => undefined; }
  getState() { return this.st as unknown as PlayerState; }
  emit(e: string, p: unknown): void { this.subs.get(e)?.(p); }
  status(status: string): void { const previous = this.st.status; this.st = { ...this.st, status }; if (status !== previous) this.emit('statusChange', { status, previous }); }
  private close(): Promise<void> {
    if (this.now === undefined) return this.closing ?? Promise.resolve();
    this.now = undefined;
    return this.closing = wait(this.t.stop).then(() => { this.open--; this.closing = undefined; });
  }
  private async fail(e: PlayerError): Promise<void> {
    const token = this.token;
    await this.close();
    if (token !== this.token) return;
    this.status('error');
    this.emit('error', e);
  }
  async load(src: PlayerSource, o?: { signal?: AbortSignal }): Promise<void> {
    const token = ++this.token;
    const gone = () => token !== this.token || !!o?.signal?.aborted;
    const rid = Number(src.url.replace(/\D/g, ''));
    this.t.onLoad?.(rid);
    await this.close();
    if (gone()) throw aborted();
    this.status('loading');
    await wait(this.t.load);
    if (gone()) throw aborted();
    this.open++;
    this.now = rid;
    this.opened.push(rid);
    this.t.onOpen?.(rid);
    o?.signal?.addEventListener('abort', () => { if (token === this.token) void this.close(); }, { once: true });
    const e = this.t.fails?.();
    await wait(this.t.load);
    if (gone()) throw aborted();
    if (e) { await this.fail(e); throw e; }
    this.st = { ...this.st, currentTime: 100, duration: src.live ? Infinity : 3600 };
    this.status('playing');
  }
  async stop(): Promise<void> { const token = ++this.token; await this.close(); if (token === this.token) this.status('idle'); }
  async play(): Promise<void> { if (this.now !== undefined) this.status('playing'); }
  pause(): void { if (this.now !== undefined) this.status('paused'); }
  async seek(): Promise<void> { /* nothing */ }
  selectAudioTrack(): void { /* nothing */ }
  selectTextTrack(): void { /* nothing */ }
  async canPlay() { return { verdict: 'yes' }; }
  /** The stream that plays fails with `e`, or ends. False when nothing plays. */
  drop(e: PlayerError): boolean { if (this.st.status !== 'playing') return false; void this.fail(e); return true; }
  end(): boolean { if (this.st.status !== 'playing') return false; this.status('ended'); return true; }
}

/** Loads the Shell's lazy screens. Call it in beforeAll: they cannot load under fake timers. */
export async function loadScreens(): Promise<void> {
  installLayout();
  await Promise.all([import('../screens/player/index'), import('../screens/home/index'), import('../screens/guide/index'), import('../screens/search/index'), import('../screens/detail/index')]);
}

/** The app on Live with favourites 1003, 1004 and 1006. */
export async function startApp(o: Partial<Timing> & { previews?: boolean; screen?: 'live' | 'home' } = {}) {
  const t: Timing = { stop: 0, load: 0, admit: 0, row: () => 0, tuneRow: () => 0, index: () => 0, max: 5, others: 0, ...o };
  const h = harness();
  const player = new SimPlayer(t);
  // ── A catalogue that a refresh reorders: row i is row at[i] of the fake one ──
  const fake = h.data.section(FAKE_SOURCE_ID, 'live')!, fakeRow = h.data.row.bind(h.data), fakeIndex = h.data.indexOf.bind(h.data);
  const otherSection = h.data.section.bind(h.data);
  let at = Array.from({ length: fake.count }, (_, i) => i), live: SectionView = fake;
  const readRow = async (source: string, kind: MediaKind, i: number, ms: number): Promise<RowView> => {
    if (kind !== 'live') { await wait(ms); return fakeRow(source, kind, i); }
    await wait(ms);                                       // answered from the catalogue of that moment
    return fakeRow(source, kind, at[i]!);
  };
  const indexOf = async (ref: ItemRef): Promise<number> => {
    await wait(t.index());
    const i = await fakeIndex(ref);
    return ref.kind === 'live' ? at.indexOf(i) : i;
  };
  Object.assign(h.data, {
    section: (source: string, kind: MediaKind) => (kind === 'live' ? live : otherSection(source, kind)),
    row: (source: string, kind: MediaKind, i: number) => readRow(source, kind, i, t.row()),
    indexOf, warnings: () => [], thread: () => undefined, setActivity: () => undefined,
  });
  const refresh = async (by: number): Promise<void> => {
    const n = fake.count;
    at = at.map((_, i) => at[(i + by + n) % n]!);
    const now = at, to: number[] = [];
    now.forEach((old, i) => { to[old] = i; });
    live = {
      ...fake, name: (i) => fake.name(now[i]!), icon: (i) => fake.icon(now[i]!), flags: fake.flags.map((_, i) => fake.flags[now[i]!]!),
      num: Uint32Array.from(now, (x) => fake.num![x]!), members: (c) => Uint32Array.from(fake.members(c), (x) => to[x]!).sort(),
      order: () => Uint32Array.from(now, (_, i) => i),
    };
    await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); });
  };
  for (const rid of [1003, 1004, 1006]) await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|${rid}`, true);

  // ── The controller ──
  const x = { leases: 0, revoke: (): boolean => false };
  const deps = {
    createPlayer: async () => player as unknown as PlayerLike,
    resolvers: { fake: async () => ({ plugin: 'fake', resolve: async (q: { row: RowView }) => ({ url: `https://h.example/${q.row.ref.rid}`, live: q.row.ref.kind === 'live' }) }) as unknown as PlayResolver },
    target: h.services.target,
    data: {
      section: h.data.section, indexOf, user: h.data.user, setActivity: () => undefined,
      row: (source, kind, i) => readRow(source, kind, i, t.tuneRow()),
      accountIds: async () => [],
      playCfg: async () => ({ plugin: 'fake', cfg: {}, account: 'acc', maxConnections: t.max, canAdmit: true }),
      admit: async () => { await wait(t.admit); const active = t.others + player.open; t.onAnswer?.(active); return { active, max: t.max }; },
    },
    blocked: (source, i) => isBlocked(h.data, source, 'live', i),
    guard: { get inUse() { return x.leases; }, leases: () => [], acquire: async () => {
      let held = true;
      x.leases++;
      const release = () => { if (held) { held = false; x.leases--; } };
      return { release, onRevoke: (cb: () => void) => { x.revoke = () => { if (!held) return false; release(); cb(); return true; }; } };
    } } as never,
    lessons: createLessonStore(createMemoryKv()), marks: () => undefined, keepAwake: { on() {}, off() {} },
    network: { online: () => true, waitOnline: async () => true },
  } satisfies ControllerDeps;
  const playback = createPlaybackController(deps);
  h.services = { ...h.services, playback };
  const services = { ...h.services, settings: { get: (k: string) => (k === PREF.previews ? o.previews : undefined), on: () => () => undefined } };
  const nav = createNavStore(o.screen ?? 'live');
  renderWith(h, <Shell services={services as unknown as ShellProps['services']} nav={nav} />);
  await flush(100);
  const entry = () => nav.getState().stack[nav.getState().stack.length - 1]!;
  return {
    h, t, x, player, playback, nav, refresh, entry, top: () => entry().screen,
    section: () => live, ridAt: (i: number) => 1000 + at[i]!, indexOfRid: (rid: number) => at.indexOf(rid - 1000),
    hide: async (hidden: boolean) => { await act(async () => { void playback.setHidden(hidden); }); },
    go: async (f: () => void) => { await act(async () => { f(); }); await flush(1); },
    close: () => { cleanup(); vi.clearAllTimers(); },
  };
}
export type App = Awaited<ReturnType<typeof startApp>>;
