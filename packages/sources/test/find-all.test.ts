// findAll fan-out, the browser rules and adding, with fake sources and a fake fetch (no network).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { platform } from '@monktv/platform';
import { addSource, findAll, openSource, SourceError } from '../src/index';
import type { FindResult, Source, SourceKind, TitleQuery } from '../src/index';

const q: TitleQuery = { type: 'movie', titles: ['x'] };
const fake = (id: string, find: Source['find']): Source => ({
  entry: { id, kind: 'm3u', name: id, enabled: true },
  find,
  stream: () => Promise.reject(new Error('no')),
});

afterEach(() => {
  vi.useRealTimers();
});

describe('findAll', () => {
  it('reports each source once: results, errors, and 8 s timeouts', async () => {
    vi.useFakeTimers();
    let hungSignal: AbortSignal | undefined;
    const sources = [
      fake('ok', async () => [{ key: 'm:1', label: 'X', sure: true }]),
      fake('err', async () => {
        throw new SourceError('auth', 'no');
      }),
      fake('bug', async () => {
        throw new TypeError('boom');
      }),
      fake('hung', (_q, s) => {
        hungSignal = s;
        return new Promise(() => undefined);
      }),
    ];
    const got: Array<[string, FindResult]> = [];
    const done = findAll(sources, q, new AbortController().signal, (s, r) => got.push([s.entry.id, r]));
    await vi.advanceTimersByTimeAsync(8000);
    await done;
    expect(got.map(([id]) => id).sort()).toEqual(['bug', 'err', 'hung', 'ok']);
    const by = (id: string): FindResult => got.find((g) => g[0] === id)![1];
    expect(by('ok')).toEqual({ candidates: [{ key: 'm:1', label: 'X', sure: true }] });
    expect((by('err') as { error: SourceError }).error.reason).toBe('auth');
    expect((by('bug') as { error: SourceError }).error.reason).toBe('unreachable');
    expect((by('hung') as { error: SourceError }).error.reason).toBe('unreachable');
    expect(hungSignal!.aborted).toBe(true);
  });

  it('reports nothing after the caller aborts', async () => {
    const ac = new AbortController();
    const got: string[] = [];
    const p = findAll(
      [fake('slow', (_q, s) => new Promise((_r, j) => s.addEventListener('abort', () => j(new Error('aborted')))))],
      q,
      ac.signal,
      (s) => got.push(s.entry.id),
    );
    ac.abort();
    await p;
    expect(got).toEqual([]);
  });
});

describe('browser rules', () => {
  const p = platform as { webSecurity: boolean; cors: boolean; fetch: typeof fetch };
  const g = globalThis as { location?: unknown };
  const saved = { web: p.webSecurity, cors: p.cors, fetch: p.fetch, location: g.location };
  afterEach(() => {
    p.webSecurity = saved.web;
    p.cors = saved.cors;
    p.fetch = saved.fetch;
    g.location = saved.location;
  });

  it('an https page never requests an http server', async () => {
    p.webSecurity = true;
    g.location = { protocol: 'https:' };
    const calls: string[] = [];
    p.fetch = (u) => {
      calls.push(String(u));
      return Promise.reject(new TypeError('x'));
    };
    const e = await addSource(
      { url: 'http://panel.invalid:8080', user: 'u', pass: 'p' },
      new AbortController().signal,
    ).catch((x: SourceError) => x);
    expect(e).toMatchObject({ reason: 'blocked-here' });
    expect(calls).toEqual([]);
  });

  it('a request the engine refuses (CORS) is blocked-here; where CORS does not apply (native, desktop) unreachable', async () => {
    p.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    const add = () =>
      addSource({ url: 'http://panel.invalid:8080', user: 'u', pass: 'p' }, new AbortController().signal).catch(
        (x: SourceError) => x.reason,
      );
    p.cors = true;
    expect(await add()).toBe('blocked-here');
    p.cors = false;
    expect(await add()).toBe('unreachable');
  });

  it('opening a kind this build lacks fails clearly', async () => {
    await expect(openSource({ id: 'x', kind: 'iptv' as SourceKind, name: 'x', enabled: true })).rejects.toMatchObject({
      reason: 'not-a-source',
    });
  });
});

describe('addSource', () => {
  const p = platform as { fetch: typeof fetch; secrets: { set: (k: string, v: string) => Promise<void> } };
  const saved = { fetch: p.fetch, set: p.secrets.set };
  afterEach(() => {
    p.fetch = saved.fetch;
    p.secrets.set = saved.set;
  });

  it('a device that cannot save the source says so: never "the server did not answer"', async () => {
    // An iOS build without keychain entitlements (an unsigned simulator app): the playlist answers, the save fails.
    const calls: string[] = [];
    p.fetch = (u) => {
      calls.push(String(u));
      return Promise.resolve(new Response('#EXTM3U\n#EXTINF:-1,One\nhttp://h.example/1.ts\n'));
    };
    const keychain = new Error(
      "Calling the 'setValueWithKeyAsync' function has failed\n→ Caused by: A required entitlement isn't present.",
    );
    p.secrets.set = () => Promise.reject(keychain);
    const e = await addSource({ url: 'http://h.example/list.m3u', kind: 'm3u' }, new AbortController().signal).catch(
      (x: unknown) => x,
    );
    expect(e).toBe(keychain);
    expect(e).not.toBeInstanceOf(SourceError);
    expect(calls).toEqual(['http://h.example/list.m3u']);
  });
});
