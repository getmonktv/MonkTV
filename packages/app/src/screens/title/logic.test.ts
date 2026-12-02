import { describe, expect, it } from 'vitest';
import type { Season, Title } from '@monktv/catalog';
import type { Candidate, FindResult, Source, SourceEntry } from '@monktv/sources';
import { SourceError } from '@monktv/sources';
import type { UserEntry } from '../../state/user';
import { queryOf } from '../../play/controller';
import type { Frame } from '../../shell/screen';
import { uiFor, type Ui } from '../../ui/theme';
import {
  autoplayAllowed,
  heroBox,
  initials,
  minutesLeft,
  orderedSeasons,
  panelOf,
  targetOf,
  trailerMayRun,
} from './logic';

const show: Title = {
  id: 'tmdb:tv:1399',
  type: 'series',
  name: 'Il trono di spade',
  originalName: 'Game of Thrones',
  tmdb: 1399,
  year: 2011,
};
const movie: Title = { id: 'tmdb:movie:603', type: 'movie', name: 'Matrix', tmdb: 603 };
const seasons: Season[] = [
  { number: 0, name: 'Specials', episodeCount: 3 },
  { number: 2, name: 'Season 2', episodeCount: 10 },
  { number: 1, name: 'Season 1', episodeCount: 10 },
  { number: 3, name: 'Season 3', episodeCount: 0 },
];
const entry = (key: string, more: Partial<UserEntry>): UserEntry => ({ key, at: 1, ...more });
const resumeOf =
  (entries: Record<string, UserEntry>) =>
  (k: string): number | undefined => {
    const e = entries[k];
    return e && !e.watched && e.position && e.position >= 30 ? e.position : undefined;
  };

describe('title page logic', () => {
  it('orders seasons with the specials last and drops empty ones', () => {
    expect(orderedSeasons(seasons).map((s) => s.number)).toEqual([1, 2, 0]);
  });

  it('plays the first episode of a fresh series', () => {
    expect(targetOf(show, orderedSeasons(seasons), {}, () => undefined)).toEqual({ ep: { season: 1, episode: 1 } });
  });

  it('continues the episode watched last, or plays the next one', () => {
    const half = {
      [`${show.id}:1:3`]: entry(`${show.id}:1:3`, { at: 5, season: 1, episode: 3, position: 600, duration: 2400 }),
      [`${show.id}:1:2`]: entry(`${show.id}:1:2`, { at: 2, season: 1, episode: 2, watched: true }),
    };
    expect(targetOf(show, orderedSeasons(seasons), half, resumeOf(half))).toEqual({
      ep: { season: 1, episode: 3 },
      resume: { position: 600, duration: 2400 },
    });
    const done = { [`${show.id}:1:10`]: entry(`${show.id}:1:10`, { at: 9, season: 1, episode: 10, watched: true }) };
    expect(targetOf(show, orderedSeasons(seasons), done, resumeOf(done))).toEqual({ ep: { season: 2, episode: 1 } });
    const mid = { [`${show.id}:2:4`]: entry(`${show.id}:2:4`, { at: 9, season: 2, episode: 4, watched: true }) };
    expect(targetOf(show, orderedSeasons(seasons), mid, resumeOf(mid))).toEqual({ ep: { season: 2, episode: 5 } });
  });

  it('resumes a movie only past the threshold', () => {
    const e = { [movie.id]: entry(movie.id, { position: 1800, duration: 8160 }) };
    expect(targetOf(movie, [], e, resumeOf(e))).toEqual({ resume: { position: 1800, duration: 8160 } });
    expect(targetOf(movie, [], {}, () => undefined)).toEqual({});
    expect(minutesLeft(1800, 8160)).toBe(106);
    expect(minutesLeft(8150, 8160)).toBe(1);
    expect(minutesLeft(10, undefined)).toBeUndefined();
  });

  it('sends the same query as Play, with the episode', () => {
    expect(queryOf(show, { season: 1, episode: 3 })).toEqual({
      type: 'series',
      titles: ['Il trono di spade', 'Game of Thrones'],
      tmdb: 1399,
      year: 2011,
      season: 1,
      episode: 3,
    });
  });

  it('groups by source in order, pins the last used and puts unplayable ones last', () => {
    const src = (id: string): Source => ({
      entry: { id, kind: 'xtream', name: id, enabled: true } as SourceEntry,
      find: async () => [],
      stream: async () => {
        throw new Error('no');
      },
    });
    const a = src('a'),
      b = src('b'),
      c = src('c'),
      d = src('d');
    const cand = (key: string, format: Candidate['format'] = 'hls'): Candidate => ({
      key,
      label: key,
      sure: true,
      format,
    });
    const results: Record<string, FindResult> = {
      a: { candidates: [cand('a1', 'mkv'), cand('a2'), cand('a3')] },
      c: { error: new SourceError('auth', 'x') },
      d: { candidates: [] },
    };
    const p = panelOf([a, b, c, d], results, { sourceId: 'a', key: 'a3' }, (x) => (x.format === 'mkv' ? 'no' : 'yes'));
    expect(p.pinned?.item.candidate.key).toBe('a3');
    expect(p.groups.map((g) => g.state)).toEqual(['done', 'pending', 'error', 'done']);
    expect(p.groups[0]!.items.map((x) => x.candidate.key)).toEqual(['a2', 'a1']);
    expect(p.groups[2]!.error).toBe('auth');
    expect(p.groups[0]!.total).toBe(3);
    expect(p.answered).toBe(3);
    expect(p.found).toBe(3);
    expect(p.failed).toBe(1);
    expect(p.waiting).toBe(false);
    // One source failed, one has no lists yet, one found nothing: never "none of your sources has this title".
    const q = panelOf(
      [b, c, d],
      { b: { error: new SourceError('not-ready', 'x') }, c: results.c!, d: { candidates: [] } },
      undefined,
      () => 'yes',
    );
    expect(q).toMatchObject({ answered: 3, found: 0, failed: 2, waiting: true });
    expect(q.groups.map((g) => [g.state, g.error])).toEqual([
      ['error', 'not-ready'],
      ['error', 'auth'],
      ['done', undefined],
    ]);
  });
});

