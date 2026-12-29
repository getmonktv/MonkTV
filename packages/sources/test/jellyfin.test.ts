// Jellyfin, and Emby by the same code, against the Jellyfin mock: sign-in, server-side search verified by id or title and year, original files only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { platform } from '@monktv/platform';
import { addSource, openSource, sourceInput, SourceError } from '../src/index';
import type { Source } from '../src/index';
import {
  start,
  PASSWORD,
  USER,
  movieId,
  seriesId,
  episodeId,
  type JellyfinMock,
} from '../../../tests/jellyfin-mock/server.ts';
import { add, kvWrites, signal } from './helpers';

let jf: JellyfinMock;
const fetch0 = platform.fetch;
const web = (on: boolean): void => {
  (platform as { webSecurity: boolean }).webSecurity = on;
};

beforeAll(async () => {
  jf = await start();
});
afterAll(async () => {
  (platform as { fetch: typeof fetch }).fetch = fetch0;
  expect(kvWrites.filter((w) => w.indexOf(PASSWORD) >= 0)).toEqual([]);
  expect(jf.transcodeUrls).toEqual([]);
  await jf.close();
});

const reason = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: SourceError) => e.reason,
  );

describe('adding', () => {
  it('a bare address asks for the login without any request', async () => {
    expect(await addSource({ url: jf.url }, signal())).toEqual({ needs: ['user', 'pass'] });
    expect(jf.requests).toEqual([]);
  });

  it('signs in and keeps the name and the token, never the password, under its own device id', async () => {
    const e = await add({ url: `${jf.url}/web/index.html#!/home`, user: USER, pass: PASSWORD });
    expect(e).toMatchObject({ kind: 'jellyfin', name: 'Mock JF' });
    const saved = JSON.parse((await platform.secrets.get(`source:${e.id}`))!);
    expect(saved).toEqual({
      base: jf.url,
      token: expect.any(String),
      userId: expect.any(String),
      deviceId: expect.stringMatching(/^monktv-/),
      user: USER,
    });
    expect(await sourceInput(e)).toEqual({ url: jf.url, user: USER });
  });

  it('wrong password is auth; a server that is not Jellyfin never gets the login', async () => {
    expect(await reason(addSource({ url: jf.url, user: USER, pass: 'wrong' }, signal()))).toBe('auth');
    const before = jf.stats.signIn + jf.stats.signInRejected;
    // Then tried as an Xtream panel, which this server refuses.
    expect(await reason(addSource({ url: `${jf.url}/other`, user: USER, pass: PASSWORD }, signal()))).not.toBe('ok');
    expect(jf.stats.signIn + jf.stats.signInRejected).toBe(before);
  });
});

