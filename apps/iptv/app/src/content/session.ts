// The heavy part of the content runtime, loaded with a dynamic import when the first request is needed: one metadata
// provider with one key and one language. Its HttpRouter is its own, never the IPTV one (that has the provider's spacing
// and cooldowns), and is new per session, so the block after a 401 does not outlive the key. Answers stay in memory,
// bounded and with a TTL; callers share a request in flight; a failure is never kept.
import { comparableTitle } from '@monktv/catalog-store';
import { CINEMETA_MAX_AGE_MS, cleanTitle, failedResult, isFailedResult, linkMeta, mergeMeta } from '@monktv/meta-core';
import { createHttpRouter, type FetchLike, type MovieDetail, type RowView, type SeriesDetail } from '@monktv/source-core';
import type { ListSourceEntry, MetaContext, MetaMatch, MetaQuery } from '@monktv/meta-core';
import type { BuildTarget, ContentCard, ContentListId, ItemRef, MetaId, MetaProviderEntry, MetaRecord, MetaView } from '../contracts';

type Kind = ContentCard['kind'];

/** How long lists, searches, titles and matches are used again. */
const TMDB_TTL_MS = 6 * 3_600_000;
const CACHE_MAX = 400;
/** A list service's answer is used for a day (MDBList's own max-age). After a failure it is not asked for half an hour. */
const IDS_TTL_MS = 24 * 3_600_000;
const IDS_REST_MS = 30 * 60_000;
/** Cards of a list service's list: what a Home row shows (ROW_LIMIT). Each one is a request. */
export const IDS_MAX = 12;
/** Spacing of metadata requests (documented router policy); the providers' dispatchers limit how many run at once. The
 *  429 pause uses the same limits as theirs, so their one retry is not refused by a longer router cooldown. */
const POLICY = { minSpacingMs: 40, retryAfterDefaultMs: 10_000, retryAfterClampMs: [1000, 60_000] } as const;

export interface SessionOptions {
  entry: MetaProviderEntry;
  /** Where they have a list, they say what is in it; the provider's own list is used when they cannot. */
  lists?: readonly ListSourceEntry[];
  secrets: Readonly<Record<string, string>>;
  lang: string;
  target: BuildTarget;
  fetch: FetchLike;
  pageProtocol?: string;
  baseUrl?: string;
  listsBase?: string;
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

  /** `load`, or its answer (or request in flight) of the last `keep` ms; the least recently used entries go first. */
  function cached<T extends object>(key: string, load: () => Promise<T>, keep = ttl): Promise<T> {
    const hit = cache.get(key);
    cache.delete(key);
    const entry = hit && hit.until > now() ? hit : { value: load(), until: now() + keep };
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

  /** When each list service may be asked again. */
  const rest = new Map<string, number>();
  /** One question at a time: after a failure the lists that wait are not asked for either. */
  let turn: Promise<unknown> = Promise.resolve();
  /** The ids of a list from the first service that has it; undefined when none has, or it failed. */
  async function idsOf(id: ContentListId, kind: Kind): Promise<readonly number[] | undefined> {
    const from = (o.lists ?? []).find((l) => l.lists[kind].indexOf(id) >= 0);
    if (!from || (rest.get(from.id) ?? 0) > now()) return undefined;
    const { baseUrl: _provider, secrets: _keys, ...own } = ctx; // the provider's key is never in reach of another service
    const ask = async (): Promise<{ ids: readonly number[] | undefined }> => {
      if (abort.signal.aborted || (rest.get(from.id) ?? 0) > now()) return failedResult({ ids: undefined });
      const ids = await from.load().then((s) => s.ids(kind, id, { ...own, ...(o.listsBase ? { baseUrl: `${o.listsBase}/${from.id}` } : {}) })).catch(() => undefined);
      if (ids) return { ids };
      if (!abort.signal.aborted) rest.set(from.id, now() + IDS_REST_MS);
      return failedResult({ ids: undefined });
    };
    return (await cached(`ids|${kind}|${id}`, () => {
      const mine = turn.then(ask);
      turn = mine;
      return mine;
    }, IDS_TTL_MS)).ids;
  }
  /** Their cards, in order. In the background lane, one at a time: a search or a title page never waits for them.
   *  Marked as failed, so not kept, when a request failed. */
  async function cardsByTmdb(ids: readonly number[], kind: Kind): Promise<ContentCard[]> {
    const c = (await provider).content;
    const found = await Promise.all(ids.slice(0, IDS_MAX).map((n) => cards(`card|${kind}|${n}`, async () => (
      c?.byTmdb ? c.byTmdb(kind, n, { ...ctx, priority: 'background' }) : []))));
    const all = found.reduce<ContentCard[]>((out, x) => out.concat(x), []);
    return found.some((x) => isFailedResult(x)) ? failedResult(all) : all;
  }

  return {
    list: (id, kind) => cards(`list|${kind}|${id}`, async () => {
      const ids = await idsOf(id, kind);
      const listed = ids && ids.length ? await cardsByTmdb(ids, kind) : [];
      if (listed.length) return listed;
      const c = (await provider).content;
      // Nothing else has this list: not kept, so it is asked for again once the service may be.
      if (c && c.lists[kind].indexOf(id) < 0) return ids && !isFailedResult(listed) ? listed : failedResult(listed);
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
