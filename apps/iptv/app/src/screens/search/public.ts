// Public movie and series results of Search: asked only after typing has paused. Each group is shown together with its
// library matches and the series only after the movies, so nothing changes or moves under the focus once it is there.
import { useEffect, useState } from 'react';
import type { ContentCard, ContentService, DataClient, MetaId, TitleMatch } from '../../contracts';
import { matchCards, stillAllowed, sureOf, type Kind } from '../../features/library/library';

export const PUBLIC_DEBOUNCE_MS = 600;
export const PUBLIC_MIN_CHARS = 2;
export const PUBLIC_LIMIT = 20;

export interface PublicGroup { kind: Kind; cards: readonly ContentCard[]; matches: ReadonlyMap<MetaId, TitleMatch[]> }
export interface PublicResults { q: string; groups: readonly PublicGroup[] }

/** Results for exactly this text and this lock (useLockKey), else undefined (typing on clears them at once; late answers
 *  are dropped). */
export function usePublicSearch(content: ContentService | undefined, data: DataClient, text: string, lock: string): PublicResults | undefined {
  const q = text.trim();
  const [found, setFound] = useState<PublicResults & { of: ContentService; lock: string } | undefined>();
  useEffect(() => {
    if (!content || q.length < PUBLIC_MIN_CHARS) return;
    let current = true;
    const ask = async (kind: Kind): Promise<PublicGroup> => {
      const cards = (await content.search(q, kind)).slice(0, PUBLIC_LIMIT);
      if (!current) return { kind, cards: [], matches: new Map() };
      return { kind, cards, matches: await matchCards(data, cards, lock === 'open').catch(() => new Map<MetaId, TitleMatch[]>()) };
    };
    const t = setTimeout(() => {
      if (!content.provider()) return;
      const asked = [ask('movie').catch(() => undefined), ask('series').catch(() => undefined)];
      void (async () => {
        const groups: PublicGroup[] = [];
        for (const answer of asked) {
          const group = await answer;
          if (!current) return;
          if (group) setFound({ q, of: content, lock, groups: groups.concat(group) });
          if (group) groups.push(group);
        }
      })();
    }, PUBLIC_DEBOUNCE_MS);
    return () => { current = false; clearTimeout(t); };
  }, [content, data, q, lock]);
  return found && found.q === q && found.of === content && stillAllowed(found.lock, lock) ? found : undefined;
}

export type PublicItem = { t: 'public-h'; kind: Kind } | { t: 'public'; card: ContentCard; owned: boolean };
/** The groups, each title once, without those `isShown` already lists as library results. */
export function publicItems(r: PublicResults, isShown: (kind: Kind, m: TitleMatch) => boolean): PublicItem[] {
  const out: PublicItem[] = [];
  const seen = new Set<MetaId>();
  for (const { kind, cards, matches } of r.groups) {
    let head = false;
    for (const card of cards) {
      const sure = sureOf(matches.get(card.id));
      if (seen.has(card.id) || sure.some((m) => isShown(kind, m))) continue;
      seen.add(card.id);
      if (!head) out.push({ t: 'public-h', kind });
      head = true;
      out.push({ t: 'public', card, owned: sure.length > 0 });
    }
  }
  return out;
}
