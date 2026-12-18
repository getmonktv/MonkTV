import { lru } from '@monktv/platform';
import { createCinemeta } from './cinemeta';
import type { Provider } from './http';
import { createTmdb } from './tmdb';
import type {
  Catalog,
  CatalogOptions,
  CatalogStore,
  Episode,
  ListLink,
  MediaType,
  Row,
  RowDef,
  Title,
  TitleDetail,
  TmdbPage,
} from './types';

export * from './types';
export { findSegments } from './segments';
export * from './sports';

const TMDB_PAGE =
  /^(?:https?:\/\/)?(?:[\w-]+\.)*themoviedb\.org\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(list|collection|company|network|person|keyword|genre)\/(\d+)(?:-[^/?#]*)?(?:\/(movie|tv))?\/?(?:[?#].*)?$/i;
const MDB_LIST = /^(?:https?:\/\/)?(?:www\.)?mdblist\.com\/lists\/([\w.-]+)\/([\w.-]+)(?:\/json)?\/?(?:[?#].*)?$/i;
const SITES: [RegExp, Extract<ListLink, { site: string }>['site']][] = [
  [/(^|\.)themoviedb\.org$/, 'TMDB'],
  [/(^|\.)mdblist\.com$/, 'MDBList'],
  [/(^|\.)imdb\.com$/, 'IMDb'],
  [/(^|\.)(letterboxd\.com|boxd\.it)$/, 'Letterboxd'],
];

/** A TMDB backdrop at the size of a card (w780) rather than of the screen (w1280): a 16:9 card on a 1080p TV is at most
 *  about 640 px wide, and a w1280 decodes about 2.7× its pixels. Other images are left as they are. */
export function cardArt(url: string | undefined): string | undefined {
  return url && url.replace('image.tmdb.org/t/p/w1280/', 'image.tmdb.org/t/p/w780/');
}

/** What a pasted link is, without a request: a TMDB page (themoviedb.org/[lang/]<list|collection|company|network|
 *  person|keyword|genre>/<id>[-slug][/movie|tv], or a bare number: a TMDB list), an MDBList list
 *  (mdblist.com/lists/user/slug; '/json' and a query dropped), or the list site of a link it cannot use. undefined:
 *  not a list site's link. */
export function parseListLink(text: string): ListLink | undefined {
  const s = text.trim();
  if (/^\d+$/.test(s)) return Number(s) > 0 ? { def: { kind: 'tmdb', of: 'list', id: Number(s) } } : undefined;
  const t = TMDB_PAGE.exec(s);
  if (t && Number(t[2]) > 0) {
    const of = (t[1] as string).toLowerCase() as TmdbPage;
    const media = (t[3] || '').toLowerCase();
    // Only these pages are split by type on TMDB's site; a list keeps its own mix, a network airs series, a collection
    // is a saga of films.
    const typed = of === 'company' || of === 'keyword' || of === 'genre' || of === 'person';
    const type: MediaType | undefined = !media || !typed ? undefined : media === 'tv' ? 'series' : 'movie';
    return { def: { kind: 'tmdb', of, id: Number(t[2]), ...(type ? { type } : {}) } };
  }
  const m = MDB_LIST.exec(s);
  if (m) return { def: { kind: 'mdblist', path: `${m[1]}/${m[2]}` } };
  const host = /^(?:https?:\/\/)?([\w-]+(?:\.[\w-]+)+)(?:[:/?#]|$)/i.exec(s);
  const site = host ? SITES.find(([re]) => re.test((host[1] as string).toLowerCase())) : undefined;
  return site ? { site: site[1] } : undefined;
}

/** The link `parseListLink` reads back as this row. */
export function listLink(def: Exclude<RowDef, { kind: 'discover' }>): string {
  if (def.kind === 'mdblist') return `https://mdblist.com/lists/${def.path}`;
  const media = def.type ? (def.type === 'movie' ? '/movie' : '/tv') : '';
  return `https://www.themoviedb.org/${def.of}/${def.id}${media}`;
}

export function createCatalog(options: CatalogOptions): Catalog {
  const inner = options.tmdbKey ? createTmdb(options.tmdbKey, options.language) : createCinemeta();
  // TMDB answers depend on the language; Cinemeta is English only. The key itself is never part of it.
  const id = options.tmdbKey ? `tmdb|${options.language}` : 'cinemeta';
  const catalog = remembered(inner);
  return options.store ? kept(catalog, options.store, id) : catalog;
}

const KNOWN_MAX = 30;
const KNOWN_MS = 30 * 60_000;
/** Logos of the cards in view (a URL, '' for none): a few rows' worth. */
const LOGOS_MAX = 300;

/** Recent details and seasons, mapped (a TMDB detail is 100-400 KB raw, a few KB mapped; the raw answer is not kept):
 *  the one copy the title page, the player and Home share. A title is kept under each id it answers to (the one asked,
 *  its own, its IMDb id): up to 3 keys of the 2 × KNOWN_MAX. */
function remembered(inner: Provider): Catalog {
  const titles = lru<string, TitleDetail>(KNOWN_MAX * 2, { ttl: KNOWN_MS });
  const seasons = lru<string, Episode[]>(KNOWN_MAX, { ttl: KNOWN_MS });
  const logos = lru<string, string>(LOGOS_MAX, { ttl: KNOWN_MS });
  const knownLogo = (id: string): string | undefined => {
    const t = titles.get(id);
    return t ? (t.logo ?? '') : logos.get(id);
  };
  return {
    ...inner,
    async logo(id, signal) {
      const known = knownLogo(id);
      if (known !== undefined) return known || undefined;
      const u = await inner.logo(id, signal);
      logos.set(id, u ?? '');
      return u;
    },
    async title(id, signal) {
      const known = titles.get(id);
      if (known) return known;
      const d = await inner.title(id, signal);
      for (const k of [d.imdb ? `imdb:${d.imdb}` : '', d.id, id]) if (k) titles.set(k, d);
      return d;
    },
    async episodes(id, season, signal) {
      const key = `${id}|${season}`;
      const known = seasons.get(key);
      if (known) return known;
      const list = await inner.episodes(id, season, signal);
      seasons.set(key, list);
      return list;
    },
    knownTitle: (id) => titles.get(id),
    knownEpisodes: (id, season) => seasons.get(`${id}|${season}`),
    knownLogo: (id) => knownLogo(id) || undefined,
  };
}

const FRESH_MS = 6 * 3600_000; // younger: no request at all
const SHOW_MS = 3 * 86400_000; // younger: shown at once, refreshed in the background
const RESCUE_MS = 30 * 86400_000; // younger: still shown when the network fails
const MAX_TEXT = 512 * 1024; // JSON length of the saved value; the least recently used rows go first
const SAVE_AFTER_MS = 1000; // a burst of rows is one write

interface Kept {
  at: number;
  titles: Title[];
}
interface Saved {
  v: 1;
  id: string;
  rows: Record<string, Kept>;
}

const aborted = (e: unknown): boolean => !!e && (e as Error).name === 'AbortError';

/**
 * Stale-while-revalidate first pages, kept by row id: mapped titles only (catalog ids, names, overviews, public image
 * URLs), so neither a key, a request path nor anything typed is ever stored. A page younger than 3 days shows at once
 * (and refreshes in the background after 6 hours, for the next start: nothing moves under the user now); an older one
 * is asked for again and still shown, up to 30 days, when the network fails. Pages > 1, genre rows, details and search
 * are never kept.
 */
function kept(inner: Catalog, store: CatalogStore, id: string): Catalog {
  // Last-use order: the first entry goes first when the value grows too big.
  const rows = new Map<string, Kept>();
  const use = (key: string, e: Kept): void => {
    rows.delete(key);
    rows.set(key, e);
  };
  let read: Promise<void> | undefined;
  const ready = (): Promise<void> =>
    (read =
      read ||
      Promise.resolve()
        .then(() => store.load())
        .then(
          (v) => {
            // Another language or provider, or another format: ignored, and overwritten by the next save.
            const s = v as Saved | undefined;
            if (!s || s.v !== 1 || s.id !== id || !s.rows || typeof s.rows !== 'object') return;
            const now = Date.now();
            for (const k of Object.keys(s.rows)) {
              const e = s.rows[k];
              if (e && Array.isArray(e.titles) && now - e.at < RESCUE_MS && !rows.has(k)) rows.set(k, e);
            }
          },
          () => undefined,
        ));

  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = (): void => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      const value: Saved = { v: 1, id, rows: {} };
      rows.forEach((e, k) => {
        value.rows[k] = e;
      });
      while (rows.size && JSON.stringify(value).length > MAX_TEXT) {
        const oldest = rows.keys().next().value as string;
        rows.delete(oldest);
        delete value.rows[oldest];
      }
      store.save(value);
    }, SAVE_AFTER_MS);
  };
  const keep = (key: string, titles: Title[]): void => {
    if (!titles.length) return;
    use(key, { at: Date.now(), titles });
    save();
  };

  // One refresh per row at a time, never cancelled with a screen.
  const refreshing = new Set<string>();
  const refresh = (row: Row): void => {
    if (refreshing.has(row.id)) return;
    refreshing.add(row.id);
    row
      .load(1, new AbortController().signal)
      .then(
        (titles) => keep(row.id, titles),
        () => undefined,
      )
      .then(() => refreshing.delete(row.id));
  };

  const wrap = (row: Row): Row => ({
    ...row,
    cached() {
      const e = rows.get(row.id);
      const age = e ? Date.now() - e.at : Infinity;
      if (!e || age >= SHOW_MS) return undefined;
      if (age >= FRESH_MS) refresh(row);
      return e.titles;
    },
    async load(page, signal) {
      if (page > 1) return row.load(page, signal);
      await ready();
      const e = rows.get(row.id);
      const age = e ? Date.now() - e.at : Infinity;
      if (e && age < SHOW_MS) {
        use(row.id, e);
        if (age >= FRESH_MS) refresh(row);
        return e.titles;
      }
      try {
        const titles = await row.load(1, signal);
        keep(row.id, titles);
        return titles;
      } catch (err) {
        if (e && age < RESCUE_MS && !aborted(err)) return e.titles;
        throw err;
      }
    },
  });

  return {
    ...inner,
    ready,
    rows: (type) => inner.rows(type).map(wrap),
    // Kept under its own namespace, so a custom row never shares a page with a built-in one. Only titles are kept: no
    // definition, URL or key.
    customRow: (rowId, def) => {
      const r = inner.customRow(rowId, def);
      return r && wrap({ ...r, id: `custom:${rowId}` });
    },
  };
}
