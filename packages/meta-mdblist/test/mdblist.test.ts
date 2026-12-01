// The MDBList client with a stand-in for the HTTP router: what it asks, what it keeps of an answer, and its failures.
import { describe, expect, it } from 'vitest';
import type { ContentListId, MetaContext } from '@monktv/meta-core';
import type { HttpResult, HttpRouter } from '@monktv/source-core';
import { MDBLIST_LISTS } from '../src/descriptor';
import { createMdblist } from '../src/index';

function ask(answer: Partial<HttpResult> | Error) {
  const asked: [string, unknown][] = [];
  const http = { for: () => ({ get: async (url: string, o: { lane?: string; headers?: unknown }) => {
    asked.push([url, o.lane]);
    if (o.headers) throw new Error('no header is sent');
    if (answer instanceof Error) throw answer;
    return { status: 200, finalUrl: url, redirected: false, headers: () => null, ...answer };
  } }) } as unknown as HttpRouter;
  const ctx: MetaContext = { http, signal: new AbortController().signal, lang: 'it', deviceClass: 'desktop' };
  return { asked, ids: (kind: 'movie' | 'series', id: ContentListId) => createMdblist().ids(kind, id, ctx) };
}

describe('createMdblist', () => {
  it('keeps the order; drops the other kind, adult rows, repeated and broken ids', async () => {
    const json = [{ id: 5, mediatype: 'movie', rank: 1000 }, { id: 3, mediatype: 'movie', rank: 500 }, { id: 8, mediatype: 'show' }, { id: 5, mediatype: 'movie' },
      { id: 9, mediatype: 'movie', adult: 1 }, { id: '7', mediatype: 'movie' }, { id: 0, mediatype: 'movie' }, null, {}];
    const x = ask({ json });
    expect(await x.ids('movie', 'trending')).toEqual([5, 3]);
    expect(x.asked).toEqual([['https://mdblist.com/lists/snoak/trending-movies/json', 'background']]);
    expect(await ask({ json }).ids('series', 'anime')).toEqual([8]);
    expect(await ask({ json: [] }).ids('series', 'anime')).toEqual([]);
  });

  it('every list of the descriptor has an address of its own, without a query; another list is not asked', async () => {
    const x = ask({ json: [] });
    for (const kind of ['movie', 'series'] as const) for (const id of MDBLIST_LISTS[kind]) expect(await x.ids(kind, id)).toEqual([]);
    const urls = x.asked.map(([u]) => u);
    expect([urls.length, new Set(urls).size, urls.some((u) => u.includes('?'))]).toEqual([9, 9, false]);
    expect([await x.ids('movie', 'popular'), await x.ids('movie', 'anime'), x.asked.length]).toEqual([undefined, undefined, 9]);
  });

  it('a refusal, another answer or no network is undefined, never an empty list', async () => {
    for (const a of [{ status: 403, json: [] }, { status: 429 }, { json: { error: 'x' } }, {}, new Error('offline')]) {
      expect(await ask(a).ids('movie', 'imdb')).toBeUndefined();
    }
  });
});
