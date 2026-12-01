// Requests to add-ons: the manifest, the streams of one opened title, catalogue pages. Every answer is bounded in size
// and time. A failure is a typed reason, never a message: no URL reaches an error or a log.
import { classifyFinalUrl, isHttpError } from '@monktv/source-core';
import type { AbortSignalLike, HttpResult, HttpRouter } from '@monktv/source-core';
import { configureUrl, resourceUrl } from './install';
import type { AddonInstall, Extra } from './install';
import { parseManifest, streamId } from './manifest';
import type { AddonCatalog, AddonManifest, StreamRequest } from './manifest';
import { parseStreams } from './streams';
import type { AddonStream, StreamList } from './streams';
import { count, field, httpUrl, idText, isObject, text } from './read';
import type { Json } from './read';

/** 'cors': blocked by CORS or the host cannot be reached (a browser does not tell them apart). 'network': the same
 *  without CORS. 'cooldown': the router waits after a 401, 403, 429 or 503 of this host (`retryAt`). */
export type AddonErrorReason =
  | 'network' | 'cors' | 'mixed-content' | 'timeout' | 'http-status' | 'too-large' | 'invalid-json' | 'invalid-answer' | 'cooldown' | 'aborted';
export interface AddonError { reason: AddonErrorReason; status?: number; retryAt?: number }

export type AddonManifestResult =
  | { ok: true; manifest: AddonManifest }
  /** Not usable until it is configured. `configureUrl` is a secret: shown or opened only when the user asks. The page
   *  gives a new install URL. */
  | { ok: false; error: { reason: 'needs-configuration' }; manifest: AddonManifest; configureUrl: string }
  | { ok: false; error: { reason: 'invalid-manifest'; field: string } }
  | { ok: false; error: AddonError };

export interface InstalledAddon { install: AddonInstall; manifest: AddonManifest }

export interface AddonStreams extends StreamList {
  /** AddonInstall.id. */
  addon: string;
  /** 'loading' can have older streams (a refresh, or a stale answer that is being replaced). */
  status: 'loading' | 'done' | 'error';
  /** The streams are an older answer that its add-on lets be used meanwhile (staleRevalidate, staleError). */
  stale?: boolean;
  error?: AddonError;
}

/** The streams of one opened title: make it when its page opens, abort its signal when the page is left. */
export interface TitleStreams {
  /** The add-ons that answer this title, in the given order. Reading it makes no request. */
  readonly addons: readonly string[];
  /** Asks each of them once: more calls change nothing. Never rejects; ends when all have answered, or on abort. */
  ask(): Promise<void>;
  /** The user asks again, one add-on or all: the memory is not used. An older answer that comes later is dropped. */
  refresh(addon?: string): Promise<void>;
  /** What is known now, one entry per add-on asked, in order. A new array after each change. */
  results(): readonly AddonStreams[];
}

/** A catalogue entry. Its id is the add-on's own: only tt… and tmdb:… ids name a public title. */
export interface AddonCard { id: string; type: string; name: string; poster?: string; posterShape?: string; year?: number;
  description?: string }
/** `next`: the `skip` of the next page; none when there are no more pages. */
export type CatalogPage = { ok: true; cards: readonly AddonCard[]; next?: number } | { ok: false; error: AddonError };

export interface AddonClientOptions {
  /** One router per add-on is best (id → router): two add-ons of one host then share no queue and no cooldown. Its
   *  fetch should use `cache: 'no-store'`: without it the browser may keep the answers on disk. */
  http: HttpRouter | ((addon: string) => HttpRouter);
  /** Protocol of the page: on 'https:' an http add-on is refused without a request. */
  pageProtocol?: string;
  /** The longest wait for one answer, its time in the router's queue included (10 s). */
  timeoutMs?: number;
  now?: () => number;
}
export interface AddonClient {
  manifest(install: AddonInstall, signal?: AbortSignalLike): Promise<AddonManifestResult>;
  /** `onChange` comes after each change of results(): the first time when ask() starts, never after the abort. */
  title(request: StreamRequest, addons: readonly InstalledAddon[], o: { signal: AbortSignalLike; onChange?: () => void }): TitleStreams;
  /** One page (catalogRequest makes its parts). */
  catalog(addon: InstalledAddon, catalog: AddonCatalog, extra: Extra, signal?: AbortSignalLike): Promise<CatalogPage>;
  /** Forgets every stream answer, or those of one add-on (removed, or its URL changed). Answers on their way are not kept. */
  forget(install?: AddonInstall): void;
}

