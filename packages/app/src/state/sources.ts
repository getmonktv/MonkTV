// The device's sources (Entry[] in kv 'app:sources', each profile's order in 'app:sources:order'), and the built-in
// add-ons (OpenSubtitles v3): always listed, global, switched off or on (kv 'app:addons'), never removed; they offer no
// videos, only what goes with them (subtitles). What an entry gives (`offers`) splits them: those with video are
// Play's, in the user's order (enabled()); the others only add subtitles or Home rows (extras). A source is global
// (every profile sees it) or a profile's own (`owner`); `entries` holds those the profile in use sees. Source objects
// open lazily and stay cached. Sync runs every 24 h per source while the app is shown, one source at a time, while
// nothing plays and Play is not working (setPlayWorking); a sync in a worker (web and TV builds) also beside a video
// that has played steadily for STEADY_MS, until the video stalls (then not again for RETRY_MS) or a stream opens. At
// start a source that has synced before waits STARTUP_MS: its stored lists show and the start stays light. A device whose app died twice in a row during a
// sync beside a video (memory, on a TV) syncs only while nothing plays, until the app's version changes (BESIDE_KEY).
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Playback, Status } from '@monktv/player/types';
import {
  SourceError,
  type Added,
  type Offers,
  type Source,
  type SourceEntry,
  type SourceErrorReason,
  type SourceInput,
  type SyncProgress,
} from '@monktv/sources';
import { config } from '../config';

interface SourcesApi {
  addSource(
    input: SourceInput,
    signal: AbortSignal,
    replaceId?: string,
    twins?: readonly SourceEntry[],
  ): Promise<Added>;
  removeSource(id: string): Promise<void>;
  openSource(entry: SourceEntry): Promise<Source>;
  /** The built-in add-ons, switched on (none when absent). */
  builtinAddons?(): SourceEntry[];
  /** What an entry saved without `offers` gives (absent: it plays). */
  offersOf?(entry: SourceEntry): Promise<Offers>;
  /** Where syncs run now (with a source's id, under whose rules its next one runs): only one in a worker may run
   *  beside a video. Absent or undefined: in the page. */
  syncPlace?(id?: string): 'worker' | 'page' | undefined;
}

/** It gives something to play: Play, Live TV and Search use it, in the user's order. An entry not yet known plays. */
export const playable = (e: Pick<SourceEntry, 'offers'>): boolean => e.offers?.video !== false;

/** Play may try it: switched on and gives something to play. */
export const canPlay = (e: Pick<SourceEntry, 'enabled' | 'offers'>): boolean => e.enabled && playable(e);

/** A source as kept: `owner` is the profile it belongs to; none for a global one. */
export type Entry = SourceEntry & { owner?: string };

export interface SourcesState {
  /** The sources the profile in use sees (global ones and its own), in the user's order. */
  entries: readonly Entry[];
  /** The built-in add-ons, with whether each is on. */
  builtins: readonly SourceEntry[];
  loaded: boolean;
  /** The source that syncs now. */
  syncing?: string;
  /** How far its sync is (at most 4 changes a second): read it in a small component of its own, not in a list's. */
  progress?: SyncProgress;
  /** Why the last sync of a source failed (cleared by the next one that works). Not kept across starts. */
  failed: Readonly<Record<string, SyncFailure>>;
  /** Bumped when a guide changes without a sync (its time shift): screens that show a guide read it again. */
  guides: number;
  /** When each source last synced (ms), by id. */
  lastSync: Readonly<Record<string, number>>;
}

/** 'not-ready' is find()'s only. */
export type SyncFailure = Exclude<SourceErrorReason, 'not-ready'> | 'other';

