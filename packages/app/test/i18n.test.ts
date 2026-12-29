import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANGS, formatDate, formatDay, formatNumber, formatShortDate } from '../src/i18n';
import { createCatalog } from '@monktv/catalog';
import { genreName } from '../src/i18n/genres';
import { rowTitle } from '../src/i18n/rows';
import type { Words } from '../src/i18n/words';
import { atRest, keyRest } from '../src/ui/keyRest';

/** Local noon, so the day is the same in every time zone the tests run in. */
const day = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 12).getTime() / 1000;

describe('i18n', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds one NumberFormat per language and digits', () => {
    const spy = vi.spyOn(Intl, 'NumberFormat');
    expect(formatNumber(1.5, 'it', 3)).toBe('1,500');
    expect(formatNumber(2, 'it', 3)).toBe('2,000');
    expect(spy).toHaveBeenCalledTimes(1);
    formatNumber(2, 'en', 3);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('declares every app language once, with its own name and speech tag', () => {
    expect(Object.keys(LANGS)).toEqual(['en', 'it', 'fr', 'es', 'de', 'pt', 'zh', 'ja', 'ko']);
    expect(LANGS.it).toEqual({ endonym: 'Italiano', speech: 'it-IT' });
    expect(genreName('Action', 'it')).toBe('Azione');
    expect(genreName('Action', 'en')).toBe('Action');
    expect(genreName('Unknown', 'it')).toBe('Unknown');
  });

  it('keeps every placeholder of the English text in every language', async () => {
    const texts = (x: unknown, at = ''): [string, string][] =>
      typeof x === 'string'
        ? [[at, x]]
        : x && typeof x === 'object'
          ? Object.entries(x).flatMap(([k, v]) => texts(v, `${at}.${k}`))
          : [];
    const holes = (s: string): string => [...new Set(s.match(/\{\w+\}/g))].sort().join();
    const words = async (l: string): Promise<[string, string][]> =>
      texts(((await import(`../src/i18n/langs/${l}.ts`)) as { default: Words }).default);
    const italian = new Map(await words('it'));
    for (const l of Object.keys(LANGS).filter((x) => x !== 'en'))
      for (const [at, text] of await words(l)) {
        expect([l, at, text.trim()]).not.toContain('');
        const it_ = italian.get(at);
        if (it_ !== undefined) expect([l, at, holes(text)]).toEqual([l, at, holes(it_)]);
      }
  });

  it("names every built-in row of both catalogs, in English as the catalog's fallback does", () => {
    for (const c of [createCatalog({ tmdbKey: 'k', language: 'en' }), createCatalog({ language: 'en' })])
      for (const row of [...c.rows(), ...c.rows('movie'), ...c.rows('series')]) {
        expect(rowTitle(row, 'en')).toBe(row.title);
        expect(rowTitle(row, 'it')).not.toBe(row.title);
      }
  });

  it('falls back when Intl cannot build a format', () => {
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(() => {
      throw new RangeError('no locale data');
    });
    expect(formatNumber(1.25, 'it', 4)).toBe('1,2500');
    expect(formatNumber(1.25, 'en', 4)).toBe('1.2500');
    // Grouped as the language does.
    expect(formatNumber(1234567.5, 'it', 1)).toBe('1.234.567,5');
    expect(formatNumber(1234567.5, 'en', 1)).toBe('1,234,567.5');
    expect(formatNumber(2000.5, 'it', 1)).toBe('2000,5');
  });

  it('formats days and dates in its own order, with the Italian first of the month', () => {
    const wed = day(2026, 12, 2);
    expect(formatDay(wed, 'en', 'short')).toBe('Wed 2 Dec');
    expect(formatDay(wed, 'it', 'short')).toBe('mer 2 dic');
    expect(formatDay(wed, 'en', 'long')).toBe('Wednesday 2 December');
    expect(formatDay(wed, 'it')).toBe('mercoledì 2 dicembre');
    expect(formatDate(day(2027, 4, 1), 'it')).toBe('1° aprile 2027');
    expect(formatDate(day(2027, 4, 2), 'it')).toBe('2 aprile 2027');
    expect(formatDate(day(2027, 4, 1), 'en')).toBe('1 April 2027');
    // A day alone is that day, also west of Greenwich (TZ=America/New_York).
    expect(formatDate('2026-12-25', 'en')).toBe('25 December 2026');
    expect(formatShortDate(day(2027, 8, 21), 'it')).toBe('21 ago 2027');
    expect(formatShortDate(day(2027, 8, 21), 'en')).toBe('21 Aug 2027');
    // The other languages write their own; Portuguese's short one without its "de".
    expect(formatShortDate(day(2027, 8, 21), 'pt')).toBe('21 ago 2027');
    expect(formatDate(day(2027, 8, 21), 'pt')).toBe('21 de agosto de 2027');
    expect(formatDate(day(2027, 4, 1), 'fr')).toBe('1 avril 2027');
    expect(formatDate(day(2027, 4, 1), 'ja')).toBe('2027年4月1日');
  });

  it('writes dates in the language where Intl has no formatToParts (webOS 3, Chromium 38)', () => {
    const proto = Intl.DateTimeFormat.prototype;
    const parts = Object.getOwnPropertyDescriptor(proto, 'formatToParts')!;
    // A standalone month as Chromium 38 gives it in Italian.
    const format = Object.getOwnPropertyDescriptor(proto, 'format')!;
    Object.defineProperty(proto, 'formatToParts', { configurable: true, value: undefined });
    Object.defineProperty(proto, 'format', {
      configurable: true,
      get(this: Intl.DateTimeFormat) {
        const f = (format.get as () => (d: Date) => string).call(this);
        const o = this.resolvedOptions();
        const alone = o.locale === 'it' && o.month === 'long' && !o.day;
        return (d: Date) => (alone ? f(d).charAt(0).toUpperCase() + f(d).slice(1) : f(d));
      },
    });
    try {
      expect(formatDay(day(2026, 12, 30), 'it')).toBe('mercoledì 30 dicembre');
      expect(formatDay(day(2026, 12, 30), 'en', 'short')).toBe('Wed 30 Dec');
      expect(formatDate(day(2027, 8, 1), 'it')).toBe('1° agosto 2027');
      expect(formatShortDate(day(2027, 8, 21), 'it')).toBe('21 ago 2027');
    } finally {
      Object.defineProperty(proto, 'formatToParts', parts);
      Object.defineProperty(proto, 'format', format);
    }
  });
});

describe('atRest', () => {
  it('runs at once while the keys rest, once at the next rest after a key, never when cancelled', () => {
    keyRest.setState({ resting: true });
    const now = vi.fn();
    atRest(now);
    expect(now).toHaveBeenCalledTimes(1);

    keyRest.setState({ resting: false });
    const later = vi.fn();
    atRest(later);
    keyRest.setState({ keys: true });
    expect(later).not.toHaveBeenCalled();
    keyRest.setState({ resting: true });
    expect(later).toHaveBeenCalledTimes(1);
    keyRest.setState({ resting: false });
    keyRest.setState({ resting: true });
    expect(later).toHaveBeenCalledTimes(1);

    keyRest.setState({ resting: false });
    const cancelled = vi.fn();
    atRest(cancelled)();
    keyRest.setState({ resting: true });
    expect(cancelled).not.toHaveBeenCalled();
  });
});
