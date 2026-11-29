// Public movie results of Search: asked only after typing has paused, and shown together with their library matches, so
// the group does not change under the focus once it is there.
import { useEffect, useState } from 'react';
import type { ContentCard, ContentService, DataClient, MetaId, TitleMatch } from '../../contracts';
import { matchCards, sureOf } from '../title/library';

export const PUBLIC_DEBOUNCE_MS = 600;
export const PUBLIC_MIN_CHARS = 2;
export const PUBLIC_LIMIT = 20;

export interface PublicResults { q: string; cards: readonly ContentCard[]; matches: ReadonlyMap<MetaId, TitleMatch[]> }

/** Results for exactly this text, else undefined (typing on clears them at once; late answers are dropped). */
export function usePublicSearch(content: ContentService | undefined, data: DataClient, text: string): PublicResults | undefined {
  const q = text.trim();
  const [found, setFound] = useState<PublicResults | undefined>();
  useEffect(() => {
    if (!content || q.length < PUBLIC_MIN_CHARS) return;
    let current = true;
    const t = setTimeout(() => {
      if (!content.provider()) return;
      (async () => {
        const cards = (await content.search(q)).slice(0, PUBLIC_LIMIT);
        if (!current) return;
        const matches = await matchCards(data, cards).catch(() => new Map<MetaId, TitleMatch[]>());
        if (current) setFound({ q, cards, matches });
      })().catch(() => undefined);
    }, PUBLIC_DEBOUNCE_MS);
    return () => { current = false; clearTimeout(t); };
  }, [content, data, q]);
  return found && found.q === q ? found : undefined;
}

export interface PublicItem { t: 'public'; card: ContentCard; owned: boolean }
/** The group without the movies `isShown` already lists as library results. */
export function publicItems(r: PublicResults | undefined, isShown: (m: TitleMatch) => boolean): PublicItem[] {
  const out: PublicItem[] = [];
  for (const card of r?.cards ?? []) {
    const sure = sureOf(r!.matches.get(card.id));
    if (!sure.some(isShown)) out.push({ t: 'public', card, owned: sure.length > 0 });
  }
  return out;
}
