// The user's sources: one ordered list (SourceEntry[] in kv 'app:sources'). Source objects open lazily and stay cached.
// Sync runs at start and every 24 h per source, only while nothing plays and the app is shown, one source at a time.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Playback, Status } from '@monktv/player/types';
import type { Added, Source, SourceEntry, SourceInput } from '@monktv/sources';

export interface SourcesApi {
  addSource(input: SourceInput, signal: AbortSignal, replaceId?: string): Promise<Added>;
  removeSource(id: string): Promise<void>;
  openSource(entry: SourceEntry): Promise<Source>;
}

export interface SourcesState {
  entries: readonly SourceEntry[];
  loaded: boolean;
  /** The source that syncs now. */
  syncing?: string;
}

export interface SourcesStore extends StoreApi<SourcesState> {
  load(): Promise<void>;
  /** Probes and saves a source; with `replaceId` it replaces that one in place. */
  add(input: SourceInput, signal: AbortSignal, replaceId?: string): Promise<Added>;
  remove(id: string): Promise<void>;
  move(id: string, by: -1 | 1): void;
  setEnabled(id: string, enabled: boolean): void;
  /** The opened Source of an entry (cached). */
  open(entry: SourceEntry): Promise<Source>;
  get(id: string): Promise<Source | undefined>;
  /** Enabled sources, opened, in the user's order. One that fails to open is left out. */
  enabled(): Promise<Source[]>;
  /** Starts the sync schedule. Returns a stop function. */
  startSync(): () => void;
  /** Stops a running sync now (playback is about to open). */
  stopSync(): void;
}

const IDLE: readonly Status[] = ['idle', 'ended', 'failed'];
const DAY_MS = 24 * 3600 * 1000;
/** A sync that failed is tried again after this long. */
const RETRY_MS = 3600 * 1000;

export interface SyncEnv {
  playback: Pick<Playback, 'state' | 'subscribe'>;
  visible(): boolean;
  onVisibility(h: (v: boolean) => void): () => void;
}

export function createSources(kv: Kv, api: SourcesApi, env: SyncEnv): SourcesStore {
  const store = createStore<SourcesState>(() => ({ entries: [], loaded: false }));
  const opened = new Map<string, Promise<Source>>();
  const KEY = 'app:sources', SYNC_KEY = 'app:sync';
  const save = (entries: readonly SourceEntry[]): void => {
    store.setState({ entries });
    void kv.set(KEY, entries).catch(() => undefined);
  };
  const open = (entry: SourceEntry): Promise<Source> => {
    let p = opened.get(entry.id);
    if (!p) {
      p = api.openSource(entry);
      opened.set(entry.id, p);
      p.catch(() => { if (opened.get(entry.id) === p) opened.delete(entry.id); });
    }
    return p;
  };

  // ── Sync ──
  let running: AbortController | undefined;
  let busy = false;
  const failedAt = new Map<string, number>();
  const idle = (): boolean => IDLE.indexOf(env.playback.state().status) >= 0;
  const may = (): boolean => idle() && env.visible();
  const stopSync = (): void => { running?.abort(); };
  const runSync = async (): Promise<void> => {
    if (busy || !may()) return;
    busy = true;
    try {
      let last: Record<string, number> = {};
      try { last = (await kv.get<Record<string, number>>(SYNC_KEY)) ?? {}; } catch { /* first run */ }
      for (const entry of store.getState().entries) {
        if (!may()) break;
        const now = Date.now();
        if (!entry.enabled || now - (last[entry.id] ?? 0) < DAY_MS || now - (failedAt.get(entry.id) ?? 0) < RETRY_MS) continue;
        let source: Source;
        try { source = await open(entry); } catch { failedAt.set(entry.id, now); continue; }
        if (!source.sync || !may()) continue;
        const ctl = new AbortController();
        running = ctl;
        store.setState({ syncing: entry.id });
        try {
          await source.sync(ctl.signal);
          last[entry.id] = Date.now();
          await kv.set(SYNC_KEY, last).catch(() => undefined);
        } catch {
          // Aborted: tried again when nothing plays. Failed: after RETRY_MS.
          if (!ctl.signal.aborted) failedAt.set(entry.id, Date.now());
        } finally {
          if (running === ctl) running = undefined;
          store.setState({ syncing: undefined });
        }
        // Let the UI breathe between sources.
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      busy = false;
    }
  };

  return Object.assign(store, {
    async load() {
      let entries: SourceEntry[] | undefined;
      try { entries = await kv.get<SourceEntry[]>(KEY); } catch { /* storage blocked */ }
      store.setState({ entries: entries ?? [], loaded: true });
    },
    async add(input: SourceInput, signal: AbortSignal, replaceId?: string) {
      const r = await api.addSource(input, signal, replaceId);
      if ('entry' in r) {
        const list = store.getState().entries;
        opened.delete(r.entry.id);
        failedAt.delete(r.entry.id);
        const i = list.findIndex((e) => e.id === r.entry.id);
        save(i >= 0 ? list.map((e) => (e.id === r.entry.id ? { ...r.entry, enabled: e.enabled } : e)) : list.concat([r.entry]));
        // A new source syncs now, if nothing plays.
        void runSync();
      }
      return r;
    },
    async remove(id: string) {
      if (store.getState().syncing === id) stopSync();
      save(store.getState().entries.filter((e) => e.id !== id));
      opened.delete(id);
      await api.removeSource(id);
    },
    move(id: string, by: -1 | 1) {
      const list = store.getState().entries.slice();
      const i = list.findIndex((e) => e.id === id), j = i + by;
      if (i < 0 || j < 0 || j >= list.length) return;
      const [e] = list.splice(i, 1);
      list.splice(j, 0, e!);
      save(list);
    },
    setEnabled(id: string, enabled: boolean) {
      save(store.getState().entries.map((e) => (e.id === id ? { ...e, enabled } : e)));
      if (enabled) void runSync();
    },
    open,
    async get(id: string) {
      const e = store.getState().entries.find((x) => x.id === id);
      if (!e) return undefined;
      try { return await open(e); } catch { return undefined; }
    },
    async enabled() {
      const list = store.getState().entries.filter((e) => e.enabled);
      const out = await Promise.all(list.map((e) => open(e).catch(() => undefined)));
      return out.filter((s): s is Source => !!s);
    },
    startSync() {
      void runSync();
      const timer = setInterval(() => { void runSync(); }, RETRY_MS);
      let wasIdle = idle();
      const offPlay = env.playback.subscribe((s) => {
        const now = IDLE.indexOf(s.status) >= 0;
        if (!now) stopSync();
        else if (!wasIdle) void runSync();
        wasIdle = now;
      });
      const offVis = env.onVisibility((v) => { if (v) void runSync(); else stopSync(); });
      return () => { clearInterval(timer); offPlay(); offVis(); stopSync(); };
    },
    stopSync,
  });
}
