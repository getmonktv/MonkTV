import { describe, expect, it } from 'vitest';
import type { Season, Title } from '@monktv/catalog';
import type { Candidate, FindResult, Source, SourceEntry } from '@monktv/sources';
import { SourceError } from '@monktv/sources';
import type { UserEntry } from '../../state/user';
import { queryOf } from '../../play/controller';
import type { Frame } from '../../shell/screen';
import { uiFor, type Ui } from '../../ui/theme';
import { FILTER_PRESETS, hiderOf, patternOf, withinLimits, type PickPrefs } from '../../play/pick';
import { autoplayAllowed, heroBox, initials, orderedSeasons, panelOf, targetOf, trailerMayRun } from './logic';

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

const NONE: PickPrefs = { autoMinQuality: 0, autoMaxQuality: 0, autoMaxSizeGb: 0, qualityFilters: [] };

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
    // The next one was already half watched when this one was marked.
    const both = {
      ...mid,
      [`${show.id}:2:5`]: entry(`${show.id}:2:5`, { at: 8, season: 2, episode: 5, position: 600, duration: 2400 }),
    };
    expect(targetOf(show, orderedSeasons(seasons), both, resumeOf(both))).toEqual({
      ep: { season: 2, episode: 5 },
      resume: { position: 600, duration: 2400 },
    });
  });

  it('names the episode Continue watching names: its stored next one, past those watched, or one in progress later on', () => {
    const list = orderedSeasons(seasons);
    const of = (...all: UserEntry[]): Record<string, UserEntry> => Object.fromEntries(all.map((e) => [e.key, e]));
    const ep = (season: number, episode: number, more: Partial<UserEntry>): UserEntry =>
      entry(`${show.id}:${season}:${episode}`, { season, episode, ...more });
    const target = (e: Record<string, UserEntry>) => targetOf(show, list, e, resumeOf(e)).ep;
    // Numbered on across seasons: the catalog's next one, not the season's size.
    expect(target(of(ep(2, 62, { watched: true, next: { season: 2, episode: 63 } })))).toEqual({
      season: 2,
      episode: 63,
    });
    // Marked backwards, with and without the next one stored.
    const back = [5, 4, 3].map((n, i) => ep(1, n, { at: i, watched: true }));
    expect(target(of(...back))).toEqual({ season: 1, episode: 6 });
    expect(target(of(...back.map((e) => ({ ...e, next: { season: 1, episode: e.episode! + 1 } }))))).toEqual({
      season: 1,
      episode: 6,
    });
    const half = of(ep(1, 6, { at: 1, position: 600, duration: 2400 }), ep(1, 1, { at: 2, watched: true }));
    expect(target(half)).toEqual({ season: 1, episode: 6 });
    // After the last special: the series where it was, else its first episode.
    const special = ep(0, 3, { at: 9, watched: true });
    expect(target(of(special, ep(2, 1, { at: 1, watched: true })))).toEqual({ season: 2, episode: 2 });
    expect(target(of(special))).toEqual({ season: 1, episode: 1 });
    // Taken off Continue watching, it still resumes here.
    expect(target(of(ep(1, 4, { position: 600, duration: 2400, dismissed: true })))).toEqual({ season: 1, episode: 4 });
    // Only opened for a moment.
    expect(target(of(ep(1, 3, { position: 10, duration: 2400 })))).toEqual({ season: 1, episode: 3 });
  });

  it('resumes a movie only past the threshold', () => {
    const e = { [movie.id]: entry(movie.id, { position: 1800, duration: 8160 }) };
    expect(targetOf(movie, [], e, resumeOf(e))).toEqual({ resume: { position: 1800, duration: 8160 } });
    expect(targetOf(movie, [], {}, () => undefined)).toEqual({});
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
    // Counted across seasons once the details give their sizes (specials aside), as anime add-ons number them.
    expect(queryOf({ ...show, seasons }, { season: 2, episode: 4 }).absolute).toBe(14);
    expect(queryOf({ ...show, seasons: seasons.slice(0, 2) }, { season: 2, episode: 4 }).absolute).toBeUndefined();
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
      d = src('d'),
      e = src('e');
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
      // An add-on that takes none of the title's ids: not listed, but it has answered.
      e: { candidates: [], unasked: true },
    };
    const p = panelOf([a, b, c, d, e], results, { sourceId: 'a', key: 'a3' }, (f) => (f === 'mkv' ? 'no' : 'yes'), []);
    expect(p.pinned?.item.candidate.key).toBe('a3');
    expect(p.groups.map((g) => g.state)).toEqual(['done', 'pending', 'error', 'done']);
    expect(p.groups[0]!.items.map((x) => x.candidate.key)).toEqual(['a2', 'a1']);
    expect(p.groups[2]!.error).toBe('auth');
    expect(p.groups[0]!.total).toBe(3);
    expect(p.answered).toBe(4);
    expect(p.found).toBe(3);
    expect(p.failed).toBe(1);
    expect(p.waiting).toBe(false);
    // One source failed, one has no lists yet, one found nothing: never "none of your sources has this title".
    const q = panelOf(
      [b, c, d],
      { b: { error: new SourceError('not-ready', 'x') }, c: results.c!, d: { candidates: [] } },
      undefined,
      () => 'yes',
      [],
    );
    expect(q).toMatchObject({ answered: 3, found: 0, failed: 2, waiting: true });
    expect(q.groups.map((g) => [g.state, g.error])).toEqual([
      ['error', 'not-ready'],
      ['error', 'auth'],
      ['done', undefined],
    ]);
  });
});

