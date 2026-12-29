// Plex against the Plex mock: the sign-in with a code, finding the server wherever it is, original files only.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@monktv/platform';
import { addSource, codeSignIn, openSource, sourceInput } from '../src/index';
import type { Source, SourceEntry, SourceInput } from '../src/index';
import { poll } from '../src/plex/signin';
import { ACCOUNT, SERVER_ID, SERVER_TOKEN, start, type PlexMock } from '../../../tests/plex-mock/server.ts';
import { add, kvWrites, signal } from './helpers';

let plex: PlexMock;
const fetch0 = platform.fetch;
const HOME = 'http://192.168.77.7:32400';
/** Addresses that answer nothing here. */
const away = new Set<string>([HOME, 'https://home.example.plex.direct:32400']);
const web = (on: boolean): void => {
  (platform as { webSecurity: boolean }).webSecurity = on;
};

beforeAll(async () => {
  poll.ms = 5;
  plex = await start();
  // plex.tv is the mock; so is HOME, once it is no longer away.
  (platform as { fetch: typeof fetch }).fetch = ((url: string, init?: RequestInit) => {
    const origin = new URL(url).origin;
    if (away.has(origin)) return Promise.reject(new TypeError('Failed to fetch'));
    return fetch0(origin === 'https://plex.tv' || origin === HOME ? url.replace(origin, plex.url) : url, init);
  }) as typeof fetch;
});
afterAll(async () => {
  (platform as { fetch: typeof fetch }).fetch = fetch0;
  expect(kvWrites.filter((w) => w.indexOf(ACCOUNT) >= 0 || w.indexOf(SERVER_TOKEN) >= 0)).toEqual([]);
  expect(plex.stats.leaked).toBe(0);
  await plex.close();
});
beforeEach(() => {
  plex.options.resources = undefined;
  plex.options.token = SERVER_TOKEN;
});

const signedIn = async (): Promise<SourceInput> => {
  const s = await codeSignIn(signal());
  plex.signIn();
  return (await s.servers(signal()))![0]!.input;
};

describe('signing in', () => {
  it('gives a code and the link that holds it, then the servers once the user typed it', async () => {
    const s = await codeSignIn(signal());
    expect(s).toMatchObject({ code: 'M0CK', page: 'plex.tv/link', url: 'https://www.plex.tv/link/?pin=M0CK' });
    plex.options.resources = [
      plex.resource({ name: 'A friend’s', owned: false, clientIdentifier: 'friend' }),
      { name: 'A phone', provides: 'client,player', clientIdentifier: 'phone', accessToken: 'x' },
      plex.resource(),
    ];
    const servers = s.servers(signal());
    setTimeout(plex.signIn, 30);
    // The user's own first; a player is no server.
    expect((await servers)!.map((x) => x.name)).toEqual(['Mock Plex', 'A friend’s']);
  });

  it('stops asking when the page closes', async () => {
    const s = await codeSignIn(signal());
    const c = new AbortController();
    const servers = s.servers(c.signal);
    c.abort();
    await expect(servers).rejects.toMatchObject({ name: 'AbortError' });
    const asked = plex.requests.length;
    await new Promise((r) => setTimeout(r, 30));
    expect(plex.requests.length).toBe(asked);
  });

  it('adds the server, once: a second sign-in to it is its twin', async () => {
    const input = await signedIn();
    const entry = await add(input);
    expect(entry).toMatchObject({ kind: 'plex', name: 'Mock Plex', key: SERVER_ID, enabled: true });
    expect(await sourceInput(entry)).toEqual({ url: '' });
    expect(await addSource(input, signal(), undefined, [entry])).toEqual({ twin: entry });
  });

  it('a link is never taken for Plex', async () => {
    await expect(addSource({ url: 'https://plex.tv', kind: 'plex' }, signal())).rejects.toMatchObject({
      reason: 'not-a-source',
    });
  });
});

