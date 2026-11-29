// The heavy part of the content runtime, loaded with a dynamic import when the first request is needed: one metadata
// provider with one key and one language. Its HttpRouter is its own, never the IPTV one (that has the provider's spacing
// and cooldowns), and is new per session, so the block after a 401 does not outlive the key. Answers stay in memory,
// bounded and with a TTL; callers share a request in flight; a failure is never kept.
import { comparableTitle } from '@tuo/catalog-store';
import { CINEMETA_MAX_AGE_MS, cleanTitle, failedResult, isFailedResult, linkMeta, mergeMeta } from '@tuo/meta-core';
import { createHttpRouter, type FetchLike, type MovieDetail, type RowView, type SeriesDetail } from '@tuo/source-core';
import type { MetaContext, MetaMatch, MetaQuery } from '@tuo/meta-core';
import type { BuildTarget, ContentCard, ContentListId, ItemRef, MetaId, MetaProviderEntry, MetaRecord, MetaView } from '../contracts';

type Kind = ContentCard['kind'];

/** How long lists, searches, titles and matches are used again. */
const TMDB_TTL_MS = 6 * 3_600_000;
const CACHE_MAX = 200;
/** Spacing of metadata requests (documented router policy); the providers' dispatchers limit how many run at once. The
 *  429 pause uses the same limits as theirs, so their one retry is not refused by a longer router cooldown. */
const POLICY = { minSpacingMs: 40, retryAfterDefaultMs: 10_000, retryAfterClampMs: [1000, 60_000] } as const;

export interface SessionOptions {
  entry: MetaProviderEntry;
  secrets: Readonly<Record<string, string>>;
  lang: string;
  target: BuildTarget;
  fetch: FetchLike;
  pageProtocol?: string;
  baseUrl?: string;
  now?: () => number;
}

/** Every call resolves; a failed list or search is `[]` marked with failedResult. */
export interface Session {
  list(id: ContentListId, kind: Kind): Promise<ContentCard[]>;
  search(q: string, kind: Kind): Promise<ContentCard[]>;
  title(id: MetaId): Promise<Partial<MetaRecord> | undefined>;
  view(ref: ItemRef, row: RowView, detail?: MovieDetail | SeriesDetail): Promise<MetaView | undefined>;
  /** Ends its requests (queued and running). */
  close(): void;
}

export function createSession(o: SessionOptions): Session {
  const now = o.now ?? (() => Date.now());
  const ttl = o.entry.id === 'cinemeta' ? CINEMETA_MAX_AGE_MS : TMDB_TTL_MS;
  const abort = new AbortController();
  const http = createHttpRouter(
    { fetch: o.fetch, canSetForbiddenHeaders: o.target.canSetForbiddenHeaders, corsApplies: o.target.corsApplies },
    { policy: POLICY, ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}) },
  );
  const ctx: MetaContext = { http, signal: abort.signal, lang: o.lang, deviceClass: o.target.deviceClass, secrets: o.secrets, ...(o.baseUrl ? { baseUrl: o.baseUrl } : {}) };
  const provider = o.entry.load();
  const cache = new Map<string, { value: Promise<object>; until: number }>();

  /** `load`, or its answer (or request in flight) of the last `ttl` ms; the least recently used entries go first. */
  function cached<T extends object>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    cache.delete(key);
    const entry = hit && hit.until > now() ? hit : { value: load(), until: now() + ttl };
    cache.set(key, entry);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    if (entry !== hit) {
      const drop = (): void => { if (cache.get(key) === entry) cache.delete(key); };
      entry.value.then((v) => { if (isFailedResult(v)) drop(); }, drop);
    }
    return entry.value as Promise<T>;
  }
  const record = (id: MetaId): Promise<Partial<MetaRecord>> => cached(`title|${id}`, async () => (await provider).fetch(id, [], ctx));

  /** The provider's id of a library item; `match` is null when nothing matches. */
  function match(query: MetaQuery): Promise<{ match: MetaMatch | null }> {
    const key = `match|${query.kind}|${query.ids.tmdb ?? ''}|${query.title.title}|${query.year ?? ''}`;
    return cached(key, async () => {
      // linkMeta calls `set` only for an answer that may be kept: not after a failure.
      let keep = false;
      const found = await linkMeta(query, [await provider], { key, match: { get: async () => undefined, set: async () => { keep = true; } } }, ctx);
      return found || keep ? { match: found } : failedResult({ match: found });
    });
  }

  const cards = (key: string, load: () => Promise<ContentCard[]>): Promise<ContentCard[]> => cached(key, load).catch(() => failedResult([]));

  return {
    list: (id, kind) => cards(`list|${kind}|${id}`, async () => {
      const c = (await provider).content;
      return c ? c.list(kind, id, 1, ctx) : [];
    }),
    search: (q, kind) => cards(`search|${kind}|${q.toLowerCase()}`, async () => {
      const c = (await provider).content;
      return c ? c.search(kind, q, ctx) : [];
    }),
    async title(id) {
      try {
        const r = await record(id);
        return r.id ? r : undefined;
      } catch (_e) { return undefined; }
    },
    async view(ref, row, detail) {
      try {
        if (ref.kind === 'live') return undefined;
        const title = cleanTitle(row.name);
        const query: MetaQuery = { kind: ref.kind, ids: detail?.tmdb ? { tmdb: detail.tmdb } : {}, title, lang: o.lang, ...(title.year ? { year: title.year } : {}) };
        const m = (await match(query)).match;
        const rec = m ? await record(m.id) : undefined;
        if (!rec || !rec.id) return undefined;
        // A wrong id must not show another film: no equal title and years more than 1 apart (the matchTitles rule). The
        // year comes from the name only: the provider detail's date can come from the same wrong id.
        const own = comparableTitle(row.name).title;
        const known = (rec.titles ?? (rec.title ? [rec.title] : [])).map((t) => comparableTitle(t).title);
        const sameTitle = !!own && known.indexOf(own) >= 0;
        if (!sameTitle && title.year && rec.year && Math.abs(title.year - rec.year) > 1) return undefined;
        const base: MovieDetail | SeriesDetail = detail ?? (ref.kind === 'series' ? { ref, seasons: [], episodes: [] } : { ref });
        // The language of the provider's plots is unknown: they only beat a record in a language the user did not choose.
        const prefer = rec.lang && rec.lang !== o.lang ? o.lang : '';
        return mergeMeta(base, [rec], { order: [o.entry.id, 'provider'], preferProviderPlotWhenLang: prefer });
      } catch (_e) { return undefined; }
    },
    close() { abort.abort(); },
  };
}