describe('a signed-in server', () => {
  let src: Source;
  beforeAll(async () => {
    src = await openSource(await add({ url: jf.url, user: USER, pass: PASSWORD }));
  });

  it('finds a film by provider id, and one without ids by exact title and year', async () => {
    const byId = await src.find({ type: 'movie', tmdb: 100012, titles: ['Some Other Title'], year: 1962 }, signal());
    expect(byId).toEqual([{ key: `${movieId(12)}.mp4`, label: 'Mock Film 12 (1962)', format: 'mp4', sure: true }]);
    expect(
      (await src.find({ type: 'movie', titles: ['Mock Film 3'], year: 1953 }, signal())).map((c) => [c.key, c.sure]),
    ).toEqual([[`${movieId(3)}.mkv`, true]]);
    expect(await src.find({ type: 'movie', titles: ['Mock Film 13'], year: 1990 }, signal())).toEqual([]);
  });

  it('says whether it has a film or a series from its items, never a stream', async () => {
    expect(await src.lookup!({ type: 'movie', tmdb: 100012, titles: ['Some Other Title'], year: 1962 }, signal())).toBe(
      true,
    );
    expect(await src.lookup!({ type: 'movie', titles: ['Mock Film 13'], year: 1990 }, signal())).toBe(false);
    expect(await src.lookup!({ type: 'series', tmdb: 5003, titles: ['Mock Series 3'], year: 2003 }, signal())).toBe(
      true,
    );
    expect(await src.lookup!({ type: 'series', titles: ['No Such Series'], year: 2003 }, signal())).toBe(false);
  });

  it('leaves out disc folders and virtual items', async () => {
    expect(await src.find({ type: 'movie', tmdb: 100007, titles: ['Mock Film 7'], year: 1957 }, signal())).toEqual([]);
    expect(await src.find({ type: 'movie', tmdb: 100011, titles: ['Mock Film 11'], year: 1961 }, signal())).toEqual([]);
    expect(
      await src.find({ type: 'series', tmdb: 5003, titles: ['Mock Series 3'], season: 2, episode: 1 }, signal()),
    ).toEqual([]);
  });

  it('finds an episode by season and number, grouped by series', async () => {
    const c = await src.find(
      { type: 'series', tmdb: 5003, titles: ['Mock Series 3'], year: 2003, season: 1, episode: 2 },
      signal(),
    );
    expect(c).toEqual([
      { key: `${episodeId(3, 2)}.mp4`, label: 'Mock Series 3 S1E2', format: 'mp4', group: seriesId(3), sure: true },
    ]);
  });

  it('streams the original file: header on native, ApiKey on web', async () => {
    const id = movieId(12);
    const items = jf.stats.item;
    const s = await src.stream(`${id}.mp4`, signal());
    expect(s).toEqual({
      url: `${jf.url}/Videos/${id}/stream?static=true&mediaSourceId=${id}`,
      format: 'mp4',
      live: false,
      headers: { Authorization: expect.stringMatching(/^MediaBrowser .*Token="/) },
      subtitles: expect.any(Array),
    });
    // One API call for the item; the stream itself is not opened.
    expect(jf.stats.item).toBe(items + 1);
    expect(jf.stats.stream).toBe(0);
    const res = await fetch(s.url, { headers: s.headers });
    expect(res.status).toBe(200);
    await res.arrayBuffer();
    web(true);
    try {
      const w = await src.stream(`${id}.mp4`, signal());
      expect(w.headers).toBeUndefined();
      expect(w.url).toMatch(/&ApiKey=\w+$/);
    } finally {
      web(false);
    }
  });

  it('lists the external text subtitle files of the first media source, not the embedded ones', async () => {
    const id = movieId(12);
    const s = await src.stream(`${id}.mp4`, signal());
    const token = /Token="([^"]+)"/.exec(s.headers!.Authorization!)![1]!;
    expect(s.subtitles).toEqual([
      {
        url: `${jf.url}/Videos/${id}/${id}/Subtitles/2/0/Stream.srt?ApiKey=${token}`,
        label: 'Italiano',
        format: 'srt',
        language: 'ita',
      },
    ]);
    // Fetched only when the user picks it (the player does that): here by hand, to check the answer.
    expect(jf.stats.subtitle).toBe(0);
    const res = await fetch(s.subtitles![0]!.url);
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/^1\n00:00:00,000 --> 00:01:00,000\nSottotitolo di prova\n/);
  });

  it("asks for the item's first media source, whose id may differ from the item's", async () => {
    const id = movieId(14);
    const msid = `d${'0'.repeat(30)}e`;
    const s = await src.stream(`${id}.mp4`, signal());
    expect(s.url).toBe(`${jf.url}/Videos/${id}/stream?static=true&mediaSourceId=${msid}`);
    expect(s.subtitles![0]!.url).toContain(`/Videos/${id}/${msid}/Subtitles/2/0/Stream.srt?`);
  });

  it('an item the server no longer has is not-found, not a network failure', async () => {
    await expect(src.stream(`${movieId(999)}.mp4`, signal())).rejects.toMatchObject({ reason: 'not-found' });
  });

  it('a sign-in that is gone refuses the stream, as every kind', async () => {
    const e = await add({ url: jf.url, user: USER, pass: PASSWORD });
    const gone = await openSource(e);
    await platform.secrets.del(`source:${e.id}`);
    await expect(gone.stream(`${movieId(1)}.mp4`, signal())).rejects.toMatchObject({
      name: 'StreamError',
      reason: 'refused',
    });
  });
});

describe('an Emby server', () => {
  let emby: JellyfinMock;
  beforeAll(async () => {
    emby = await start({ emby: true });
  });
  afterAll(async () => {
    expect(emby.transcodeUrls).toEqual([]);
    expect(emby.stats.unknown).toBe(0);
    await emby.close();
  });

  it('is an Emby source whichever kind was chosen, or none', async () => {
    for (const kind of ['emby', 'jellyfin', undefined] as const)
      expect(await add({ url: emby.url, user: USER, pass: PASSWORD, ...(kind ? { kind } : {}) })).toMatchObject({
        kind: 'emby',
        name: 'Mock Emby',
      });
    expect(await reason(addSource({ url: emby.url, user: USER, pass: 'wrong', kind: 'emby' }, signal()))).toBe('auth');
  });

  it('finds films and episodes and plays the original file', async () => {
    const src = await openSource(await add({ url: emby.url, user: USER, pass: PASSWORD, kind: 'emby' }));
    // Sure by title and year: Emby says the year only when asked.
    expect(await src.find({ type: 'movie', titles: ['Mock Film 3'], year: 1953 }, signal())).toEqual([
      { key: `${movieId(3)}.mkv`, label: 'Mock Film 3 (1953)', format: 'mkv', sure: true },
    ]);
    expect(await src.find({ type: 'movie', tmdb: 100007, titles: ['Mock Film 7'], year: 1957 }, signal())).toEqual([]);
    expect(
      await src.find({ type: 'series', tmdb: 5003, titles: ['Mock Series 3'], season: 1, episode: 2 }, signal()),
    ).toHaveLength(1);
    web(true);
    try {
      const s = await src.stream(`${movieId(12)}.mp4`, signal());
      expect(s.url).toMatch(/&api_key=\w+$/);
      for (const url of [s.url, s.subtitles![0]!.url]) {
        const res = await fetch(url);
        expect(res.status).toBe(200);
        await res.arrayBuffer();
      }
    } finally {
      web(false);
    }
  });
});