export const ADDON_TIMEOUT_MS = 10_000;
export const MAX_MANIFEST_BYTES = 512 * 1024;
export const MAX_ANSWER_BYTES = 1024 * 1024;
export const CATALOG_PAGE = 100;
/** The memory: how many answers, and the longest an answer is used (stale time included), whatever its add-on says.
 *  Links with a query or with request headers are often temporary. */
const CACHE_MAX = 40, KEEP_MS = 10 * 60_000, KEEP_TEMPORARY_MS = 60_000;

interface Cached { install: string; list: StreamList; fresh: number; revalidate: number; error: number }

/** What the add-on allows, in ms. The SDK puts the documented fields both in the answer and in Cache-Control
 *  (stremio-addon-sdk src/getRouter.js): the field first, then the header. */
function lifetimes(json: Json, header: string | null): { fresh: number; revalidate: number; error: number } | undefined {
  const cc = header ?? '';
  if (/(^|[,\s])(no-store|no-cache)([,\s=]|$)/i.test(cc)) return undefined;
  const ms = (name: string, directive: string): number => {
    const m = new RegExp(`(?:^|[,\\s])${directive}\\s*=\\s*"?(\\d+)`, 'i').exec(cc);
    return (count(field(json, name)) ?? (m ? Number(m[1]) : 0)) * 1000;
  };
  return { fresh: ms('cacheMaxAge', 'max-age'), revalidate: ms('staleRevalidate', 'stale-while-revalidate'), error: ms('staleError', 'stale-if-error') };
}

const isTemporary = (s: AddonStream): boolean => s.url.indexOf('?') >= 0 || !!s.headers;

function cardOf(m: unknown): AddonCard | undefined {
  if (!isObject(m)) return undefined;
  const id = idText(field(m, 'id')), type = idText(field(m, 'type')), name = text(field(m, 'name'), 500);
  if (!id || !type || !name) return undefined;
  const c: AddonCard = { id, type, name };
  const poster = httpUrl(field(m, 'poster')), shape = text(field(m, 'posterShape'), 32), description = text(field(m, 'description'), 2000);
  const year = /^\s*(\d{4})/.exec(String(field(m, 'releaseInfo') ?? field(m, 'year') ?? ''));
  if (poster) c.poster = poster;
  if (shape) c.posterShape = shape;
  if (year) c.year = Number(year[1]);
  if (description) c.description = description;
  return c;
}

/**
 * The extra values of a catalogue request: `want` plus the first option of each required extra that is missing (as
 * stremio-core's default_required_extra). Undefined when the catalogue cannot answer it: an extra that it does not
 * support, or a required one without a value (a catalogue that only searches).
 */
export function catalogRequest(c: AddonCatalog, want: Readonly<Record<string, string | number>> = {}): Extra | undefined {
  const out: [string, string][] = [];
  for (const name of Object.keys(want)) {
    if (!c.extra.some((e) => e.name === name)) return undefined;
    if (name !== 'skip' || Number(want[name]) > 0) out.push([name, String(want[name])]);
  }
  for (const e of c.extra) {
    if (!e.isRequired || out.some(([n]) => n === e.name)) continue;
    if (!e.options.length) return undefined;
    out.push([e.name, e.options[0] as string]);
  }
  return out;
}

