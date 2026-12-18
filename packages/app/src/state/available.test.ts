// A card's notes: a release still to come (a calendar day in any time zone) and whether a source has the title; lists
// that leave out the titles none of the sources has (Hide unavailable).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '@monktv/catalog';
import type { Source, SourceEntry, TitleQuery } from '@monktv/sources';
import { upcomingDate } from '../i18n';
import {
  ALL_TITLES,
  anyHas,
  availability,
  countHas,
  hasTitle,
  hiding,
  lookupHas,
  lookupTitle,
  shownList,
  shownTitles,
} from './available';
import { sources } from './app';

// Node's: TZ set at run time applies to the dates made after it. (The app's tsconfig has no Node types.)
declare const process: { env: Record<string, string | undefined> };

describe('upcomingDate', () => {
  const tz = process.env.TZ;
  afterEach(() => {
    // Node's env makes undefined the string 'undefined'.
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });

  it('says a day still to come, with the year only when it is not this one', () => {
    const now = new Date(2026, 11, 6, 9);
    expect(upcomingDate('2026-12-06', 'en', now)).toBeUndefined();
    expect(upcomingDate('2026-11-30', 'en', now)).toBeUndefined();
    expect(upcomingDate('2026-12-07', 'en', now)).toBe('7 Dec');
    expect(upcomingDate('2026-12-07', 'it', now)).toBe('7 dic');
    expect(upcomingDate('2027-03-12', 'it', now)).toBe('12 mar 2027');
    expect(upcomingDate('2027-03-01', 'it', now)).toBe('1° mar 2027');
    expect(upcomingDate(undefined, 'en', now)).toBeUndefined();
    expect(upcomingDate('2027', 'en', now)).toBeUndefined();
  });

  it("keeps the catalog's day and compares it with the device's, in every time zone", () => {
    for (const zone of ['Pacific/Honolulu', 'Europe/Rome', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      // Late on the last day of the year: the next day is next year's, out tomorrow.
      const now = new Date(2026, 11, 31, 23, 50);
      expect(upcomingDate('2026-12-31', 'en', now)).toBeUndefined();
      expect(upcomingDate('2027-01-01', 'en', now)).toBe('1 Jan 2027');
      // A time after the day (Cinemeta: midnight UTC) never moves it.
      expect(upcomingDate('2027-01-01T00:00:00.000Z', 'en', now)).toBe('1 Jan 2027');
      expect(upcomingDate('2026-12-31T00:00:00.000Z', 'en', now)).toBeUndefined();
    }
  });
});

describe('whether a source has a title', () => {
  it('is true when one has it, false when every one said no, else unknown', () => {
    expect(anyHas([])).toBeUndefined();
    expect(anyHas([false, false])).toBe(false);
    expect(anyHas([false, undefined])).toBeUndefined();
    expect(anyHas([undefined, true])).toBe(true);
  });

  const film: Title = { id: 'tmdb:movie:1', type: 'movie', tmdb: 1, name: 'Il film', originalName: 'The Film' };
  const source = (
    offers: SourceEntry['offers'],
    has?: (q: TitleQuery) => boolean | undefined,
    lookup?: (q: TitleQuery, signal: AbortSignal) => Promise<boolean | undefined>,
  ): Source => {
    const s = { entry: { id: 'x', kind: 'xtream', name: 'x', enabled: true, offers } } as unknown as Source;
    if (has) s.has = async (q) => has(q);
    if (lookup) s.lookup = lookup;
    return s;
  };

  it('asks only the sources that may give the type, with its id and names', async () => {
    const asked: TitleQuery[] = [];
    const list = source({ video: true, films: true }, (q) => {
      asked.push(q);
      return false;
    });
    expect(await hasTitle([list, source({ video: true, films: false, series: true })], film)).toBe(false);
    expect(asked).toEqual([{ type: 'movie', tmdb: 1, titles: ['Il film', 'The Film'] }]);
    expect(await hasTitle([list, source({ video: true }, () => true)], film)).toBe(true);
    expect(await hasTitle([list, source({ video: true }, () => undefined)], film)).toBeUndefined();
  });

  it('from the device alone, a source that must be asked over the network leaves it unknown', async () => {
    let asked = 0;
    const addon = source({ video: true, films: true }, undefined, async () => (asked++, false));
    expect(await hasTitle([source({ video: true }, () => false), addon], film)).toBeUndefined();
    expect(await hasTitle([source({ video: true }, () => true), addon], film)).toBe(true);
    expect(asked).toBe(0);
  });

  it('for the title rested on, asks those sources only when the device cannot settle it, and stops when told', async () => {
    const signals: AbortSignal[] = [];
    const addon = (a: boolean | undefined) =>
      source({ video: true }, undefined, async (_q, signal) => (signals.push(signal), a));
    const panel = source({ video: true }, () => false);
    const ctl = new AbortController();
    expect(await lookupTitle([panel, addon(false)], film, ctl.signal)).toBe(false);
    expect(await lookupTitle([panel, addon(true)], film, ctl.signal)).toBe(true);
    expect(await lookupTitle([panel, addon(undefined)], film, ctl.signal)).toBeUndefined();
    expect(signals).toEqual([ctl.signal, ctl.signal, ctl.signal]);
    // A panel that has it settles it: no request, not even for the catalog's detail.
    let details = 0;
    const detail = async (): Promise<Title> => (details++, { ...film, imdb: 'tt1' });
    expect(await lookupTitle([source({ video: true }, () => true), addon(false)], film, ctl.signal, detail)).toBe(true);
    expect(signals.length).toBe(3);
    expect(details).toBe(0);
    // Else the add-on is asked about the title as the catalog details it (its IMDb id).
    let q: TitleQuery | undefined;
    const byId = source({ video: true }, undefined, async (x) => ((q = x), false));
    expect(await lookupTitle([panel, byId], film, ctl.signal, detail)).toBe(false);
    expect(q?.imdb).toBe('tt1');
    // A failed request is unknown; a cancelled one gives no answer.
    const failing = source({ video: true }, undefined, () => Promise.reject(new Error('offline')));
    expect(await lookupTitle([panel, failing], film, ctl.signal)).toBeUndefined();
    ctl.abort();
    await expect(lookupTitle([panel, addon(false)], film, ctl.signal)).rejects.toThrow();
  });
});

describe('lists without the titles none of the sources has', () => {
  const film = (n: number): Title => ({ id: `tmdb:movie:${n}`, type: 'movie', tmdb: n, name: `Film ${n}` });
  /** A list source whose index holds the films `has` says, counting what it is asked. */
  const panel = (has: (n: number) => boolean | undefined, asked: number[] = []): Source =>
    ({
      entry: { id: 'p', kind: 'xtream', name: 'p', enabled: true, offers: { video: true, films: true } },
      has: async (q: TitleQuery) => (asked.push(q.tmdb!), has(q.tmdb!)),
    }) as unknown as Source;
  /** The sources are these, every answer forgotten (as a source added or removed does). */
  const use = (list: Source[]): void => {
    vi.spyOn(sources, 'enabled').mockResolvedValue(list);
    sources.setState({ entries: list.map((s) => ({ ...s.entry })) });
  };
  const answered = (): Promise<void> => new Promise((go) => setTimeout(go, 5));
  const ids = (list: readonly Title[] | undefined): number[] | undefined => list?.map((t) => t.tmdb!);
  afterEach(() => vi.restoreAllMocks());

  it('waits for the device, then leaves out only what it knows none has; unknown stays', async () => {
    use([panel((n) => (n === 3 ? undefined : n % 2 === 0))]);
    const list = [1, 2, 3, 4].map(film);
    // Nothing known yet: the list waits (its skeleton), every title asked at once.
    expect(shownTitles(list)).toBeUndefined();
    await answered();
    const shown = shownTitles(list);
    expect(ids(shown)).toEqual([2, 3, 4]);
    // The same answer again: rows keep their cards.
    expect(shownTitles(list)).toBe(shown);
    // Nothing left out: the list itself.
    const all = [2, 4].map(film);
    expect(shownTitles(all)).toBe(all);
  });

  it('a list that grows shows what it knew while its new page is asked, each title asked once', async () => {
    const asked: number[] = [];
    use([panel((n) => n !== 2, asked)]);
    const first = [1, 2, 3].map(film);
    shownTitles(first);
    await answered();
    // Shown once known (the render its answers wake).
    expect(ids(shownTitles(first))).toEqual([1, 3]);
    const grown = first.concat([4, 5].map(film));
    const view = shownList({ titles: grown, done: false }, hiding());
    expect(ids(view?.titles)).toEqual([1, 3]);
    expect(view?.asking).toBe(true);
    await answered();
    const known = shownList({ titles: grown, done: false }, hiding());
    expect(ids(known?.titles)).toEqual([1, 3, 4, 5]);
    expect(known?.asking).toBe(false);
    expect(known?.trimmed).toBe(true);
    expect(asked.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('a new list whose first titles are known keeps its skeleton until every title is', async () => {
    use([panel((n) => n !== 2)]);
    shownTitles([1, 2, 3].map(film));
    await answered();
    // Another row, a new search: its titles are new ones, the first already known, the last not.
    const other = [1, 3, 6, 7].map(film);
    expect(shownTitles(other)).toBeUndefined();
    expect(shownList({ titles: other, done: false }, hiding())).toBeUndefined();
    await answered();
    expect(shownTitles(other)).toBe(other);
    // A list that starts with one already answered but is not it grown (another title in its place) waits too.
    const first = [1, 3].map(film);
    expect(shownTitles(first)).toBe(first);
    const changed = [first[0]!, film(8), first[1]!];
    expect(shownTitles(changed)).toBeUndefined();
  });

  it('a network answer never hides: only the device does', async () => {
    const addon = {
      entry: { id: 'a', kind: 'stremio', name: 'a', enabled: true, offers: { video: true } },
      lookup: async () => false,
    } as unknown as Source;
    use([addon]);
    const list = [{ ...film(7), imdb: 'tt7' }];
    expect(await lookupHas(list[0]!, new AbortController().signal)).toBe(false);
    shownTitles(list);
    await answered();
    expect(shownTitles(list)).toBe(list);
  });

  it('asks again when a sync ends, showing the old answer until the new one is known', async () => {
    let has = (n: number): boolean => n !== 1;
    const asked: number[] = [];
    use([panel((n) => has(n), asked)]);
    const list = [1, 2].map(film);
    shownTitles(list);
    await answered();
    const before = shownTitles(list);
    expect(ids(before)).toEqual([2]);
    const gen = availability.getState().gen;
    has = (n) => n !== 2;
    sources.setState({ syncing: 'p' });
    sources.setState({ syncing: undefined });
    expect(availability.getState().gen).toBeGreaterThan(gen);
    expect(shownTitles(list)).toBe(before);
    await answered();
    expect(ids(shownTitles(list))).toEqual([1]);
    expect(asked).toEqual([1, 2, 1, 2]);
  });

  it("the title page counts the sources that have it, asking each, and keeps that as the title's answer", async () => {
    const addon = (id: string, has: boolean | undefined): Source =>
      ({
        entry: { id, kind: 'stremio', name: id, enabled: true, offers: { video: true } },
        lookup: async () => has,
      }) as unknown as Source;
    const t = { ...film(11), imdb: 'tt11' };
    // A panel's index says yes, and the add-ons are asked anyway: two of three have it.
    use([panel(() => true), addon('a', true), addon('b', false)]);
    expect(await countHas(t, new AbortController().signal)).toBe(2);
    expect(await lookupHas(t, new AbortController().signal)).toBe(true);
    // One that cannot tell: no count.
    use([panel(() => true), addon('c', undefined)]);
    expect(await countHas(t, new AbortController().signal)).toBeUndefined();
  });

  it('off: every list as it is, the same object, nothing asked', () => {
    const spy = vi.spyOn(sources, 'enabled');
    const list = { titles: [film(9)], page: 1 };
    expect(shownList(list, ALL_TITLES)).toBe(list);
    expect(spy).not.toHaveBeenCalled();
  });
});
