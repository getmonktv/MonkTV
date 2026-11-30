// Content runtime (the public movie and series catalogue, separate from the sources that play it): ContentService, and
// AppServices.meta.view for library items. UI thread, small JSON answers only. This file only decides which provider is
// active, so startup stays light: the requests, the caches and the provider's code load with the first call (./session).
//
// Active provider: TMDB when it is enabled in Settings and its key is stored, else Cinemeta when it was accepted and is
// enabled, else none. Without one nothing is loaded and no request is made. When the provider, its key or the language
// changes, everything known is dropped, the requests still running are ended, and a late answer is ignored (it comes
// back as a failed result, which callers must not keep).
import { failedResult, type ContentLists, type ListSourceEntry, type MetaProviderEntry } from '@tuo/meta-core';
import type { FetchLike } from '@tuo/source-core';
import type { AppServices, BuildTarget, ContentCard, ContentListId, ContentService, MetaId } from '../contracts';
import { PREF } from '../screens/settings/prefs';
import type { ShellSettings } from '../shell/settings';
import type { Session } from './session';

type ProviderId = 'tmdb' | 'cinemeta';
/** Preferred order. */
const PROVIDERS: readonly ProviderId[] = ['tmdb', 'cinemeta'];
/** Lists of each provider (its `content.lists`), so `lists()` can answer before the provider is loaded. */
export const PROVIDER_LISTS: Readonly<Record<ProviderId, ContentLists>> = {
  tmdb: { movie: ['trending', 'today', 'now', 'popular', 'top', 'digital', 'upcoming'], series: ['trending', 'today', 'now', 'popular', 'top', 'anime', 'kdrama'] },
  cinemeta: { movie: ['popular', 'featured'], series: ['popular', 'featured'] },
};
/** Cards kept for `card()`. */
const CARDS_MAX = 1000;

export interface ContentOptions {
  entries: readonly MetaProviderEntry[];
  /** List services of this build. Used with TMDB, which supplies the cards, unless they are turned off in Settings. */
  lists?: readonly ListSourceEntry[];
  settings: Pick<ShellSettings, 'get' | 'on'> & { secrets: Pick<ShellSettings['secrets'], 'get'> };
  /** Settles when the saved secrets were read: until then an enabled provider that needs a key is waited for. */
  hydrated: Promise<unknown>;
  /** The language when Settings has none. */
  deviceLocale: 'it' | 'en';
  target: BuildTarget;
  fetch: FetchLike;
  pageProtocol?: string;
  /** Test only (see metaBaseParam): the origin or prefix that serves /tmdb/3, /cinemeta and the list services. */
  testBase?: string;
}

/** `close` ends the requests that run or wait; their answers are not used. The next call starts again. */
export type ClosableContent = ContentService & { close(): void };
export interface ContentRuntime { content: ClosableContent; meta: NonNullable<AppServices['meta']> }

/**
 * `?metaBase=<url>` (tests): metadata requests go to `<url>/tmdb/3` and `<url>/cinemeta` (the local mock). Only a plain
 * http URL of this machine is accepted: a link with another host would receive the user's TMDB key.
 */
export function metaBaseParam(search: string): string | undefined {
  const m = /[?&]metaBase=([^&]*)/.exec(search);
  if (!m) return undefined;
  let url: string;
  try { url = decodeURIComponent(m[1]!); } catch (_e) { return undefined; }
  return /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[\w./;=-]*)?$/.test(url) ? url.replace(/\/+$/, '') : undefined;
}

