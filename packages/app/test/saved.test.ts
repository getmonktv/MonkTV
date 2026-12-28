import { describe, expect, it } from 'vitest';
import type { Catalog, TitleDetail } from '@monktv/catalog';
import { createSavedPages, withSavedPages } from '../src/state/saved';
import { testKv } from './kv';

const detail = { id: 's', type: 'series', name: 'S', poster: 'http://i/p.jpg', logo: 'http://i/l.png' } as TitleDetail;
const online = {
  title: async () => detail,
  episodes: async () => [
    { season: 1, episode: 1, name: 'One', still: 'http://i/1.jpg' },
    { season: 1, episode: 2, name: 'Two', still: 'http://i/2.jpg' },
  ],
} as unknown as Catalog;
const no = () => Promise.reject(new Error('offline'));
const offline = { title: no, episodes: no } as unknown as Catalog;
const image = async () => new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/jpeg' } });

describe('Pages of the titles kept on the device', () => {
  it('open with no network, their art with them, until the last file goes', async () => {
    const kv = testKv();
    const never = new AbortController().signal;
    await createSavedPages(kv, image as typeof fetch).keep(online, detail, { season: 1, episode: 2 });
    const pages = createSavedPages(kv, image as typeof fetch);
    const catalog = withSavedPages(offline, pages);
    expect(await catalog.title('s', never)).toMatchObject({ name: 'S', poster: 'data:image/jpeg;base64,AQI=' });
    const eps = await catalog.episodes('s', 1, never);
    expect(eps.map((e) => e.still)).toEqual(['http://i/1.jpg', 'data:image/jpeg;base64,AQI=']);
    await expect(catalog.episodes('s', 2, never)).rejects.toThrow('offline');
    await pages.drop('s');
    await expect(catalog.title('s', never)).rejects.toThrow('offline');
    expect(kv.data.size).toBe(0);
  });

  it('the catalog’s own answer comes first', async () => {
    const pages = createSavedPages(testKv(), image as typeof fetch);
    await pages.keep(online, detail);
    const fresh = { ...online, title: async () => ({ ...detail, name: 'New' }) } as Catalog;
    expect((await withSavedPages(fresh, pages).title('s', new AbortController().signal)).name).toBe('New');
  });
});
