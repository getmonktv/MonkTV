// Whether the user's sources have a title, for a card's "No source". Two levels:
// - every mounted card: what the device stores (Source.has: a list's index), never a request; a source that cannot
//   tell that way (an add-on, Jellyfin) leaves the answer unknown. Batched in one idle moment, so a first screen paints
//   first. The last 300 answers are kept.
// - the one title the user rests on (a TV card focused at rest, a card held for its menu, the title page): those
//   sources are asked too (Source.lookup: an add-on's list of streams, the server's items; never a stream), cancelled
//   when the user moves on. The last 200 answers are kept 30 minutes.
// Having no source is unknown too. Every answer is forgotten when the sources, the lists they store or the adult setting
// change (`availability.gen` then tells the cards to ask again); one new answer is told only to its title's cards.
import { createStore } from 'zustand/vanilla';
import type { Title } from '@monktv/catalog';
import type { Source, TitleQuery } from '@monktv/sources';
import { lru } from '../platform';
import { queryOf } from '../play/controller';
import { getCatalog, settings, sources } from './app';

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

/** The sources that may give this type: one that says it gives none of it is left out. */
const giving = (list: readonly Source[], t: Title): Source[] =>
  list.filter((s) => (t.type === 'movie' ? s.entry.offers?.films : s.entry.offers?.series) !== false);
const local = (s: Source, q: TitleQuery): Promise<Has> =>
  s.has ? s.has(q).catch((): Has => undefined) : Promise.resolve(undefined);

/** From the device only: a source without `has` is unknown. */
export async function hasTitle(list: readonly Source[], t: Title): Promise<Has> {
  const q = queryOf(t);
  return anyHas(await Promise.all(giving(list, t).map((s) => local(s, q))));
}

/** From the device, then, unless that settles it, from the sources that must be asked (`lookup`), all at once, with
 *  the title as `detail` gives it (the catalog's: an IMDb id a list title may lack, every translated name). */
export async function lookupTitle(
  list: readonly Source[],
  t: Title,
  signal: AbortSignal,
  detail: () => Promise<Title> = async () => t,
): Promise<Has> {
  const give = giving(list, t);
  const near = await Promise.all(give.map((s) => local(s, queryOf(t))));
  if (anyHas(near) !== undefined || !give.some((s) => !s.has && s.lookup)) return anyHas(near);
  const q = queryOf(await detail().catch(() => t));
  const far = await Promise.all(
    give.map((s, i) => (s.has || !s.lookup ? near[i] : s.lookup(q, signal).catch((): Has => undefined))),
  );
  if (signal.aborted) throw new Error('aborted');
  return anyHas(far);
}

const near = lru<string, { has: Has }>(300);
const far = lru<string, { has: Has }>(200, { ttl: 30 * 60_000 });
const asking = new Map<string, Promise<Has>>();
const told = new Map<string, Set<() => void>>();
let enabled: Promise<Source[]> | undefined;
let queue: Array<() => void> = [];

/** Bumped when every answer is forgotten. */
export const availability = createStore<{ gen: number }>(() => ({ gen: 0 }));

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  const forget = (): void => {
    near.clear();
    far.clear();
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
const list = (): Promise<Source[]> => (enabled ??= sources.enabled());

// Safari has no requestIdleCallback.
const idle = (f: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(f, { timeout: 2000 });
  else setTimeout(f, 50);
};

/** The kept answer: null when not asked yet. */
export function knownHas(t: Title): Has | null {
  const a = far.get(t.id) ?? near.get(t.id);
  return a ? a.has : null;
}

/** Tells `fn` when a title gets an answer of its own (lookupHas). */
export function onHas(id: string, fn: () => void): () => void {
  let set = told.get(id);
  if (!set) told.set(id, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (!set.size) told.delete(id);
  };
}

/** From the device only, once per title until the answers are forgotten. */
export function askHas(t: Title): Promise<Has> {
  watch();
  const kept = knownHas(t);
  if (kept !== null) return Promise.resolve(kept);
  let p = asking.get(t.id);
  if (!p) {
    const mine = (p = new Promise<void>((go) => {
      if (!queue.length)
        idle(() => {
          const q = queue;
          queue = [];
          q.forEach((f) => f());
        });
      queue.push(go);
    })
      .then(list)
      .then((l) => hasTitle(l, t))
      .catch((): Has => undefined)
      .then((a) => {
        // Answers forgotten meanwhile: this one may be stale.
        if (asking.get(t.id) === mine) {
          asking.delete(t.id);
          near.set(t.id, { has: a });
        }
        return a;
      }));
    asking.set(t.id, p);
  }
  return p;
}

/** The title the user rests on: from the device, then the sources that must be asked. Never twice in 30 minutes. */
export async function lookupHas(t: Title, signal: AbortSignal): Promise<Has> {
  watch();
  const kept = far.get(t.id);
  if (kept) return kept.has;
  const gen = availability.getState().gen;
  const a = await lookupTitle(await list(), t, signal, async () => {
    if (t.imdb) return t;
    const c = getCatalog();
    return c.knownTitle(t.id) ?? c.title(t.id, signal);
  });
  if (signal.aborted || gen !== availability.getState().gen) return a;
  far.set(t.id, { has: a });
  told.get(t.id)?.forEach((f) => f());
  return a;
}