describe('a signed-in server', () => {
  let entry: SourceEntry;
  let src: Source;
  beforeAll(async () => {
    entry = await add(await signedIn());
    src = await openSource(entry);
  });

  it('finds a film by provider id, and one without ids by exact title and year', async () => {
    const c = await src.find({ type: 'movie', tmdb: 100002, titles: ['Mock Film 2'], year: 1952 }, signal());
    expect(c).toMatchObject([
      {
        key: '2-20.mp4',
        label: 'Mock Film 2 (1952)',
        format: 'mp4',
        sure: true,
        resolution: 1080,
        languages: ['ITA'],
        subtitles: ['ITA', 'ENG'],
        sizeBytes: 5_000_000_000,
        bitrate: 8000,
      },
    ]);
    expect(await src.find({ type: 'movie', titles: ['Mock Film 3'], year: 1953 }, signal())).toMatchObject([
      { key: '3-30.mp4', sure: true },
    ]);
    expect(await src.lookup!({ type: 'movie', titles: ['No Such Film'], year: 1953 }, signal())).toBe(false);
  });

  it('lists every version, the best first, and leaves out a film split in two files', async () => {
    const c = await src.find({ type: 'movie', tmdb: 100005, titles: ['Mock Film 5'], year: 1955 }, signal());
    expect(c.map((x) => [x.key, x.hdr, x.audio])).toEqual([
      ['5-51.mkv', 'HDR10', 'DTS-HD MA'],
      ['5-50.mp4', undefined, 'AAC'],
    ]);
    expect(await src.find({ type: 'movie', tmdb: 100004, titles: ['Mock Film 4'], year: 1954 }, signal())).toEqual([]);
  });

  it('finds an episode by season and number, grouped by series', async () => {
    const q = { type: 'series' as const, tmdb: 5001, titles: ['Mock Series'], year: 2001, season: 1 };
    expect(await src.find({ ...q, episode: 2 }, signal())).toMatchObject([
      { key: '202-2002.mp4', label: 'Mock Series S1E2', group: '100', sure: true },
    ]);
    expect(await src.find({ ...q, episode: 9 }, signal())).toEqual([]);
  });

  it('streams the original file: header on native, in the link on web; text subtitles beside it', async () => {
    const before = plex.stats.stream;
    const s = await src.stream('2-20.mp4', signal());
    expect(s).toEqual({
      url: `${plex.url}/library/parts/200/1700000000/file.mp4`,
      headers: { 'X-Plex-Token': SERVER_TOKEN },
      format: 'mp4',
      live: false,
      subtitles: [
        {
          url: `${plex.url}/library/streams/9?X-Plex-Token=${encodeURIComponent(SERVER_TOKEN)}`,
          label: 'Italiano',
          format: 'srt',
          language: 'ita',
        },
      ],
    });
    expect(plex.stats.stream).toBe(before);
    web(true);
    try {
      const w = await src.stream('2-20.mp4', signal());
      expect(w.headers).toBeUndefined();
      const res = await fetch(w.url, { headers: { Origin: 'https://x.example' } });
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    } finally {
      web(false);
    }
  });

  it('an item or a version the server no longer has is not-found', async () => {
    for (const key of ['999-20.mp4', '2-999.mp4'])
      await expect(src.stream(key, signal())).rejects.toMatchObject({ reason: 'not-found' });
  });

  it('a new token of the server is asked to the account', async () => {
    plex.options.token = 'new token';
    expect((await src.stream('2-20.mp4', signal())).headers).toEqual({ 'X-Plex-Token': 'new token' });
  });

  it('a server that moved is found where the account says it is now', async () => {
    const at = (uri: string) => ({ uri, address: '192.168.77.7', port: 32400, local: true });
    plex.options.resources = [
      plex.resource({ connections: [{ uri: plex.url, local: false }, at('https://home.example.plex.direct:32400')] }),
    ];
    // Away from home its private addresses do not answer: the public one does.
    const s = await openSource(await add(await signedIn()));
    expect((await s.stream('2-20.mp4', signal())).url).toMatch(plex.url);
    // Home again, and gone from the public one.
    away.delete(HOME);
    away.add(plex.url);
    try {
      expect((await s.stream('2-20.mp4', signal())).url).toMatch(HOME);
    } finally {
      away.delete(plex.url);
      away.add(HOME);
    }
  });
});
