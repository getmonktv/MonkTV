// Whether the user's sources have a title, for a card's "No source": only from what the device stores (Source.has: a
// list's index), never a request and never a stream. A source that cannot tell that way (an add-on, Jellyfin) makes
// the answer unknown, and so does having no source. The last 300 answers are kept, all forgotten when the sources, the
// lists they store or the adult setting change; `availability.gen` then tells the cards to ask again.
import { createStore } from 'zustand/vanilla';
import type { Title } from '@monktv/catalog';
import type { Source } from '@monktv/sources';
import { lru } from '../platform';
import { queryOf } from '../play/controller';
import { settings, sources } from './app';

/** True: a source has it; false: none of them has it; undefined: not known. */
export type Has = boolean | undefined;

/** The sources' answers as one: true when one has it, false when every one said no, else undefined (one cannot tell,
 *  or there is no source at all). */
export function anyHas(answers: readonly Has[]): Has {
  let unknown = !answers.length;
  for (const a of answers) {
    if (a === true) return true;
    if (a === undefined) unknown = true;
  }
  return unknown ? undefined : false;
}

/** The answer of the sources that may give this type (one that says it gives none of it is left out), in Play order.
 *  One that cannot tell from the device ends it as unknown before any other is read. */
export async function hasTitle(list: readonly Source[], t: Title): Promise<Has> {
  const give = list.filter((s) => (t.type === 'movie' ? s.entry.offers?.films : s.entry.offers?.series) !== false);
  if (give.some((s) => !s.has)) return undefined;
  const q = queryOf(t);
  return anyHas(await Promise.all(give.map((s) => s.has!(q).catch((): Has => undefined))));
}

const answers = lru<string, { has: Has }>(300);
const asking = new Map<string, Promise<Has>>();
let enabled: Promise<Source[]> | undefined;

/** Bumped when every answer is forgotten. */
export const availability = createStore<{ gen: number }>(() => ({ gen: 0 }));

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  const forget = (): void => {
    answers.clear();
    asking.clear();
    enabled = undefined;
    availability.setState((s) => ({ gen: s.gen + 1 }));
  };
  // A sync that ends has stored new lists; the entries change with an added, removed, moved or switched source and
  // with another profile.
  sources.subscribe((s, p) => {
    if (s.entries !== p.entries || (p.syncing && s.syncing !== p.syncing)) forget();
  });
  settings.subscribe((s, p) => {
    if (s.showAdult !== p.showAdult) forget();
  });
}

/** The kept answer: null when not asked yet. */
export function knownHas(t: Title): Has | null {
  const a = answers.get(t.id);
  return a ? a.has : null;
}

/** Asks the sources once per title until the answers are forgotten. */
export function askHas(t: Title): Promise<Has> {
  watch();
  const kept = knownHas(t);
  if (kept !== null) return Promise.resolve(kept);
  let p = asking.get(t.id);
  if (!p) {
    const list = (enabled ??= sources.enabled());
    p = list
      .then((l) => hasTitle(l, t))
      .catch((): Has => undefined)
      .then((a) => {
        // Answers forgotten meanwhile: this one may be stale.
        if (asking.get(t.id) === p) {
          asking.delete(t.id);
          answers.set(t.id, { has: a });
        }
        return a;
      });
    asking.set(t.id, p);
  }
  return p;
}
