// Search logic without UI: the debounced, abortable queries (catalog, guide), the ranking of the titles found,
// programme search across the sources and the recent searches (kept only once a query found something). Channels and
// categories are matched by the Live model (the same ranking as Live's filter).
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import { channelLabel, foldText, type Channel, type GuideHit, type Programme } from '@monktv/sources';
import type { Title } from '@monktv/catalog';
import { liveRow, shows, type LiveIndex, type LiveRow, type SourceLive } from '../../live/model';

/** One letter is searched too. */
export const DEBOUNCE_MS = 260;
export const CHANNEL_LIMIT = 30;
const RECENT_MAX = 8;

export type Outcome<T> = { value: T } | { failed: true };

interface SearchRunner {
  /** What the user typed: the previous request is aborted now, the new one starts after DEBOUNCE_MS of rest. */
  input(text: string): void;
  /** Runs at once (a recent search was picked, the screen came back). */
  now(text: string): void;
  dispose(): void;
}

/**
 * `onQuery`, if given, runs when a query is committed (after the rest), `onResult` when its answer comes. An empty
 * query commits at once with no request. Only the newest query answers: older requests are aborted and their late
 * answers dropped.
 */
export function createSearchRunner<T>(o: {
  run(query: string, signal: AbortSignal): Promise<T>;
  onQuery?(query: string): void;
  onResult(query: string, outcome: Outcome<T>): void;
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
    o.onQuery?.(q);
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
      }, DEBOUNCE_MS);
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

// ── Ranking ──

/** How a query and a name are compared: "&" reads as "and" and apostrophes join their letters ("Jodorowsky's" and
 * "Jodorowskys" are one word), then the shared folding drops case, accents and punctuation. */
const plain = (text: string): string => foldText(text.split('&').join(' and ').replace(APOSTROPHE_RE, ''));
const APOSTROPHE_RE = /[\u0027\u2019]/g;

