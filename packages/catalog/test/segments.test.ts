import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findSegments } from '../src/index';

// Every request is answered here: the URL decides, nothing leaves the machine.
const h = vi.hoisted(() => ({ webSecurity: false, answers: {} as Record<string, unknown>, urls: [] as string[] }));
vi.mock('@monktv/platform', async () => ({
  lru: (await import('../../platform/src/lru')).lru,
  platform: {
    get webSecurity() {
      return h.webSecurity;
    },
    fetch: (u: RequestInfo | URL) => {
      const url = String(u);
      h.urls.push(url);
      const hit = Object.keys(h.answers).find((k) => url.indexOf(k) === 0);
      return Promise.resolve(
        hit === undefined
          ? new Response('{}', { status: 404 })
          : new Response(JSON.stringify(h.answers[hit]), { headers: { 'content-type': 'application/json' } }),
      );
    },
  },
}));

const signal = (): AbortSignal => new AbortController().signal;
const INTRODB = 'https://api.introdb.app/segments?';
const ARM = 'https://arm.haglund.dev/api/v2/';
const ANISKIP = 'https://api.aniskip.com/v2/skip-times/';
// The real answers' shapes (Dec 2026).
const introdbEp = {
  imdb_id: 'tt0903747',
  intro: { start_sec: 314.5, end_sec: 331, start_ms: 314500, end_ms: 331000, confidence: 1 },
  recap: null,
  outro: { start_ms: 2843000, end_ms: 2901000 },
};
const aniskipEp = {
  found: true,
  results: [
    { interval: { startTime: 28.7, endTime: 118.7 }, skipType: 'op' },
    { interval: { startTime: 1388, endTime: 1500 }, skipType: 'ed' },
    { interval: { startTime: 30, endTime: 120 }, skipType: 'op' },
  ],
};

let n = 0;
beforeEach(() => {
  h.webSecurity = false;
  h.answers = {};
  h.urls = [];
});
// Each test asks for another episode: answers are cached in memory by path.
const ep = (): number => ++n;

describe('findSegments', () => {
  it('IntroDB first, by IMDb id, season and episode only; seconds, sorted, credits from outro', async () => {
    const e = ep();
    h.answers[`${INTRODB}imdb_id=tt0903747&season=1&episode=${e}`] = introdbEp;
    const s = await findSegments({ type: 'series', imdb: 'tt0903747', tmdb: 1396, season: 1, episode: e }, signal());
    expect(s).toEqual([
      { kind: 'intro', start: 314.5, end: 331 },
      { kind: 'credits', start: 2843, end: 2901 },
    ]);
    expect(h.urls).toEqual([`${INTRODB}imdb_id=tt0903747&season=1&episode=${e}`]);
  });

  it('a film asks IntroDB with is_movie', async () => {
    h.answers[`${INTRODB}imdb_id=tt0133093&is_movie=true`] = { outro: { start_sec: 7765, end_sec: 8152.1 } };
    expect(await findSegments({ type: 'movie', imdb: 'tt0133093' }, signal())).toEqual([
      { kind: 'credits', start: 7765, end: 8152.1 },
    ]);
  });

  it('anime: nothing on IntroDB, one MyAnimeList id from ARM, then AniSkip (one segment per kind)', async () => {
    const e = ep();
    h.answers[`${INTRODB}imdb_id=tt0388629&season=1&episode=${e}`] = { intro: null, recap: null, outro: null };
    h.answers[`${ARM}imdb?id=tt0388629&include=myanimelist`] = [{ myanimelist: 21 }];
    h.answers[`${ANISKIP}21/${e}?`] = aniskipEp;
    const s = await findSegments({ type: 'series', imdb: 'tt0388629', season: 1, episode: e }, signal());
    expect(s).toEqual([
      { kind: 'intro', start: 28.7, end: 118.7 },
      { kind: 'credits', start: 1388, end: 1500 },
    ]);
    expect(h.urls[2]).toBe(`${ANISKIP}21/${e}?types=op&types=recap&types=ed&episodeLength=0`);
  });

  it('where browser rules apply (IntroDB sends CORS for its own site only) only ARM and AniSkip are asked; by TMDB id without IMDb', async () => {
    h.webSecurity = true;
    const e = ep();
    h.answers[`${ARM}themoviedb?id=37854&include=myanimelist`] = [{ myanimelist: 21 }, { myanimelist: null }];
    h.answers[`${ANISKIP}21/${e}?`] = aniskipEp;
    const s = await findSegments({ type: 'series', tmdb: 37854, season: 1, episode: e }, signal());
    expect(s.map((x) => x.kind)).toEqual(['intro', 'credits']);
    expect(h.urls.some((u) => u.indexOf('introdb') >= 0)).toBe(false);
  });

  it('a lazy IMDb id is fetched only when a database will use it', async () => {
    h.webSecurity = true;
    const imdb = vi.fn(() => Promise.resolve('tt0388629'));
    expect(await findSegments({ type: 'movie', imdb }, signal())).toEqual([]);
    expect(await findSegments({ type: 'series', imdb, tmdb: 37854, season: 2, episode: 1 }, signal())).toEqual([]);
    expect(imdb).not.toHaveBeenCalled();
    expect(h.urls).toEqual([]);
    h.webSecurity = false;
    const e = ep();
    h.answers[`${INTRODB}imdb_id=tt0388629&season=2&episode=${e}`] = introdbEp;
    expect(await findSegments({ type: 'series', imdb, season: 2, episode: e }, signal())).toHaveLength(2);
    expect(imdb).toHaveBeenCalledTimes(1);
  });

  it('never guesses an anime season: several MyAnimeList entries, or a season after the first, ask no AniSkip', async () => {
    h.webSecurity = true;
    const e = ep();
    h.answers[`${ARM}imdb?id=tt2560140&include=myanimelist`] = [{ myanimelist: 16498 }, { myanimelist: 25777 }];
    expect(await findSegments({ type: 'series', imdb: 'tt2560140', season: 1, episode: e }, signal())).toEqual([]);
    expect(await findSegments({ type: 'series', imdb: 'tt0388629', season: 2, episode: e }, signal())).toEqual([]);
    expect(h.urls.every((u) => u.indexOf(ANISKIP) < 0)).toBe(true);
    expect(h.urls.length).toBe(1);
  });

  it('failures and bad ids give [] and no request with anything but a catalog id', async () => {
    const e = ep();
    expect(await findSegments({ type: 'series', imdb: 'tt1&x=1', season: 1, episode: e }, signal())).toEqual([]);
    expect(await findSegments({ type: 'series', imdb: 'tt0000001' }, signal())).toEqual([]);
    expect(await findSegments({ type: 'series', imdb: 'tt0000001', season: 1, episode: e }, signal())).toEqual([]);
    expect(h.urls.every((u) => /^https:\/\/[^?]+\?[\w=&]+$/.test(u))).toBe(true);
    expect(h.urls.some((u) => u.indexOf('x=1') >= 0)).toBe(false);
  });
});