describe('media box and trailers', () => {
  const frameOf = (u: Ui, top = 0): Frame => ({ u, rail: u.stacked ? 0 : u.rail, top, bottom: 0, left: 0, right: 0 });

  it('puts a 16:9 box of at least 200×200 under the bar on phones and top-right on wide screens', () => {
    const phone = uiFor(390, 844, false, false);
    expect(heroBox(phone, frameOf(phone, 47))).toEqual({ left: 0, top: 47 + 44, width: 390, height: 219, column: 358 });
    const tv = uiFor(1920, 1080, true, false);
    expect(heroBox(tv, frameOf(tv))).toEqual({ left: 723, top: 0, width: 1085, height: 610, column: 611 });
    for (const [w, h, isTV] of [
      [1280, 720, true],
      [1024, 768, false],
      [1920, 1080, false],
    ] as const) {
      const u = uiFor(w, h, isTV, false);
      const b = heroBox(u, frameOf(u));
      expect(b.width).toBeGreaterThanOrEqual(200);
      expect(b.height).toBeGreaterThanOrEqual(200);
      expect(Math.abs(b.width / b.height - 16 / 9)).toBeLessThan(0.01);
      expect(b.column).toBeGreaterThan(0);
      expect(b.left + b.width).toBe(w - u.rail);
    }
  });

  it('starts a trailer by itself only when every condition holds', () => {
    const ok = {
      top: true,
      overlay: false,
      inView: true,
      busy: false,
      device: true,
      setting: true,
      ids: 2,
      played: false,
      motion: true,
      reduced: false,
    };
    expect(autoplayAllowed(ok)).toBe(true);
    const off: Partial<typeof ok>[] = [
      { top: false },
      { overlay: true },
      { inView: false },
      { busy: true },
      { device: false },
      { setting: false },
      { ids: 0 },
      { played: true },
      { motion: false },
      { reduced: true },
    ];
    for (const x of off) expect(autoplayAllowed({ ...ok, ...x }), JSON.stringify(x)).toBe(false);
  });

  it('keeps a trailer the user started only while the page shows it and nothing plays', () => {
    const ok = { top: true, overlay: false, inView: true, busy: false };
    expect(trailerMayRun(ok)).toBe(true);
    for (const x of [{ top: false }, { overlay: true }, { inView: false }, { busy: true }])
      expect(trailerMayRun({ ...ok, ...x })).toBe(false);
  });

  it('draws initials for a person without a photo', () => {
    expect(initials('Keanu Reeves')).toBe('KR');
    expect(initials('Carrie-Anne Moss')).toBe('CM');
    expect(initials('  Zendaya ')).toBe('Z');
    expect(initials('Laurence  J.  Fishburne')).toBe('LF');
    expect(initials('')).toBe('');
  });
});