/** An Italian article elided onto the next word, at the very start ("L'amica", "Un'altra"). */
const ELIDED = /^\s*(?:un|l)[\u0027\u2019]\s*/i;
const ARTICLES = new Set(['the', 'an', 'a', 'il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'uno', 'una']);

/** The plain form without its leading article, so "Matrix" finds "The Matrix" and "amica geniale" "L'amica geniale".
 * A lone article stays: "The" is a title of its own. */
function withoutArticle(text: string): string {
  const folded = plain(text.replace(ELIDED, ''));
  const space = folded.indexOf(' ');
  return space > 0 && ARTICLES.has(folded.slice(0, space)) ? folded.slice(space + 1) : folded;
}

/** How well `name` matches `query`, 0 best to 7 none: the same name; the same once a leading article goes; the name
 * opens with the query's words; has them together; has them all in any order; opens with the query mid-word; has it
 * anywhere. */
export function matchTier(query: string, name: string): number {
  const q = plain(query);
  const n = plain(name);
  const nameWords = n.split(' ');
  const queryWords = q === '' ? [] : q.split(' ');
  // Each test in tier order; the first that holds names the tier, and none holding is the last one.
  const tiers: (() => boolean)[] = [
    () => n === q,
    () => withoutArticle(name) === withoutArticle(query),
    () => n.slice(0, q.length + 1) === q + ' ',
    () => (' ' + n + ' ').indexOf(' ' + q + ' ') >= 0,
    () => queryWords.length > 0 && queryWords.every((w) => nameWords.indexOf(w) >= 0),
    () => n.slice(0, q.length) === q,
    () => n.indexOf(q) >= 0,
  ];
  const tier = tiers.findIndex((holds) => holds());
  return tier < 0 ? tiers.length : tier;
}

/** My library's titles whose name or original name has every word typed (anywhere), in the list's order; none when only
 *  punctuation was typed. */
export function libraryMatches(query: string, titles: readonly Title[]): Title[] {
  const words = plain(query).split(' ').filter(Boolean);
  if (!words.length && query.trim()) return [];
  return titles.filter((t) => {
    const hay = [t.name, t.originalName]
      .filter((x): x is string => !!x)
      .map(plain)
      .join(' ');
    return words.every((w) => hay.indexOf(w) >= 0);
  });
}

/** The titles best match first (by name or original name, as the catalog finds both), each once (its first place wins),
 * the catalog's order kept within a tier. Buckets rather than sort(): older TV engines do not keep equal items in
 * order. */
export function rankTitles(query: string, titles: readonly Title[]): Title[] {
  const tiers: Title[][] = [[], [], [], [], [], [], [], []];
  const seen = new Set<string>();
  for (const title of titles) {
    if (seen.has(title.id)) continue;
    seen.add(title.id);
    const byName = matchTier(query, title.name);
    const tier = title.originalName ? Math.min(byName, matchTier(query, title.originalName)) : byName;
    tiers[tier]!.push(title);
  }
  return ([] as Title[]).concat(...tiers);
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

interface HitWindow {
  from: number;
  to: number;
  limit: number;
  keep?: (p: Programme) => boolean;
  on?: (c: Channel, p: Programme) => boolean;
}

/** One source's best `limit` hits among the channels that show. */
async function shownHits(
  d: SourceLive,
  all: LiveIndex,
  query: string,
  window: HitWindow,
  signal: AbortSignal,
): Promise<{ hit: GuideHit; channel: Channel; places: number }[]> {
  if (!d.guide) return [];
  const sid = d.source.entry.id;
  const { on } = window;
  // The guide's limit counts channels that do not show too (hidden and locked groups, adult ones, those `on` refuses):
  // with too few left it is asked for more, which only goes over the programmes it holds again.
  for (let limit = window.limit; ; limit *= 4) {
    const hits = await d.guide.search(query, window.from, window.to, limit, signal, window.keep);
    const found = await d.list.find(hits.flatMap((h) => h.channelIds));
    let k = 0;
    const placed = hits
      .map((hit) => ({ hit, at: hit.channelIds.map(() => found[k++]!).filter((pos) => shows(all, sid, pos)) }))
      .filter((x) => x.at.length > 0);
    const best = on ? placed : placed.slice(0, window.limit);
    // Each hit's first channel (with `on`, all of them) read once, in list order: a page is read once, not once per hit.
    const chans = new Map<number, Channel | undefined>();
    for (const pos of best.flatMap(({ at }) => (on ? at : at[0]!)).sort((x, y) => x - y)) {
      if (chans.has(pos)) continue;
      chans.set(pos, await d.list.read(pos));
      if (signal.aborted) return [];
    }
    const out = best.flatMap(({ hit, at }) => {
      const channel = on ? at.map((pos) => chans.get(pos)).find((c) => c && on(c, hit.programme)) : chans.get(at[0]!);
      return channel ? [{ hit, channel, places: at.length }] : [];
    });
    if (hits.length < limit || out.length >= window.limit) return out.slice(0, window.limit);
  }
}

/** Every source's guide.search in parallel over [from, to), the hits `keep` accepts. Each maps to the first visible row
 *  of its channels (`all`: adult and hidden-group channels do not show, nor count in `limit`), read from the list; `also`
 *  counts the other visible ones; with `on`, the first it accepts. The same programme on the same channel in two sources
 *  shows once. Best rank first, then on air at `now`, then start. [] when `signal` aborted. */
export async function programmeHits(
  data: readonly SourceLive[],
  all: LiveIndex,
  query: string,
  now: number,
  window: HitWindow,
  signal: AbortSignal,
): Promise<ProgrammeResult[]> {
  const per = await Promise.all(data.map((d) => shownHits(d, all, query, window, signal)));
  // A newer query took over: what this one found is not shown.
  if (signal.aborted) return [];
  const seen = new Set<string>();
  const out: ProgrammeResult[] = [];
  per.forEach((found, i) => {
    for (const { hit, channel, places } of found) {
      const p = hit.programme;
      const row: LiveRow = liveRow(data[i]!.source, channel);
      const key = `${p.start}|${foldText(p.title)}|${foldText(channelLabel(row.channel).name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ row, programme: p, also: places - 1, rank: hit.rank, onAir: p.start <= now && p.end > now });
    }
  });
  out.sort((a, b) => a.rank - b.rank || (a.onAir ? 0 : 1) - (b.onAir ? 0 : 1) || a.programme.start - b.programme.start);
  return out;
}

/** The programmes whose title has every word of `query`, [now, now + 24 h), split at now. */
export async function searchProgrammes(
  data: readonly SourceLive[],
  all: LiveIndex,
  query: string,
  now: number,
  signal: AbortSignal,
): Promise<{ onNow: ProgrammeResult[]; later: ProgrammeResult[] }> {
  if (!programmeQuery(query)) return { onNow: [], later: [] };
  const window = { from: now, to: now + PROGRAMME_AHEAD, limit: PROGRAMME_LIST * 3 };
  const out = await programmeHits(data, all, query, now, window, signal);
  return {
    onNow: out.filter((x) => x.onAir).slice(0, PROGRAMME_LIST),
    later: out.filter((x) => x.programme.start > now).slice(0, PROGRAMME_LIST),
  };
}

// ── Recent searches ──

/** When a query becomes a recent search: once the user commits to it (submits it or opens a result) and it found
 * something. Typing alone never keeps one, nor does a single letter. `add` goes to the store, which handles order and
 * duplicates. */
export function createRecentRule(add: (query: string) => void) {
  // A query committed to before its answer came: kept if that answer finds something.
  let waiting: string | undefined;
  return {
    /** `found`: what the query on screen shows, undefined while its answer is pending. */
    remember(query: string, found: number | undefined): void {
      const kept = query.trim();
      const long = kept.length >= 2;
      waiting = long && found === undefined ? kept : undefined;
      if (long && found !== undefined && found > 0) add(kept);
    },
    /** An answer arrived; only the waiting query's own answer counts, whatever its letter case. */
    answered(query: string, found: number): void {
      const answered = query.trim();
      const mine = waiting !== undefined && waiting.toLowerCase() === answered.toLowerCase();
      if (!mine) return;
      waiting = undefined;
      if (found > 0) add(answered);
    },
  };
}

export interface RecentStore extends StoreApi<{ list: readonly string[]; loaded: boolean }> {
  load(): Promise<void>;
  /** Puts `query` first (case-insensitive duplicates go), keeps RECENT_MAX. */
  add(query: string): void;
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
    clear() {
      save([]);
    },
  });
}