export function createAddonClient(o: AddonClientOptions): AddonClient {
  const now = o.now ?? (() => Date.now());
  const timeoutMs = o.timeoutMs ?? ADDON_TIMEOUT_MS;
  const cache = new Map<string, Cached>();
  /** Changes with each forget(). */
  let memory = {};

  /** One GET, with a deadline that also covers the wait in the router's queue. */
  function get(install: AddonInstall, url: string, maxBytes: number, signal?: AbortSignalLike): Promise<HttpResult | AddonError> {
    if (signal && signal.aborted) return Promise.resolve({ reason: 'aborted' });
    if (classifyFinalUrl(o.pageProtocol, url) !== 'ok') return Promise.resolve({ reason: 'mixed-content' });
    return new Promise((resolve) => {
      const ac = new AbortController();
      const finish = (r: HttpResult | AddonError): void => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(r);
      };
      const onAbort = (): void => { finish({ reason: 'aborted' }); ac.abort(); };
      const timer = setTimeout(() => { finish({ reason: 'timeout' }); ac.abort(); }, timeoutMs);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const http = typeof o.http === 'function' ? o.http(install.id) : o.http;
      http.for(url).get(url, { as: 'json', lane: 'foreground', signal: ac.signal, timeoutMs, maxBytes }).then((r) => {
        const ok = r.status >= 200 && r.status < 300;
        finish(ok ? r : { reason: 'http-status', status: r.status, ...(r.retryAt !== undefined ? { retryAt: r.retryAt } : {}) });
      }, (e: unknown) => {
        if (!isHttpError(e)) finish({ reason: 'network' });
        else finish({ reason: e.kind === 'parse' ? 'invalid-json' : e.kind, ...(e.retryAt !== undefined ? { retryAt: e.retryAt } : {}) });
      });
    });
  }
  const failed = (r: HttpResult | AddonError): r is AddonError => 'reason' in r;

  /** The key is the URL itself (two URLs can share a hash), only ever in memory. */
  function remember(install: AddonInstall, url: string, json: Json, header: string | null, list: StreamList): void {
    cache.delete(url);
    const l = lifetimes(json, header);
    if (!l || !(l.fresh || l.revalidate || l.error)) return;
    const t = now(), keep = t + (list.streams.some(isTemporary) ? KEEP_TEMPORARY_MS : KEEP_MS);
    const until = (ms: number): number => Math.min(keep, t + ms);
    cache.set(url, { install: install.url, list, fresh: until(l.fresh), revalidate: until(l.fresh + l.revalidate), error: until(l.fresh + l.error) });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  }

  return {
    async manifest(install, signal) {
      const r = await get(install, install.url, MAX_MANIFEST_BYTES, signal);
      if (failed(r)) return { ok: false, error: r };
      const m = parseManifest(r.json);
      if (!m.ok) return { ok: false, error: { reason: 'invalid-manifest', field: m.field } };
      if (!m.manifest.behaviorHints.configurationRequired) return m;
      return { ok: false, error: { reason: 'needs-configuration' }, manifest: m.manifest, configureUrl: configureUrl(install) };
    },

    title(request, addons, { signal, onChange }) {
      const targets: { install: AddonInstall; url: string }[] = [];
      for (const { install, manifest } of addons) {
        const id = streamId(manifest, request);
        // No extra value is documented for streams, and stremio-core sends none.
        const url = id && resourceUrl(install, 'stream', request.type, id);
        if (url && !targets.some((t) => t.install.id === install.id)) targets.push({ install, url });
      }
      const state = new Map<string, AddonStreams>();
      /** The newest request per add-on: only its answer counts. */
      const newest = new Map<string, object>();
      let snapshot: readonly AddonStreams[] = [];
      let asked: Promise<void> | undefined;

      function set(entries: readonly AddonStreams[]): void {
        if (signal.aborted || !entries.length) return;
        for (const e of entries) state.set(e.addon, e);
        snapshot = targets.map((t) => state.get(t.install.id)).filter((x): x is AddonStreams => !!x);
        if (onChange) { try { onChange(); } catch (_e) { /* listener */ } }
      }

      /** What to show at once; `done` when nothing needs to be asked. */
      function first(addon: string, url: string, force: boolean): AddonStreams {
        const shown = state.get(addon);
        const hit = cache.get(url);
        if (!force && hit && hit.fresh > now()) return { addon, status: 'done', streams: hit.list.streams, skipped: hit.list.skipped };
        if (!force && hit && hit.revalidate > now()) return { addon, status: 'loading', stale: true, streams: hit.list.streams, skipped: hit.list.skipped };
        return { addon, status: 'loading', streams: shown ? shown.streams : [], skipped: shown ? shown.skipped : {} };
      }

      async function load(install: AddonInstall, url: string): Promise<void> {
        const addon = install.id, me = {}, mine = memory;
        newest.set(addon, me);
        const r = await get(install, url, MAX_ANSWER_BYTES, signal);
        if (signal.aborted || newest.get(addon) !== me) return;
        const list = failed(r) ? undefined : parseStreams(r.json);
        if (!failed(r) && list) {
          if (memory === mine) remember(install, url, r.json as Json, r.headers('cache-control'), list);
          set([{ addon, status: 'done', streams: list.streams, skipped: list.skipped }]);
          return;
        }
        const error: AddonError = failed(r) ? r : { reason: 'invalid-answer' };
        const hit = cache.get(url);
        // Failures are never kept. An older answer is used in its place only when its add-on says so (staleError).
        set([hit && hit.error > now() ? { addon, status: 'error', error, stale: true, streams: hit.list.streams, skipped: hit.list.skipped }
          : { addon, status: 'error', error, streams: [], skipped: {} }]);
      }

      function run(list: typeof targets, force: boolean): Promise<void> {
        if (signal.aborted) return Promise.resolve();
        const start = list.map((t) => first(t.install.id, t.url, force));
        set(start);
        return Promise.all(list.filter((_t, i) => start[i]!.status === 'loading').map((t) => load(t.install, t.url))).then(() => undefined);
      }

      return {
        addons: targets.map((t) => t.install.id),
        // Not one that a refresh has already asked.
        ask: () => asked ?? (asked = run(targets.filter((t) => !state.has(t.install.id)), false)),
        refresh: (addon) => run(addon === undefined ? targets : targets.filter((t) => t.install.id === addon), true),
        results: () => snapshot,
      };
    },

    async catalog({ install, manifest }, c, extra, signal) {
      const url = manifest.behaviorHints.configurationRequired ? undefined : resourceUrl(install, 'catalog', c.type, c.id, extra);
      if (!url) return { ok: false, error: { reason: 'invalid-answer' } };
      const r = await get(install, url, MAX_ANSWER_BYTES, signal);
      if (failed(r)) return { ok: false, error: r };
      const metas = isObject(r.json) ? field(r.json, 'metas') : undefined;
      if (!Array.isArray(metas)) return { ok: false, error: { reason: 'invalid-answer' } };
      const cards: AddonCard[] = [];
      for (const m of metas.slice(0, 500)) {
        const card = cardOf(m);
        if (card) cards.push(card);
      }
      // Fewer than 100 items end a catalogue (docs/api/requests/defineCatalogHandler.md).
      const more = metas.length >= CATALOG_PAGE && c.extra.some((e) => e.name === 'skip');
      const skip = Number((extra.find(([n]) => n === 'skip') ?? [])[1] ?? 0) || 0;
      return { ok: true, cards, ...(more ? { next: skip + CATALOG_PAGE } : {}) };
    },

    forget(install) {
      memory = {};
      if (!install) { cache.clear(); return; }
      cache.forEach((v, k) => { if (v.install === install.url) cache.delete(k); });
    },
  };
}
