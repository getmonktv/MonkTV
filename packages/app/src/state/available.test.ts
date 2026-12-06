// A card's notes: a release still to come (a calendar day in any time zone) and whether a source has the title.
import { afterEach, describe, expect, it } from 'vitest';
import type { Title } from '@monktv/catalog';
import type { Source, SourceEntry, TitleQuery } from '@monktv/sources';
import { upcomingDate } from '../i18n';
import { anyHas, hasTitle } from './available';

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
  const source = (offers: SourceEntry['offers'], has?: (q: TitleQuery) => boolean | undefined): Source => {
    const s = { entry: { id: 'x', kind: 'xtream', name: 'x', enabled: true, offers } } as unknown as Source;
    if (has) s.has = async (q) => has(q);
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

  it('is unknown, reading nothing, when a source can tell only over the network', async () => {
    let read = 0;
    const list = source({ video: true }, () => (read++, false));
    expect(await hasTitle([list, source({ video: true, films: true })], film)).toBeUndefined();
    expect(read).toBe(0);
  });
});