export function createContent(o: ContentOptions): ContentRuntime {
  const { settings } = o;
  let hydrated = false;
  /** The active provider and what its answers depend on; a new object whenever one of them changes. */
  let current: Active | undefined;
  const cards = new Map<MetaId, ContentCard>();
  const subs = new Set<() => void>();

  interface Active { id: ProviderId; entry: MetaProviderEntry; lists: readonly ListSourceEntry[]; secrets: Record<string, string>; lang: string; key: string; session?: Promise<Session> }

  function active(): Active | undefined {
    const chosen = settings.get<string>(PREF.locale);
    const lang = chosen === 'it' || chosen === 'en' ? chosen : o.deviceLocale;
    for (const id of PROVIDERS) {
      const entry = o.entries.find((e) => e.id === id);
      if (!entry || settings.get(PREF.metaEnabled(id)) !== true) continue;
      const d = entry.descriptor;
      if (d.optIn && settings.get(PREF.metaAccepted(id)) !== true) continue;
      const secrets: Record<string, string> = {};
      for (const k of d.secrets) { const v = settings.secrets.get(PREF.metaSecret(id, k)); if (v) secrets[k] = v; }
      if (d.needsKey && d.secrets.some((k) => !secrets[k])) {
        // Its key may still be loading: asking the next provider meanwhile would send it requests for nothing.
        if (!hydrated) return undefined;
        continue;
      }
      const lists = id === 'tmdb' ? (o.lists ?? []).filter((l) => settings.get(PREF.metaEnabled(l.id)) !== false) : [];
      return { id, entry, lists, secrets, lang, key: JSON.stringify([id, secrets, lang, lists.map((l) => l.id)]) };
    }
    return undefined;
  }

  function refresh(): void {
    const next = active();
    if (next?.key === current?.key) return;
    const old = current;
    current = next;
    cards.clear();
    if (old?.session) old.session.then((s) => s.close(), () => undefined);
    subs.forEach((cb) => { try { cb(); } catch (_e) { /* listener */ } });
  }

  function close(): void {
    const old = current;
    if (!old?.session) return;
    const { session, ...rest } = old;
    current = rest;                                       // late answers are of `old`
    session.then((s) => s.close(), () => undefined);
  }

  function sessionOf(a: Active): Promise<Session> {
    if (!a.session) {
      const p = import('./session').then((m) => m.createSession({
        entry: a.entry, lists: a.lists, secrets: a.secrets, lang: a.lang, target: o.target, fetch: o.fetch,
        ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}),
        ...(o.testBase ? { baseUrl: o.testBase + (a.id === 'tmdb' ? '/tmdb/3' : '/cinemeta'), listsBase: o.testBase } : {}),
      }));
      a.session = p;
      p.catch(() => { if (a.session === p) delete a.session; }); // a chunk that did not load is asked again
    }
    return a.session;
  }

  /** `ask` on the active provider; `none` without one, when it fails, or when it stopped being the active one meanwhile. */
  async function call<T>(ask: (s: Session) => Promise<T>, none: () => T): Promise<T> {
    const a = current;
    if (!a) return none();
    try {
      const s = await sessionOf(a);
      if (a !== current) return none();
      const r = await ask(s);
      return a === current ? r : none();
    } catch (_e) { return none(); }
  }

  async function cardsOf(ask: (s: Session) => Promise<ContentCard[]>): Promise<ContentCard[]> {
    if (!current) return [];
    const list = await call(ask, () => failedResult<ContentCard[]>([]));
    for (const c of list) {
      cards.delete(c.id);
      cards.set(c.id, c);
      if (cards.size > CARDS_MAX) cards.delete(cards.keys().next().value as MetaId);
    }
    return list;
  }

  current = active();
  settings.on((k) => { if (k === PREF.locale || k.indexOf('meta:') === 0) refresh(); });
  const done = (): void => { hydrated = true; refresh(); };
  o.hydrated.then(done, done);

  return {
    content: {
      provider: () => current?.id,
      lists(kind = 'movie') {
        if (!current) return [];
        const out = PROVIDER_LISTS[current.id][kind].slice();
        for (const l of current.lists) for (const id of l.lists[kind]) if (out.indexOf(id) < 0) out.push(id);
        return out;
      },
      list: (id, kind = 'movie') => cardsOf((s) => s.list(id, kind)),
      search: (q, kind = 'movie') => (q.trim() ? cardsOf((s) => s.search(q.trim(), kind)) : Promise.resolve([])),
      card: (id) => cards.get(id),
      title: (id) => call((s) => s.title(id), () => undefined),
      attribution: () => current?.entry.descriptor.attribution,
      on(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
      close,
    },
    meta: { view: (ref, row, detail) => call((s) => s.view(ref, row, detail), () => undefined) },
  };
}
