// Search logic without UI: the debounced, abortable catalog query, channel matching and the recent searches.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Channel, Source } from '@monktv/sources';

export const DEBOUNCE_MS = 300;
/** Shorter queries do not reach the catalog (one letter matches everything). Channels match from one character. */
export const MIN_CATALOG = 2;
export const CHANNEL_LIMIT = 30;
export const RECENT_MAX = 8;

export type Outcome<T> = { value: T } | { failed: true };

export interface SearchRunner {
  /** What the user typed: the previous request is aborted now, the new one starts after DEBOUNCE_MS of rest. */
  input(text: string): void;
  /** Runs at once (a recent search was picked, the screen came back). */
  now(text: string): void;
  dispose(): void;
}

/**
 * `onQuery` runs when a query is committed (after the rest), `onResult` when its answer comes. An empty query commits at
 * once with no request. Only the newest query answers: older requests are aborted and their late answers dropped.
 */
export function createSearchRunner<T>(o: {
  run(query: string, signal: AbortSignal): Promise<T>;
  onQuery(query: string): void;
  onResult(query: string, outcome: Outcome<T>): void;
  delayMs?: number;
}): SearchRunner {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ctl: AbortController | undefined;
  let committed: string | undefined;
  const stop = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    ctl?.abort();
    ctl = undefined;
  };
  const go = (q: string): void => {
    committed = q;
    o.onQuery(q);
    if (!q) return;
    const mine = new AbortController();
    ctl = mine;
    o.run(q, mine.signal).then(
      (value) => {
        if (ctl === mine) {
          ctl = undefined;
          o.onResult(q, { value });
        }
      },
      () => {
        if (ctl === mine) {
          ctl = undefined;
          o.onResult(q, { failed: true });
        }
      },
    );
  };
  return {
    input(text) {
      const q = text.trim();
      // Same query (a space was typed): what runs keeps running.
      if (q === committed && timer === undefined) return;
      stop();
      if (!q) {
        go(q);
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        go(q);
      }, o.delayMs ?? DEBOUNCE_MS);
    },
    now(text) {
      stop();
      go(text.trim());
    },
    dispose() {
      stop();
      committed = undefined;
    },
  };
}

// ── Channels ──

/** Lower case, no accents, punctuation as spaces: 'IT| Rai 1 HD' → 'it rai 1 hd'. Keeps every script. */
export function fold(s: string): string {
  let x = s.toLowerCase();
  if (typeof x.normalize === 'function') x = x.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return x.replace(/[\s|:;,.!?'"`()[\]{}<>/\\_\-+*#@&=~^]+/g, ' ').trim();
}

export interface IndexedChannel {
  source: Source;
  channel: Channel;
  key: string;
}
export interface ChannelHit {
  source: Source;
  channel: Channel;
}

export function indexChannels(source: Source, list: readonly Channel[], adult: boolean): IndexedChannel[] {
  const out: IndexedChannel[] = [];
  for (const channel of list) if (adult || !channel.adult) out.push({ source, channel, key: ` ${fold(channel.name)}` });
  return out;
}

/**
 * Channels whose name has every word of the query (anywhere), best first: the channel number, then names that start
 * with the query, then a word that starts with it, then the rest. The user's source order and the list order are kept
 * inside each group.
 */
export function matchChannels(all: readonly IndexedChannel[], query: string, limit = CHANNEL_LIMIT): ChannelHit[] {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(' ');
  const num = /^\d+$/.test(q) ? Number(q) : undefined;
  const groups: ChannelHit[][] = [[], [], [], []];
  for (const c of all) {
    let g: number;
    if (num !== undefined && c.channel.number === num) g = 0;
    else {
      let every = true;
      for (const w of words)
        if (c.key.indexOf(w) < 0) {
          every = false;
          break;
        }
      if (!every) continue;
      g = c.key.indexOf(` ${q}`) === 0 ? 1 : c.key.indexOf(` ${words[0]}`) >= 0 ? 2 : 3;
    }
    const bucket = groups[g]!;
    if (bucket.length < limit) bucket.push({ source: c.source, channel: c.channel });
  }
  return groups[0]!.concat(groups[1]!, groups[2]!, groups[3]!).slice(0, limit);
}

// ── Recent searches ──

export interface RecentStore extends StoreApi<{ list: readonly string[]; loaded: boolean }> {
  load(): Promise<void>;
  /** Puts `query` first (case-insensitive duplicates go), keeps RECENT_MAX. */
  add(query: string): void;
  remove(query: string): void;
  clear(): void;
}

export function createRecent(kv: Kv, key = 'app:search:recent'): RecentStore {
  const store = createStore<{ list: readonly string[]; loaded: boolean }>(() => ({ list: [], loaded: false }));
  const save = (list: readonly string[]): void => {
    store.setState({ list });
    void kv.set(key, list).catch(() => undefined);
  };
  let loading: Promise<void> | undefined;
  return Object.assign(store, {
    load() {
      if (!loading) {
        loading = (async () => {
          let list: unknown;
          try {
            list = await kv.get<string[]>(key);
          } catch {
            /* storage blocked */
          }
          const saved = Array.isArray(list)
            ? list.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX)
            : [];
          // Searches made while loading come first.
          const now = store.getState().list;
          const merged = now
            .concat(saved.filter((x) => !now.some((y) => y.toLowerCase() === x.toLowerCase())))
            .slice(0, RECENT_MAX);
          store.setState({ list: merged, loaded: true });
          if (now.length) void kv.set(key, merged).catch(() => undefined);
        })();
      }
      return loading;
    },
    add(query: string) {
      const q = query.trim();
      if (!q) return;
      const low = q.toLowerCase();
      save([q].concat(store.getState().list.filter((x) => x.toLowerCase() !== low)).slice(0, RECENT_MAX));
    },
    remove(query: string) {
      save(store.getState().list.filter((x) => x !== query));
    },
    clear() {
      save([]);
    },
  });
}
