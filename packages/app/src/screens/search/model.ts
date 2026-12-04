// Search logic without UI: the debounced, abortable queries (catalog, guide), programme search across the sources and
// the recent searches. Channels and categories are matched by the Live model (the same ranking as Live's filter).
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import { channelLabel, foldText, type Programme } from '@monktv/sources';
import { liveKey, type allRows, type LiveRow, type SourceLive } from '../live/model';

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

// ── Programmes ──

/** Programme search needs this many characters (and not only digits: those are channel numbers). */
const PROGRAMME_MIN = 2;
/** How far ahead programmes are searched: the Schedule covers the other days. */
export const PROGRAMME_AHEAD = 24 * 3600;
/** At most this many programmes on now, and as many later. */
const PROGRAMME_LIST = 40;

/** Whether `query` searches the guide. */
export const programmeQuery = (query: string): boolean => {
  const q = foldText(query);
  return q.replace(/ /g, '').length >= PROGRAMME_MIN && !/^[\d ]+$/.test(q);
};

export interface ProgrammeResult {
  /** The first visible channel that airs it. */
  row: LiveRow;
  programme: Programme;
  /** How many other visible channels air the same block. */
  also: number;
  rank: number;
  onAir: boolean;
}

/** Every source's guide.search in parallel, [now, now + 24 h). Each hit maps to the first visible row of its channels
 *  (`all.byKey`: adult and hidden-group rows are absent); `also` counts the other visible ones. The same programme on
 *  the same channel in two sources shows once. Best rank first, then on air, then start; split at now. */
export async function searchProgrammes(
  data: readonly SourceLive[],
  all: ReturnType<typeof allRows>,
  query: string,
  now: number,
  signal: AbortSignal,
): Promise<{ onNow: ProgrammeResult[]; later: ProgrammeResult[] }> {
  if (!programmeQuery(query)) return { onNow: [], later: [] };
  const per = await Promise.all(
    data.map(async (d) =>
      d.guide
        ? { d, hits: await d.guide.search(query, now, now + PROGRAMME_AHEAD, PROGRAMME_LIST * 3, signal) }
        : { d, hits: [] },
    ),
  );
  const seen = new Set<string>();
  const out: ProgrammeResult[] = [];
  for (const { d, hits } of per) {
    for (const h of hits) {
      const rows: LiveRow[] = [];
      for (const id of h.channelIds) {
        const r = all.byKey.get(liveKey(d.source.entry.id, id));
        if (r) rows.push(r);
      }
      const row = rows[0];
      if (!row) continue;
      const p = h.programme;
      const key = `${p.start}|${foldText(p.title)}|${foldText(channelLabel(row.channel).name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ row, programme: p, also: rows.length - 1, rank: h.rank, onAir: p.start <= now && p.end > now });
    }
  }
  out.sort((a, b) => a.rank - b.rank || (a.onAir ? 0 : 1) - (b.onAir ? 0 : 1) || a.programme.start - b.programme.start);
  return {
    onNow: out.filter((x) => x.onAir).slice(0, PROGRAMME_LIST),
    later: out.filter((x) => x.programme.start > now).slice(0, PROGRAMME_LIST),
  };
}

// ── Recent searches ──

export interface RecentStore extends StoreApi<{ list: readonly string[]; loaded: boolean }> {
  load(): Promise<void>;
  /** Puts `query` first (case-insensitive duplicates go), keeps RECENT_MAX. */
  add(query: string): void;
  remove(query: string): void;
  clear(): void;
}

/** `key`: the kv key of the profile in use, read at every load; a load under another key starts from its list. */
export function createRecent(kv: Kv, key: () => string = () => 'app:search:recent'): RecentStore {
  const store = createStore<{ list: readonly string[]; loaded: boolean }>(() => ({ list: [], loaded: false }));
  /** The key the list belongs to. */
  let at: string | undefined;
  const save = (list: readonly string[]): void => {
    store.setState({ list });
    void kv.set(at ?? key(), list).catch(() => undefined);
  };
  let loading: Promise<void> | undefined;
  return Object.assign(store, {
    load() {
      const k = key();
      if (k !== at) {
        // Another profile: its own list.
        if (at !== undefined) store.setState({ list: [], loaded: false });
        at = k;
        loading = undefined;
      }
      if (!loading) {
        loading = (async () => {
          let list: unknown;
          try {
            list = await kv.get<string[]>(k);
          } catch {
            /* storage blocked */
          }
          if (at !== k) return;
          const saved = Array.isArray(list)
            ? list.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX)
            : [];
          // Searches made while loading come first.
          const now = store.getState().list;
          const merged = now
            .concat(saved.filter((x) => !now.some((y) => y.toLowerCase() === x.toLowerCase())))
            .slice(0, RECENT_MAX);
          store.setState({ list: merged, loaded: true });
          if (now.length) void kv.set(k, merged).catch(() => undefined);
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
