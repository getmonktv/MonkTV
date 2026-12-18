// Whether the user's sources have a title, for a card's "No source" and for lists that hide what none has. Two levels:
// - every mounted card, and every title of a list while Hide unavailable is on: what the device stores (Source.has: a
//   list's index), never a request; a source that cannot tell that way (an add-on, Jellyfin) leaves the answer unknown.
//   Batched in one idle moment, so a first screen paints first (a list waiting for its titles, at once). The last 4000
//   answers are kept (a Home of rows and a grid paged deep).
// - the one title the user rests on (a TV card focused at rest, a card held for its menu, the title page): those
//   sources are asked too (Source.lookup: an add-on's list of streams, the server's items; never a stream), cancelled
//   when the user moves on. The last 200 answers are kept 30 minutes.
// Having no source is unknown too. Every answer is forgotten when the sources, the lists they store or the adult setting
// change (`availability.gen` then tells the cards to ask again); one new answer is told only to its title's cards.
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Title } from '@monktv/catalog';
import type { Source, TitleQuery } from '@monktv/sources';
import { lru } from '../platform';
import { whenIdle } from '../ui/keyRest';
import { queryOf } from '../play/controller';
import { getCatalog, settings, sources } from './app';

/** True: a source has it; false: none of them has it; undefined: not known. */
type Has = boolean | undefined;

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

const near = lru<string, { has: Has }>(4000);
const far = lru<string, { has: Has }>(200, { ttl: 30 * 60_000 });
const counts = lru<string, { n: number | undefined }>(200, { ttl: 30 * 60_000 });
const asking = new Map<string, Promise<Has>>();
const told = new Map<string, Set<() => void>>();
let enabled: Promise<Source[]> | undefined;
let queue: Array<() => void> = [];

/** `gen`: bumped when every answer is forgotten. `known`: bumped when answers a list waits for have come. */
export const availability = createStore<{ gen: number; known: number }>(() => ({ gen: 0, known: 0 }));

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  const forget = (): void => {
    near.clear();
    far.clear();
    counts.clear();
    asking.clear();
    waited.clear();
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

/** `f` on the next tick, once however many times it is asked for before then. */
const nextTick = (f: () => void): (() => void) => {
  let on = false;
  return () => {
    if (on) return;
    on = true;
    setTimeout(() => {
      on = false;
      f();
    }, 0);
  };
};
const flush = (): void => {
  const q = queue;
  queue = [];
  q.forEach((f) => f());
};
/** A list waits: the batch goes now, not at the next idle moment. */
const flushSoon = nextTick(flush);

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
  const kept = near.get(t.id);
  if (kept) return Promise.resolve(kept.has);
  let p = asking.get(t.id);
  if (!p) {
    const mine = (p = new Promise<void>((go) => {
      if (!queue.length) whenIdle(flush, 2000, 50);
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
          if (waited.delete(t.id)) wake();
        }
        return a;
      }));
    asking.set(t.id, p);
  }
  return p;
}

/** The title with its IMDb id, which a list title may lack (the catalog's detail). */
const withImdb = async (t: Title, signal: AbortSignal): Promise<Title> => {
  if (t.imdb) return t;
  const c = getCatalog();
  return c.knownTitle(t.id) ?? c.title(t.id, signal);
};

/** The title the user rests on: from the device, then the sources that must be asked. Never twice in 30 minutes. */
export async function lookupHas(t: Title, signal: AbortSignal): Promise<Has> {
  watch();
  const kept = far.get(t.id);
  if (kept) return kept.has;
  const gen = availability.getState().gen;
  const a = await lookupTitle(await list(), t, signal, () => withImdb(t, signal));
  if (signal.aborted || gen !== availability.getState().gen) return a;
  far.set(t.id, { has: a });
  told.get(t.id)?.forEach((f) => f());
  return a;
}

/** The title page: how many of the sources have it ("Sources · 3"), every one asked (the device's index, else
 *  `lookup`; never a stream); undefined while one cannot tell. Its answer is the title's too. Never twice in 30
 *  minutes. */
export async function countHas(t: Title, signal: AbortSignal): Promise<number | undefined> {
  watch();
  const kept = counts.get(t.id);
  if (kept) return kept.n;
  const gen = availability.getState().gen;
  const give = giving(await list(), t);
  const q = queryOf(await withImdb(t, signal).catch(() => t));
  const answers = await Promise.all(
    give.map((s): Promise<Has> => (s.has || !s.lookup ? local(s, q) : s.lookup(q, signal).catch(() => undefined))),
  );
  if (signal.aborted) throw new Error('aborted');
  const n = !answers.length || answers.includes(undefined) ? undefined : answers.filter(Boolean).length;
  if (gen !== availability.getState().gen) return n;
  counts.set(t.id, { n });
  far.set(t.id, { has: anyHas(answers) });
  told.get(t.id)?.forEach((f) => f());
  return n;
}

