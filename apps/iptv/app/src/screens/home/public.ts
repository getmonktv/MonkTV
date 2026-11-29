// The public lists of Home and their library matches. They load beside the library rows and never hold them up.
import { useEffect, useMemo, useState } from 'react';
import type { ContentCard, ContentListId, ContentService, DataClient, MetaId, TitleMatch } from '../../contracts';
import { matchCards, useLibraryRev } from '../title/library';

export const LIST_ORDER: readonly ContentListId[] = ['trending', 'now', 'popular', 'top', 'featured'];
/** Fewer sure matches than this: no "Popular in your library" row. */
export const MIN_POPULAR = 4;

/** `cards` is undefined while the list loads; a list that failed or is empty has none. */
export interface PublicList { id: ContentListId; cards?: readonly ContentCard[] }
export interface PublicLists { on: boolean; lists: readonly PublicList[] }

function offered(content: ContentService | undefined): PublicLists {
  if (!content || !content.provider()) return { on: false, lists: [] };
  const ids = content.lists();
  return { on: true, lists: LIST_ORDER.filter((id) => ids.indexOf(id) >= 0).map((id) => ({ id })) };
}

export function usePublicLists(content: ContentService | undefined): PublicLists {
  const [state, setState] = useState(() => offered(content));
  useEffect(() => {
    if (!content) return;
    let run = 0;
    const load = (first: boolean): void => {
      const me = ++run;
      const next = offered(content);
      // After a provider change the old rows stay until the new ones are there.
      if (!first) setState((s) => ({ on: next.on, lists: next.lists.map((l) => s.lists.find((x) => x.id === l.id) ?? l) }));
      for (const { id } of next.lists) {
        const put = (cards: readonly ContentCard[]): void => {
          if (me === run) setState((s) => ({ on: s.on, lists: s.lists.map((l) => (l.id === id ? { id, cards } : l)) }));
        };
        content.list(id).then(put, () => put([]));
      }
    };
    load(true);
    const off = content.on(() => load(false));
    return () => { run++; off(); };
  }, [content]);
  return state;
}

const NONE: ReadonlyMap<MetaId, TitleMatch[]> = new Map();
/** Matches of all the cards, asked once when every list has answered and again only when a list or the library changes.
 *  Undefined until the first answer. */
export function useListMatches(data: DataClient, { lists }: PublicLists): ReadonlyMap<MetaId, TitleMatch[]> | undefined {
  const rev = useLibraryRev(data);
  const cards = useMemo(() => (lists.every((l) => l.cards) ? lists.reduce<ContentCard[]>((all, l) => all.concat(l.cards!), []) : undefined), [lists]);
  const [matches, setMatches] = useState<ReadonlyMap<MetaId, TitleMatch[]> | undefined>();
  useEffect(() => {
    if (!cards) return;
    if (!cards.length) { setMatches(NONE); return; }
    let live = true;
    matchCards(data, cards).then((m) => { if (live) setMatches(m); }, () => { if (live) setMatches((m) => m ?? NONE); });
    return () => { live = false; };
  }, [data, cards, rev]);
  return matches;
}
