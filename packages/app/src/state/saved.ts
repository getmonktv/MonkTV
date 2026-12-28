// The pages of the titles kept on the device (play/downloads.ts), so they open with no network: the catalog's detail,
// the seasons with a downloaded episode, and their art as data URLs. One kv value per title, written when a download is
// asked for and dropped with the title's last file.
import type { Kv } from '@monktv/platform/types';
import type { Catalog, Episode, Title, TitleDetail } from '@monktv/catalog';
import { cardArt } from '@monktv/catalog';
import { lru } from '@monktv/platform';

interface SavedPage {
  detail: TitleDetail;
  /** By season number. */
  seasons: Record<number, Episode[]>;
}

export interface SavedPages {
  get(titleId: string): Promise<SavedPage | undefined>;
  /** Keeps the title's page (and an episode's season), as `catalog` gives it now. Never rejects. */
  keep(catalog: Catalog, title: Title, ep?: { season: number; episode: number }): Promise<void>;
  drop(titleId: string): Promise<void>;
}

/** How long a kept title's page waits for the catalog. */
const WAIT_MS = 2000;
const keyOf = (titleId: string): string => `app:saved:${titleId}`;
const isData = (url: string | undefined): boolean => !!url && url.indexOf('data:') === 0;

export function createSavedPages(kv: Kv, fetch: typeof globalThis.fetch): SavedPages {
  const pages = lru<string, SavedPage>(4);
  /** One change at a time: a season asks for its episodes together. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = (f: () => Promise<void>): Promise<void> => {
    const p = last.then(f).catch(() => undefined);
    last = p;
    return p;
  };
  const get = async (id: string): Promise<SavedPage | undefined> => {
    const known = pages.get(id);
    if (known) return known;
    const p = await kv.get<SavedPage>(keyOf(id)).catch(() => undefined);
    if (p) pages.set(id, p);
    return p;
  };
  /** The image itself; its address when it cannot be read here (it then shows only online). */
  const art = async (url: string | undefined): Promise<string | undefined> => {
    if (!url || isData(url)) return url;
    try {
      const res = await fetch(url);
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || type.indexOf('image/') !== 0) return url;
      const b = new Uint8Array(await res.arrayBuffer());
      let s = '';
      for (let i = 0; i < b.length; i += 0x8000)
        s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as unknown as number[]);
      return `data:${type};base64,${btoa(s)}`;
    } catch {
      return url;
    }
  };
  return {
    get,
    keep: (catalog, title, ep) =>
      inTurn(async () => {
        const never = new AbortController().signal;
        const had = await get(title.id);
        const page: SavedPage = had ? { ...had, seasons: { ...had.seasons } } : { detail: { ...title }, seasons: {} };
        if (!had || !isData(had.detail.poster)) {
          const d: TitleDetail = await catalog.title(title.id, never).catch(() => title);
          // What needs the network stays out: other titles, faces, the trailer, the logo (the name is drawn).
          const { similar: _s, collection: _c, trailers: _t, streams: _w, logo: _l, cast, ...rest } = d;
          page.detail = {
            ...rest,
            ...(cast ? { cast: cast.map(({ name, role, director }) => ({ name, role, director })) } : {}),
            poster: await art(d.poster),
            backdrop: await art(cardArt(d.backdrop)),
          };
        }
        if (ep) {
          const list =
            page.seasons[ep.season] ?? (await catalog.episodes(title.id, ep.season, never).catch(() => undefined));
          if (list) {
            const of = list.find((e) => e.episode === ep.episode);
            const still = await art(of?.still);
            page.seasons[ep.season] = list.map((e) => (e === of && still ? { ...e, still } : e));
          }
        }
        pages.set(title.id, page);
        await kv.set(keyOf(title.id), page);
      }),
    drop: (id) =>
      inTurn(async () => {
        pages.delete(id);
        await kv.del(keyOf(id));
      }),
  };
}

/** `catalog`, whose pages of kept titles open from the device when it cannot answer. */
export function withSavedPages(catalog: Catalog, pages: SavedPages): Catalog {
  const or = async <T>(asked: Promise<T>, id: string, saved: (p: SavedPage) => T | undefined, signal: AbortSignal) => {
    const kept = pages.get(id).then((p) => p && saved(p));
    // A connection with no internet behind it (a plane's Wi-Fi) answers nothing: the page does not wait for it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<T>((ok) => {
      timer = setTimeout(() => void kept.then((v) => v !== undefined && !signal.aborted && ok(v)), WAIT_MS);
    });
    try {
      return await Promise.race([asked, late]);
    } catch (e) {
      const v = signal.aborted ? undefined : await kept;
      if (v === undefined) throw e;
      return v;
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    ...catalog,
    title: (id, signal) => or(catalog.title(id, signal), id, (p) => p.detail, signal),
    episodes: (id, season, signal) => or(catalog.episodes(id, season, signal), id, (p) => p.seasons[season], signal),
  };
}
