// The public lists of Home and their library matches. They load beside the library rows and never hold them up, and the
// series lists never hold up the movies (or the other way round).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ContentCard, ContentListId, ContentService, DataClient, MetaId, TitleMatch } from '../../contracts';
import { matchCards, stillAllowed, useLibraryRev, type Kind } from '../../features/library/library';

/** The rows in order, of those that are offered: first ARVIO's nine (MediaRepository.kt:815-826), then the others. For
 *  series, "now" is what is on the air. */
const ROWS: readonly (readonly [Kind, ContentListId])[] = [
  ['movie', 'trending'], ['series', 'trending'], ['series', 'anime'], ['movie', 'imdb'], ['series', 'imdb'], ['movie', 'digital'],
  ['movie', 'watched'], ['series', 'kdrama'], ['movie', 'upcoming'],
  ['movie', 'today'], ['series', 'today'], ['movie', 'now'], ['series', 'now'], ['movie', 'popular'], ['series', 'popular'], ['movie', 'top'], ['movie', 'featured'], ['series', 'featured'],
];
/** Fewer sure matches than this: no "Popular in your library" row. */
export const MIN_POPULAR = 4;
/** Lists that have not answered by then no longer hold up the matches of the others of their kind. */
export const LIST_WAIT_MS = 3000;

/** `cards` is undefined while the list loads; a list that failed or is empty has none. */
export interface PublicList { kind: Kind; id: ContentListId; cards?: readonly ContentCard[] }
export interface PublicLists { on: boolean; lists: readonly PublicList[] }

function offered(content: ContentService | undefined): PublicLists {
  if (!content || !content.provider()) return { on: false, lists: [] };
  const ids = { movie: content.lists('movie'), series: content.lists('series') };
  return { on: true, lists: ROWS.filter(([kind, id]) => ids[kind].indexOf(id) >= 0).map(([kind, id]) => ({ kind, id })) };
}
const same = (a: PublicList, b: PublicList): boolean => a.kind === b.kind && a.id === b.id;

export function usePublicLists(content: ContentService | undefined): PublicLists {
  const start = useMemo(() => offered(content), [content]);
  const [state, setState] = useState({ of: content, value: start });
  useEffect(() => {
    if (!content) return;
    let run = 0;
    const load = (): void => {
      const me = ++run;
      const next = offered(content);
      // After a provider change the old rows stay until the new ones are there.
      setState((s) => ({ of: content, value: s.of !== content ? next : { on: next.on, lists: next.lists.map((l) => s.value.lists.find((x) => same(x, l)) ?? l) } }));
      for (const l of next.lists) {
        const put = (cards: readonly ContentCard[]): void => {
          if (me === run) setState((s) => ({ of: s.of, value: { on: s.value.on, lists: s.value.lists.map((x) => (same(x, l) ? { ...l, cards } : x)) } }));
        };
        content.list(l.id, l.kind).then(put, () => put([]));
      }
    };
    load();
    const off = content.on(load);
    return () => { run++; off(); };
  }, [content]);
  // What another service (or none: public content is locked) has loaded is not shown.
  return state.of === content ? state.value : start;
}

export type Matches = ReadonlyMap<MetaId, TitleMatch[]>;
const NONE: Matches = new Map();
/** Matches of all the cards of one kind: one call when its lists have answered (or LIST_WAIT_MS has passed). A list that
 *  comes later adds only its new cards, one call at a time; all are asked again only when the library or the lock
 *  (useLockKey) changes. Undefined until there is an answer that may be shown. */
export function useListMatches(data: DataClient, { lists }: PublicLists, kind: Kind, lock: string): Matches | undefined {
  const rev = useLibraryRev(data);
  const mine = lists.filter((l) => l.kind === kind);
  const ids = mine.map((l) => l.id).join();
  const settled = mine.every((l) => l.cards);
  const [waited, setWaited] = useState<string | undefined>();
  useEffect(() => {
    if (settled) return;
    const t = setTimeout(() => setWaited(ids), LIST_WAIT_MS);
    return () => clearTimeout(t);
  }, [ids, settled]);
  // The same array while its lists stay the same: a list of the other kind must not ask again.
  const loaded = useRef<readonly PublicList['cards'][]>([]);
  if (loaded.current.length !== mine.length || mine.some((l, i) => l.cards !== loaded.current[i])) loaded.current = mine.map((l) => l.cards);
  const arrays = loaded.current;
  const ready = settled || waited === ids;
  const cards = useMemo(() => (ready ? arrays.reduce<ContentCard[]>((all, c) => all.concat(c ?? []), []) : undefined), [arrays, ready]);

  const [answer, setAnswer] = useState<{ lock: string; matches: Matches } | undefined>();
  /** What was found (or not: an empty array) for each card, for this library and this lock. */
  const known = useRef<{ of: readonly unknown[]; found: Map<MetaId, TitleMatch[]>; turn: Promise<void> } | undefined>(undefined);
  useEffect(() => {
    if (!cards) return;
    if (!cards.length) { setAnswer({ lock, matches: NONE }); return; }
    let live = true;
    const of = [data, rev, lock];
    let k = known.current;
    if (!k || k.of.some((x, i) => x !== of[i])) k = known.current = { of, found: new Map(), turn: Promise.resolve() };
    const { found, turn } = k;
    k.turn = turn.then(async () => {
      if (!live) return;                                     // more cards came meanwhile: the next call has these too
      const todo = cards.filter((c) => !found.has(c.id));
      if (todo.length) {
        const matches = await matchCards(data, todo, lock === 'open');
        for (const c of todo) found.set(c.id, matches.get(c.id) ?? []);
      }
      if (!live) return;
      const all = new Map<MetaId, TitleMatch[]>();
      for (const c of cards) { const m = found.get(c.id); if (m && m.length) all.set(c.id, m); }
      setAnswer({ lock, matches: all });
    }).catch(() => { if (live) setAnswer((a) => (a && stillAllowed(a.lock, lock) ? a : { lock, matches: NONE })); });
    return () => { live = false; };
  }, [data, cards, rev, lock]);
  return answer && stillAllowed(answer.lock, lock) ? answer.matches : undefined;
}
