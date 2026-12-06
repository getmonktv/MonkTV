// Search logic without UI: the debounced, abortable queries (catalog, guide), ARVIO's ranking of the titles found,
// programme search across the sources and the recent searches (kept only once a query found something). Channels and categories are matched by the Live model (the same ranking as Live's filter).
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import { channelLabel, foldText, type Programme } from '@monktv/sources';
import type { Title } from '@monktv/catalog';
import { liveRow, shows, type LiveIndex, type LiveRow, type SourceLive } from '../live/model';

/** As ARVIO: one letter is searched too. */
export const DEBOUNCE_MS = 260;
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

// ── Ranking (ARVIO's SearchRanking) ──

/** Accents and punctuation out, & as "and", apostrophes dropped, lower case. */
const norm = (s: string): string => foldText(s.replace(/&/g, ' and ').replace(/['\u2019]/g, ''));
/** Without a leading article: English, and Italian (l', un' joined to the word). */
const bare = (s: string): string =>
  norm(s.replace(/^\s*(l|un)['\u2019]\s*/i, '')).replace(/^(the|an|a|il|lo|la|i|gli|le|un|uno|una) /, '');

/** How well a title matches, best 0: exact; exact without a leading article; starts with the query and a space; has it
 *  as whole words; has every word; starts with it; contains it; the rest. */
export function matchTier(query: string, name: string): number {
  const q = norm(query);
  const t = norm(name);
  if (t === q) return 0;
  if (bare(name) === bare(query)) return 1;
  if (t.indexOf(`${q} `) === 0) return 2;
  if (` ${t} `.indexOf(` ${q} `) >= 0) return 3;
  const words = t.split(' ');
  const want = q.split(' ').filter((w) => !!w);
  if (want.length && want.every((w) => words.indexOf(w) >= 0)) return 4;
  if (t.indexOf(q) === 0) return 5;
  if (t.indexOf(q) >= 0) return 6;
  return 7;
}

/** The titles best match first, the catalog's order kept within a tier; each title once. */
export function rankTitles(query: string, titles: readonly Title[]): Title[] {
  const seen = new Set<string>();
  return titles
    .filter((x) => !seen.has(x.id) && (seen.add(x.id), true))
    .map((x, i) => ({ x, i, k: matchTier(query, x.name) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((r) => r.x);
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
 *  (`all`: adult and hidden-group channels do not show), read from the list; `also` counts the other visible ones. The
 *  same programme on the same channel in two sources shows once. Best rank first, then on air, then start; split at
 *  now. */
export async function searchProgrammes(
  data: readonly SourceLive[],
  all: LiveIndex,
  query: string,
  now: number,
  signal: AbortSignal,
): Promise<{ onNow: ProgrammeResult[]; later: ProgrammeResult[] }> {
  if (!programmeQuery(query)) return { onNow: [], later: [] };
  const per = await Promise.all(
    data.map(async (d) => {
      if (!d.guide) return { d, hits: [], at: [] as number[][] };
      const hits = await d.guide.search(query, now, now + PROGRAMME_AHEAD, PROGRAMME_LIST * 3, signal);
      // Where each hit's channels are, those that show.
      const sid = d.source.entry.id;
      const ids = ([] as string[]).concat(...hits.map((h) => h.channelIds));
      const found = await d.list.find(ids);
      let k = 0;
      const at = hits.map((h) => h.channelIds.map(() => found[k++]!).filter((pos) => shows(all, sid, pos)));
      return { d, hits, at };
    }),
  );
  const seen = new Set<string>();
  const out: ProgrammeResult[] = [];
  for (const { d, hits, at } of per) {
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i]!,
        places = at[i]!;
      if (!places.length) continue;
      const c = await d.list.read(places[0]!);
      // A newer query took over: what this one found is not shown.
      if (signal.aborted) return { onNow: [], later: [] };
      if (!c) continue;
      const row: LiveRow = liveRow(d.source, c);
      const p = h.programme;
      const key = `${p.start}|${foldText(p.title)}|${foldText(channelLabel(row.channel).name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ row, programme: p, also: places.length - 1, rank: h.rank, onAir: p.start <= now && p.end > now });
    }
  }
  out.sort((a, b) => a.rank - b.rank || (a.onAir ? 0 : 1) - (b.onAir ? 0 : 1) || a.programme.start - b.programme.start);
  return {
    onNow: out.filter((x) => x.onAir).slice(0, PROGRAMME_LIST),
    later: out.filter((x) => x.programme.start > now).slice(0, PROGRAMME_LIST),
  };
}

// ── Recent searches ──

/** ARVIO's rule: a query of 2 characters or more is kept once it found something, on submit or when a result opens;
 *  typing alone never keeps one. Submitted before its answer, it is kept when the answer finds something. */
export function createRecentRule(add: (query: string) => void): {
  /** Submit, or a result opened. `found`: what the query shown found, undefined while it is searched. */
  remember(query: string, found: number | undefined): void;
  /** A query's answer arrived. */
  answered(query: string, found: number): void;
} {
  let pending: string | undefined;
  return {
    remember(query, found) {
      const q = query.trim();
      pending = undefined;
      if (q.length < 2) return;
      if (found === undefined) pending = q;
      else if (found > 0) add(q);
    },
    answered(query, found) {
      const q = query.trim();
      if (!pending || pending.toLowerCase() !== q.toLowerCase()) return;
      pending = undefined;
      if (found > 0) add(q);
    },
  };
}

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