export interface SourcesStore extends StoreApi<SourcesState> {
  load(): Promise<void>;
  /** Probes and saves a source. `replace`: the one it replaces in place (keeping who it belongs to); `owner`: a new
   *  source of that profile only, none a global one. A new one that is the same as one the profile sees comes back as
   *  `{ twin }`, unsaved, unless `both` (the user keeps both). */
  add(
    input: SourceInput,
    signal: AbortSignal,
    to?: { replace?: string; owner?: string; both?: boolean },
  ): Promise<Added>;
  /** The profile in use: `entries` becomes what it sees, and a sync of a source it does not see stops. */
  setProfile(id: string): void;
  /** Makes a source the profile's own (`owner`) or global (undefined). */
  setOwner(id: string, owner: string | undefined): void;
  /** Removes every source of a profile that is removed. */
  removeOwned(owner: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Puts a source that plays at position `to` of the playable ones (the others keep their places). One write. */
  move(id: string, to: number): void;
  /** A name of the user's own (never a credential). */
  rename(id: string, name: string): void;
  /** Reads again what a source without a sync gives (an add-on's manifest) and keeps it. False when it cannot. */
  update(id: string, signal: AbortSignal): Promise<boolean>;
  /** Syncs this source now, whenever it last synced, if nothing plays (or a sync may run beside the video). False
   *  when it cannot now. */
  refresh(id: string): boolean;
  setEnabled(id: string, enabled: boolean): void;
  /** Moves every programme of the source's guide by `minutes` (rounded to 30, at most 12 h either way). */
  setGuideShift(id: string, minutes: number): Promise<void>;
  /** The opened Source of an entry (cached). */
  open(entry: SourceEntry): Promise<Source>;
  get(id: string): Promise<Source | undefined>;
  /** These entries' sources, opened, in this order. One that fails to open is left out, and so is an adult one while
   *  adult content is hidden. */
  openAll(list: readonly SourceEntry[]): Promise<Source[]>;
  /** Enabled sources that give video, openAll()'d, in the user's order. */
  enabled(): Promise<Source[]>;
  /** Those, the enabled extras with subtitles and the built-in add-ons that are on: whatever may offer subtitles. */
  withAddons(): Promise<Source[]>;
  /** Starts the sync schedule. Returns a stop function. */
  startSync(): () => void;
  /** Play works (a walk between two candidates, the in-use question) or no longer does: while it does no sync starts,
   *  though the video says nothing plays, as its next open would wait for that sync to stop. */
  setPlayWorking(working: boolean): void;
  /** Stops a running sync now (playback is about to open). Resolves once it has stopped, its requests ended (a sync in
   *  a worker is terminated past 1 s); never rejects. */
  stopSync(): Promise<void>;
}

const KEY = 'app:sources';
const SYNC_KEY = 'app:sync';
const ADDONS_KEY = 'app:addons';
const ORDER_KEY = 'app:sources:order';
const IDLE: readonly Status[] = ['idle', 'ended', 'failed'];
/** A video that plays steadily: a sync in a worker may run beside it. */
const STEADY: readonly Status[] = ['playing', 'paused'];
/** A sync starts beside a video only after it has played steadily this long, so a zap never starts one. */
const STEADY_MS = 30_000;
/** { v: app version, deaths: runs in a row that died during a sync beside a video, on: such a sync runs now }. */
const BESIDE_KEY = 'app:sync:beside';
/** After this many such deaths, no sync runs beside a video on this device until the version changes. */
const DEATHS = 2;
const DAY_MS = 24 * 3600 * 1000;
/** A sync that failed is tried again after this long. */
const RETRY_MS = 3600 * 1000;
/** After start, the automatic sync of a source that has synced before waits this long (6 min). */
const STARTUP_MS = 6 * 60 * 1000;

interface SyncEnv {
  playback: Pick<Playback, 'state' | 'subscribe'>;
  visible(): boolean;
  onVisibility(h: (v: boolean) => void): () => void;
  /** Adult content is hidden: sources that are all adult (Source.adult) are left out of openAll(). */
  hideAdult?(): boolean;
  /** A source was removed: what the user set for it elsewhere goes too. */
  removed?(id: string): void;
}

/** `name`, or 'name 2', 'name 3'… when another source has it. */
function uniqueName(name: string, entries: readonly SourceEntry[]): string {
  const taken = new Set(entries.map((e) => e.name));
  let n = name;
  for (let i = 2; taken.has(n); i++) n = `${name} ${i}`;
  return n;
}

/** Why adding, updating or syncing a source failed: a SourceError's reason ('not-ready' is find()'s only), else 'other'. */
export const reasonOf = (e: unknown): SyncFailure =>
  e instanceof SourceError && e.reason !== 'not-ready' ? e.reason : 'other';

export function createSources(kv: Kv, api: SourcesApi, env: SyncEnv): SourcesStore {
  const store = createStore<SourcesState>(() => ({
    entries: [],
    builtins: api.builtinAddons?.() ?? [],
    loaded: false,
    failed: {},
    guides: 0,
    lastSync: {},
  }));
  const isBuiltin = (id: string): boolean => store.getState().builtins.some((b) => b.id === id);
  const opened = new Map<string, Promise<Source>>();
  /** Every source of the device, oldest first; `entries` is the part the profile in use sees, in its own order. */
  let all: readonly Entry[] = [];
  let profile = '';
  /** Each profile's order of the sources it sees (ids); a source not in it follows, oldest first. */
  let orders: Record<string, string[]> = {};
  const sees = (e: Entry): boolean => !e.owner || e.owner === profile;
  const show = (): void => {
    const shown = all.filter(sees);
    const order = orders[profile];
    if (order) {
      const at = new Map(order.map((id, i) => [id, i]));
      const rank = (e: Entry): number => at.get(e.id) ?? order.length + shown.indexOf(e);
      shown.sort((a, b) => rank(a) - rank(b));
    }
    store.setState({ entries: shown });
  };
  /** Writes the device's list. */
  const save = (list: readonly Entry[]): void => {
    all = list;
    show();
    void kv.set(KEY, all).catch(() => undefined);
  };

  const openAll = async (list: readonly SourceEntry[]): Promise<Source[]> => {
    const hide = !!env.hideAdult?.();
    const out = await Promise.all(
      list.map(async (e) => {
        const s = await open(e).catch(() => undefined);
        return s && hide && s.adult && (await s.adult().catch(() => false)) ? undefined : s;
      }),
    );
    return out.filter((s): s is Source => !!s);
  };
  const plays = (): Entry[] => store.getState().entries.filter(canPlay);

  const open = (entry: SourceEntry): Promise<Source> => {
    let p = opened.get(entry.id);
    if (!p) {
      p = api.openSource(entry);
      opened.set(entry.id, p);
      p.catch(() => {
        if (opened.get(entry.id) === p) opened.delete(entry.id);
      });
    }
    return p;
  };

  // ── Sync ──
  let running: AbortController | undefined;
  /** The running sync, settled either way. */
  let ending: Promise<void> | undefined;
  let busy = false;
  /** A run was asked for while one was running: it runs again once that one ends. */
  let again = false;
  const failedAt = new Map<string, number>();
  /** Until then only sources that never synced, or that the user asked for, sync. */
  let quietUntil = 0;
  /** Sources the user asked to refresh now. */
  const due = new Set<string>();
  const setFailed = (id: string, reason: SyncFailure | undefined): void => {
    const f = { ...store.getState().failed };
    if (reason) f[id] = reason;
    else delete f[id];
    store.setState({ failed: f });
  };
  const idle = (): boolean => IDLE.indexOf(env.playback.state().status) >= 0;
  /** Since when the video has played steadily (undefined: it does not). */
  let steadySince: number | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  /** When a video stalled beside a sync, which stopped it. */
  let stalledAt = -Infinity;
  /** Runs that died during a sync beside a video, in a row, on this version (load). */
  let deaths = 0;
  /** Play works (setPlayWorking). */
  let playWorking = false;
  /** A sync (`id`'s) may run beside the video that plays now: it runs in a worker and the video is steady, not stalled
   *  lately. */
  const besideOk = (id?: string): boolean =>
    api.syncPlace?.(id) === 'worker' &&
    deaths < DEATHS &&
    steadySince !== undefined &&
    Date.now() - stalledAt >= RETRY_MS;
  /** A sync (`id`'s) may start now. One the user asked for (`asked`) does not wait for STEADY_MS. */
  const may = (asked = false, id?: string): boolean =>
    env.visible() && !playWorking && (idle() || (besideOk(id) && (asked || Date.now() - steadySince! >= STEADY_MS)));
  const stopSync = (): Promise<void> => {
    running?.abort();
    return ending ?? Promise.resolve();
  };
  const runSync = async (): Promise<void> => {
    if (busy) {
      again = true;
      return;
    }
    if (!may(due.size > 0)) return;
    busy = true;
    again = false;
    try {
      const last = (await kv.get<Record<string, number>>(SYNC_KEY).catch(() => undefined)) ?? {};
      for (const entry of store.getState().entries) {
        if (!may(due.size > 0)) break;
        const now = Date.now();
        const asked = due.delete(entry.id);
        if (
          !entry.enabled ||
          (!asked &&
            (now - (last[entry.id] ?? 0) < DAY_MS ||
              now - (failedAt.get(entry.id) ?? 0) < RETRY_MS ||
              (last[entry.id] !== undefined && now < quietUntil)))
        )
          continue;
        let source: Source;
        try {
          source = await open(entry);
        } catch (e) {
          failedAt.set(entry.id, now);
          setFailed(entry.id, reasonOf(e));
          continue;
        }
        if (!source.sync) continue;
        // Not now (its next sync runs in the page while a video plays, say): one asked for stays due.
        if (!may(asked, entry.id)) {
          if (asked) due.add(entry.id);
          continue;
        }
        const ctl = new AbortController();
        running = ctl;
        // A sync beside a video leaves a mark until it settles: one still there at load means the app died in it.
        const marked = !idle();
        const place = api.syncPlace?.(entry.id);
        store.setState({ syncing: entry.id, progress: undefined });
        try {
          if (marked) await kv.set(BESIDE_KEY, { v: config.version ?? '', deaths, on: true }).catch(() => undefined);
          const run = source.sync(ctl.signal, (p) => {
            if (running === ctl) store.setState({ progress: p });
          });
          ending = run.then(
            () => undefined,
            () => undefined,
          );
          await run;
          last[entry.id] = Date.now();
          store.setState({ lastSync: { ...last } });
          failedAt.delete(entry.id);
          setFailed(entry.id, undefined);
          await kv.set(SYNC_KEY, last).catch(() => undefined);
        } catch (e) {
          // Aborted: tried again when nothing plays (a refresh the user asked for too). Failed: after RETRY_MS.
          if (ctl.signal.aborted) {
            if (asked) due.add(entry.id);
          } else if ((e as { name?: unknown } | null)?.name === 'AbortError') {
            // Not ours: the source was removed, or its worker failed and its sync moved to the page, where it runs
            // again under the page's rules.
            if (api.syncPlace?.(entry.id) !== place) {
              due.add(entry.id);
              again = true;
            }
          } else {
            failedAt.set(entry.id, Date.now());
            setFailed(entry.id, reasonOf(e));
          }
        } finally {
          if (running === ctl) running = undefined;
          ending = undefined;
          if (marked) {
            deaths = 0;
            void kv.set(BESIDE_KEY, { v: config.version ?? '', deaths }).catch(() => undefined);
          }
          store.setState({ syncing: undefined, progress: undefined });
        }
        // Let the UI breathe between sources.
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      busy = false;
    }
    if (again) void runSync();
  };

  return Object.assign(store, {
    async load() {
      const read = <T>(k: string): Promise<T | undefined> => kv.get<T>(k).catch(() => undefined);
      const [saved, on, ord, synced, marks] = await Promise.all([
        read<Entry[]>(KEY),
        read<Record<string, boolean>>(ADDONS_KEY),
        read<Record<string, string[]>>(ORDER_KEY),
        read<Record<string, number>>(SYNC_KEY),
        read<{ v: string; deaths: number; on?: boolean }>(BESIDE_KEY),
      ]);
      // The last run died during a sync beside a video: counted, for this version only.
      const v = config.version ?? '';
      const mine = marks?.v === v ? marks : undefined;
      deaths = (mine?.deaths ?? 0) + (mine?.on ? 1 : 0);
      if (marks?.on) void kv.set(BESIDE_KEY, { v, deaths }).catch(() => undefined);
      all = saved ?? [];
      // Entries saved before `offers`: said once, saved once.
      if (api.offersOf && all.some((e) => !e.offers)) {
        all = await Promise.all(
          all.map(async (e) =>
            e.offers ? e : { ...e, offers: await api.offersOf!(e).catch(() => ({ video: true })) },
          ),
        );
        void kv.set(KEY, all).catch(() => undefined);
      }
      orders = ord ?? {};
      const flags = on ?? {};
      store.setState({
        builtins: (api.builtinAddons?.() ?? []).map((b) => (b.id in flags ? { ...b, enabled: !!flags[b.id] } : b)),
      });
      show();
      store.setState({ loaded: true, lastSync: synced ?? {} });
    },
    setProfile(id) {
      profile = id;
      show();
      const s = store.getState().syncing;
      if (s && !store.getState().entries.some((e) => e.id === s)) void stopSync();
      void runSync();
    },
    setOwner(id, owner) {
      save(
        all.map((e) => {
          if (e.id !== id) return e;
          const out: Entry = { ...e, owner };
          if (!owner) delete out.owner;
          return out;
        }),
      );
    },
    async removeOwned(owner) {
      const gone = all.filter((e) => e.owner === owner);
      if (!gone.length) return;
      const rest = { ...orders };
      delete rest[owner];
      orders = rest;
      void kv.set(ORDER_KEY, orders).catch(() => undefined);
      save(all.filter((e) => e.owner !== owner));
      for (const e of gone) {
        opened.delete(e.id);
        await api.removeSource(e.id).catch(() => undefined);
      }
    },
    async add(input, signal, { replace: replaceId, owner, both } = {}) {
      const r = await api.addSource(input, signal, replaceId, replaceId || both ? undefined : store.getState().entries);
      if ('entry' in r) {
        const list = all;
        opened.delete(r.entry.id);
        failedAt.delete(r.entry.id);
        setFailed(r.entry.id, undefined);
        // Replaced in place: its new lists are fetched now, whenever the old ones were.
        if (replaceId) due.add(r.entry.id);
        const i = list.findIndex((e) => e.id === r.entry.id);
        // A link that needs no setup any more turns on the add-on that was off only for that.
        const on = (e: Entry): boolean => e.enabled || (!!e.offers?.setup && !r.entry.offers?.setup && r.entry.enabled);
        save(
          i >= 0
            ? list.map((e) =>
                e.id === r.entry.id
                  ? { ...r.entry, enabled: on(e), name: e.name, ...(e.owner ? { owner: e.owner } : {}) }
                  : e,
              )
            : list.concat([{ ...r.entry, name: uniqueName(r.entry.name, list), ...(owner ? { owner } : {}) }]),
        );
        // A new source syncs now, if nothing plays.
        void runSync();
      }
      return r;
    },
    async remove(id) {
      if (isBuiltin(id)) return;
      if (store.getState().syncing === id) void stopSync();
      setFailed(id, undefined);
      save(all.filter((e) => e.id !== id));
      opened.delete(id);
      env.removed?.(id);
      await api.removeSource(id);
    },
    move(id, to) {
      const list = store.getState().entries;
      const plays = list.filter(playable);
      const i = plays.findIndex((e) => e.id === id);
      const j = Math.max(0, Math.min(plays.length - 1, Math.round(to)));
      if (i < 0 || i === j) return;
      const [e] = plays.splice(i, 1);
      plays.splice(j, 0, e!);
      // The playable ones take the playable slots in their new order; extras stay where they were.
      let k = 0;
      const next = list.map((x) => (playable(x) ? plays[k++]! : x));
      orders = { ...orders, [profile]: next.map((x) => x.id) };
      void kv.set(ORDER_KEY, orders).catch(() => undefined);
      show();
    },
    rename(id, name) {
      const n = name.trim().slice(0, 80);
      if (n) save(all.map((e) => (e.id === id ? { ...e, name: n } : e)));
    },
    async update(id, signal) {
      const e = all.find((x) => x.id === id);
      const s = e && (await open(e).catch(() => undefined));
      if (!s?.update) return false;
      const offers = await s.update(signal);
      opened.delete(id);
      save(
        all.map((x) =>
          x.id === id ? { ...x, offers, enabled: x.enabled || (!!x.offers?.setup && !offers.setup) } : x,
        ),
      );
      return true;
    },
    refresh(id) {
      if (!idle() && !besideOk(id)) return false;
      due.add(id);
      // A sync of another source gives way; this one runs next.
      if (store.getState().syncing && store.getState().syncing !== id) void stopSync();
      void runSync();
      return true;
    },
    setEnabled(id, enabled) {
      if (isBuiltin(id)) {
        const builtins = store.getState().builtins.map((b) => (b.id === id ? { ...b, enabled } : b));
        store.setState({ builtins });
        void kv.set(ADDONS_KEY, Object.fromEntries(builtins.map((b) => [b.id, b.enabled]))).catch(() => undefined);
        return;
      }
      save(all.map((e) => (e.id === id ? { ...e, enabled } : e)));
      if (enabled) void runSync();
    },
    async setGuideShift(id, minutes) {
      const e = store.getState().entries.find((x) => x.id === id);
      const s = e && (await open(e));
      if (!s?.setGuideShift) return;
      await s.setGuideShift(minutes);
      store.setState({ guides: store.getState().guides + 1 });
    },
    open,
    openAll,
    async get(id) {
      const e = store.getState().entries.find((x) => x.id === id);
      return e && open(e).catch(() => undefined);
    },
    enabled: () => openAll(plays()),
    async withAddons() {
      const { entries, builtins } = store.getState();
      const subs = entries.filter((e) => e.enabled && !playable(e) && e.offers?.subtitles);
      const extra = await openAll([...subs, ...builtins.filter((b) => b.enabled)]);
      return (await openAll(plays())).concat(extra);
    },
    startSync() {
      quietUntil = Date.now() + STARTUP_MS;
      void runSync();
      const quiet = setTimeout(() => void runSync(), STARTUP_MS);
      const timer = setInterval(() => {
        void runSync();
      }, RETRY_MS);
      let wasIdle = true;
      const onStatus = (st: Status): void => {
        if (STEADY.indexOf(st) < 0) {
          steadySince = undefined;
          clearTimeout(settle);
        } else if (steadySince === undefined) {
          steadySince = Date.now();
          settle = setTimeout(() => void runSync(), STEADY_MS);
        }
        const now = IDLE.indexOf(st) >= 0;
        if (now && !wasIdle) void runSync();
        wasIdle = now;
        if (now || besideOk(store.getState().syncing)) return;
        // A stall beside a sync: the video comes first, and no sync runs beside it for a while.
        if (st === 'buffering' && running && !running.signal.aborted) stalledAt = Date.now();
        void stopSync();
      };
      onStatus(env.playback.state().status);
      const offPlay = env.playback.subscribe((s) => onStatus(s.status));
      const offVis = env.onVisibility((v) => {
        if (v) void runSync();
        else void stopSync();
      });
      return () => {
        clearTimeout(quiet);
        clearTimeout(settle);
        clearInterval(timer);
        offPlay();
        offVis();
        void stopSync();
      };
    },
    setPlayWorking(working) {
      playWorking = working;
      if (!working) void runSync();
    },
    stopSync,
  } satisfies Omit<SourcesStore, keyof StoreApi<SourcesState>>);
}