// ── Lists without the titles none of the sources has (Settings › Sources › Hide unavailable) ──
// A list is filtered as data, before it shows: it asks the device about every title it holds (not only the cards
// drawn) and shows them once they are known, so no card goes once shown. Only the device's answers hide; a title the
// device cannot tell about (an add-on, a server, no source, before a first sync) stays, and an answer from the network
// (lookupHas, the title rested on) never takes a card from under the focus or the finger.

/** Titles some list waits for: their answers wake the lists (`known`), once per batch. */
const waited = new Set<string>();
const wake = nextTick(() => availability.setState((s) => ({ known: s.known + 1 })));

/** Each list's answer, by the list itself, with the answers' generation. */
const shownOf = new WeakMap<readonly Title[], { gen: number; out: readonly Title[] }>();
/** Answers shown while some of their list's titles are still asked. */
const partial = new WeakSet<readonly Title[]>();
/** The last list answered, by its first title: a list that starts with all of it grew from it (a page joined it, with
 *  the same titles); a new list (another row, a new search) brings titles of its own. */
const lastOf = new WeakMap<Title, readonly Title[]>();
const grewFrom = (titles: readonly Title[]): boolean => {
  const prev = titles.length ? lastOf.get(titles[0]!) : undefined;
  return !!prev && prev.length < titles.length && prev.every((t, k) => titles[k] === t);
};

/** `titles` without those the device knows none of the sources has: the same array when none is left out; while some
 *  are still asked, the list's answer from before the answers were forgotten (a sync, a source changed), or, for a
 *  list that grew from one already answered, those before the first asked (its new page comes when known), else
 *  undefined (a new list keeps its skeleton until every title is known). Asks about those not known. */
export function shownTitles<T extends Title>(titles: readonly T[]): readonly T[] | undefined {
  watch();
  const gen = availability.getState().gen;
  const kept = shownOf.get(titles) as { gen: number; out: readonly T[] } | undefined;
  if (kept && kept.gen === gen) return kept.out;
  let out: T[] | undefined;
  let i = 0;
  for (; i < titles.length; i++) {
    const a = near.get(titles[i]!.id);
    if (!a) break;
    if (a.has === false) out ??= titles.slice(0, i);
    else out?.push(titles[i]!);
  }
  if (i === titles.length) {
    const done = out ?? titles;
    shownOf.set(titles, { gen, out: done });
    if (titles.length) lastOf.set(titles[0]!, titles);
    partial.delete(done);
    return done;
  }
  for (let j = i; j < titles.length; j++) {
    const t = titles[j]!;
    if (near.get(t.id)) continue;
    waited.add(t.id);
    void askHas(t);
  }
  flushSoon();
  const shown = kept ? kept.out : grewFrom(titles) ? (out ?? titles.slice(0, i)) : undefined;
  if (!shown?.length) return undefined;
  lastOf.set(titles[0]!, titles);
  partial.add(shown);
  return shown;
}

/** How lists show their titles: `shown` leaves out what none of the sources has while the setting is on, else gives
 *  the titles as they are. */
export interface Available {
  on: boolean;
  shown<T extends Title>(titles: readonly T[]): readonly T[] | undefined;
  /** An answer of `shown` whose list still has titles being asked (a grid waits for them before it pages on). */
  asking(shown: readonly Title[]): boolean;
}
/** The setting off: every list as it is. */
export const ALL_TITLES: Available = { on: false, shown: (t) => t, asking: () => false };
/** The setting on (a new object each time: lists render again with new answers). */
export const hiding = (): Available => ({ on: true, shown: shownTitles, asking: (x) => partial.has(x) });

/** The lists' filter of this profile's setting: a new one when the setting or the answers change, the same otherwise
 *  (off: never). */
export function useAvailable(): Available {
  const on = useStore(settings, (s) => s.hideMissing);
  const ver = useStore(availability, (s) => (on ? `${s.gen}:${s.known}` : ''));
  return useMemo(() => (on && ver ? hiding() : ALL_TITLES), [on, ver]);
}

const views = new WeakMap<object, { titles: readonly Title[]; asking: boolean; view: object }>();

/** `list` with its titles as `a` shows them: the same object when nothing is left out or asked, else one that says
 *  so (`trimmed`, `asking`), kept per list; undefined while none of its titles shows yet. */
export function shownList<L extends { titles: readonly Title[] }>(
  list: L,
  a: Available,
): (L & { trimmed?: boolean; asking?: boolean }) | undefined {
  const titles = a.shown(list.titles);
  if (!titles) return undefined;
  const waiting = a.asking(titles);
  if (titles === list.titles && !waiting) return list;
  const v = views.get(list);
  if (v && v.titles === titles && v.asking === waiting) return v.view as L & { trimmed: boolean; asking: boolean };
  const view = { ...list, titles, trimmed: true, asking: waiting };
  views.set(list, { titles, asking: waiting, view });
  return view;
}