describe('sources panel and the automatic pick', () => {
  const src = (id: string): Source => ({ entry: { id, kind: 'xtream', name: id, enabled: true } }) as Source;
  const c = (key: string, more: Partial<Candidate> = {}): Candidate => ({
    key,
    label: key,
    sure: true,
    format: 'mp4',
    ...more,
  });
  const a = src('a'),
    b = src('b');
  const results: Record<string, FindResult> = {
    // As the source orders them: best first.
    a: {
      candidates: [
        c('a-4k', { resolution: 2160, sizeBytes: 40e9, tags: ['4K', 'MKV', '40.0 GB'], format: 'mkv' }),
        c('a-1080', { resolution: 1080, sizeBytes: 4e9, tags: ['1080p', '4.0 GB'] }),
        c('a-cam', { label: 'Film CAM', resolution: 720, release: 'CAM' }),
        c('a-maybe', { sure: false, resolution: 2160 }),
      ],
    },
    b: { candidates: [c('b-1')] },
  };
  const yes = (): 'yes' => 'yes';

  it('pins the last used on top, and puts what the device only may play after what it plays', () => {
    // The last used goes first in its source, and stays pinned on top.
    const p = panelOf([a, b], results, { sourceId: 'a', key: 'a-1080' }, yes, []);
    expect(p.pinned?.item.candidate.key).toBe('a-1080');
    expect(p.groups[0]!.items.map((x) => x.candidate.key)).toEqual(['a-4k', 'a-cam', 'a-maybe']);
    // A format the device only may play goes after the ones it plays.
    const tv = panelOf([a, b], results, undefined, (f) => (f === 'mkv' ? 'maybe' : 'yes'), []);
    expect(tv.groups[0]!.items.map((x) => x.candidate.key)).toEqual(['a-1080', 'a-cam', 'a-maybe', 'a-4k']);
  });

  it('keeps the automatic pick within the limits, and the filters hide what matches', () => {
    const max1080 = { ...NONE, autoMaxQuality: 1080 };
    expect(withinLimits(c('x', { resolution: 2160, sizeBytes: 40e9 }), max1080)).toBe(false);
    expect(withinLimits(c('x', { resolution: 1080, sizeBytes: 4e9 }), max1080)).toBe(true);
    // An unknown size passes no size limit, an unknown resolution no quality limit.
    expect(withinLimits(c('x', { resolution: 2160 }), { ...NONE, autoMinQuality: 2160, autoMaxSizeGb: 20 })).toBe(
      false,
    );
    expect(withinLimits(c('x'), { ...NONE, autoMinQuality: 2160 })).toBe(false);
    expect(withinLimits(c('x', { sizeBytes: 4e9 }), { ...NONE, autoMaxSizeGb: 5 })).toBe(true);
    expect(withinLimits(c('x', { sizeBytes: 40e9 }), { ...NONE, autoMaxSizeGb: 5 })).toBe(false);
    const filters = [{ id: '1', name: 'No 4K', pattern: '\\b4k\\b', on: true }];
    const p = panelOf([a, b], results, undefined, yes, filters);
    expect(p.groups[0]!.items.map((x) => x.candidate.key)).toEqual(['a-1080', 'a-cam', 'a-maybe']);
    expect(p.found).toBe(4);
    expect(panelOf([a, b], results, undefined, yes, [{ ...filters[0]!, on: false }]).groups[0]!.items).toHaveLength(4);
    // The presets.
    const hide = hiderOf(FILTER_PRESETS.map((f, i) => ({ ...f, id: String(i), on: i === 0 })));
    expect(hide(c('x', { label: 'Film CAM' }))).toBe(true);
    expect(hide(c('x', { label: 'Film', tags: ['720p'] }))).toBe(true);
    expect(hide(c('x', { label: 'Film', tags: ['1080p'] }))).toBe(false);
    expect(patternOf('(')).toBeUndefined();
    expect(withinLimits(c('x'), NONE)).toBe(true);
  });
});

describe('media box and trailers', () => {
  const frameOf = (u: Ui, top = 0): Frame => ({
    u,
    rail: u.stacked ? 0 : u.rail,
    top,
    bar: 0,
    cards: false,
    bottom: 0,
    left: 0,
    right: 0,
  });

  it('puts the box from the top edge on phones (16:9 under the status bar) and a 16:9 box of at least 200×200 top-right on wide screens', () => {
    const phone = uiFor(390, 844, false, false);
    expect(heroBox(phone, frameOf(phone, 47))).toEqual({ left: 0, width: 390, height: 47 + 219, column: 358 });
    const tv = uiFor(1920, 1080, true, false);
    expect(heroBox(tv, frameOf(tv))).toEqual({ left: 723, width: 1085, height: 610, column: 611 });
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

  it('starts the muted preview only when every condition holds', () => {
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
    ];
    for (const x of off) expect(autoplayAllowed({ ...ok, ...x }), JSON.stringify(x)).toBe(false);
  });

  it('keeps the muted preview only while the page shows it and nothing plays', () => {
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
