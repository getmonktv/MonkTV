// Add-ons that the user installed: saving them, searching one title, and the player source of a chosen stream. Everything
// stays on this thread and in memory, except the URL of each add-on (a secret: the secret store only) and AddonInfo in the
// settings. Requests start only from add() and from a search that was asked.
// The parental rule is checked before each request, after each wait and whenever results are read: public content must be
// open, and an adult add-on also needs the PIN (data/access.ts; also when no PIN is set). A relock ends every search.
import { createHttpRouter, type FetchLike, type HttpRouter } from '@tuo/source-core';
import {
  createAddonClient, installSecrets, parseInstallUrl, streamVerdict, toPlayerSource, type AddonInstall, type AddonManifestResult,
  type InstalledAddon, type StreamTarget,
} from '@tuo/stremio-addon';
import { publicOpen } from '../content/public';
import type { AddonFailure, AddonInfo, AddonRuntime, AddonVersions } from '../contracts';
import { isUnlocked, useAccess } from '../data/access';
import { PREF, rememberSecrets } from '../screens/settings/prefs';
import type { AddonOptions } from './index';
import { savedAddons } from './saved';

/** An open search: what a change of its add-ons does to it. */
interface Open { drop(id: string): void; clear(): void }

export function createAddonRuntime(o: AddonOptions): AddonRuntime {
  const { settings } = o;
  const hydrated = o.hydrated.catch(() => undefined);
  const target: StreamTarget & { corsApplies: boolean } = Object.assign({}, o.services().target, o.pageProtocol ? { pageProtocol: o.pageProtocol } : {});
  const routers = new Map<string, HttpRouter>();
  const manifests = new Map<string, InstalledAddon>();
  const searches = new Set<Open>();
  /** The answers of the title searched last: its page is mounted again after the player. */
  let kept: { title: string; found: Map<string, AddonVersions>; keys: Map<string, string> } | undefined;
  /** Never used again: a row that keeps its key is always the same stream. */
  let lastKey = 0;

  // The browser writes no answer to disk and answers no new request itself; no add-on is told where a request comes from.
  const fetchLike: FetchLike = (url, init) => o.fetch(url, Object.assign({}, init, { cache: 'no-store', referrerPolicy: 'no-referrer' }));
  const client = createAddonClient({
    // One router per add-on: no queue and no cooldown in common.
    http: (id) => {
      let r = routers.get(id);
      if (!r) {
        r = createHttpRouter({ fetch: fetchLike, canSetForbiddenHeaders: target.canSetForbiddenHeaders, corsApplies: target.corsApplies },
          { policy: { minSpacingMs: 40 }, ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}) });
        routers.set(id, r);
      }
      return r;
    },
    ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}),
  });

  const infoOf = (id: string): AddonInfo | undefined => savedAddons(settings).find((a) => a.id === id);
  const save = (list: readonly AddonInfo[]): Promise<void> => settings.set(PREF.addons, list);
  const change = (id: string, patch: Partial<AddonInfo>): Promise<void> =>
    save(savedAddons(settings).map((a) => (a.id === id ? Object.assign({}, a, patch) : a)));
  /** Installed, on, and allowed by the parental rule right now. */
  const usable = (): AddonInfo[] => (settings.get(PREF.addonsAccepted) !== true || !publicOpen(o.services()) ? []
    : savedAddons(settings).filter((a) => a.enabled && (!a.adult || isUnlocked())));

  /** The saved URL, masked in the logs before anything uses it. */
  function installOf(id: string): AddonInstall | undefined {
    const url = settings.secrets.get(PREF.addonUrl(id));
    const r = url ? parseInstallUrl(url) : undefined;
    if (!r || !r.ok || r.install.id !== id) return undefined;
    rememberSecrets(installSecrets(r.install));
    return r.install;
  }
  void hydrated.then(() => { for (const a of savedAddons(settings)) installOf(a.id); });

  const failureOf = (e: Extract<AddonManifestResult, { ok: false }>['error']): AddonFailure => Object.assign(
    { reason: e.reason }, 'status' in e && e.status !== undefined ? { status: e.status } : {}, 'retryAt' in e && e.retryAt !== undefined ? { retryAt: e.retryAt } : {});

  /** Read once per session. */
  async function manifestOf(id: string, signal: AbortSignal): Promise<InstalledAddon | AddonFailure> {
    await hydrated;
    const hit = manifests.get(id);
    if (hit) return hit;
    if (signal.aborted) return { reason: 'aborted' };
    const install = installOf(id);
    if (!install) return { reason: 'missing-url' };
    const r = await client.manifest(install, signal);
    const info = infoOf(id);
    if (signal.aborted || !info) return { reason: 'aborted' };
    if (!r.ok) return failureOf(r.error);
    // It can become adult, but only a new install makes it open again.
    if (r.manifest.behaviorHints.adult && !info.adult) await change(id, { adult: true });
    const a: InstalledAddon = { install, manifest: r.manifest };
    manifests.set(id, a);
    return a;
  }

  /** Ends what one add-on does and forgets what it answered. */
  function drop(id: string): void {
    if (kept) kept.found.delete(id);
    searches.forEach((s) => s.drop(id));
    const a = manifests.get(id);
    if (a) client.forget(a.install);
    manifests.delete(id);
    routers.delete(id);
  }

  // For the whole session: Settings can relock while no search is open.
  useAccess.subscribe((a, prev) => {
    if (a.unlocked || !prev.unlocked) return;
    kept = undefined;
    client.forget();
    searches.forEach((s) => s.clear());
  });

  return {
    async add(url, signal) {
      const fail = (reason: AddonFailure['reason']) => ({ ok: false as const, error: { reason } });
      if (settings.get(PREF.addonsAccepted) !== true) return fail('not-accepted');
      const parsed = parseInstallUrl(url);
      if (!parsed.ok) return fail(parsed.reason);
      const { install } = parsed, { id, host } = install, key = PREF.addonUrl(id);
      rememberSecrets(installSecrets(install));
      await hydrated;
      const taken = (): AddonFailure['reason'] | undefined => {
        const saved = settings.secrets.get(key);
        // Two URLs can share a hash. A saved add-on without its URL gets it back.
        return saved !== undefined && saved !== install.url ? 'conflict' : infoOf(id) && saved !== undefined ? 'already' : undefined;
      };
      const before = taken();
      if (before) return fail(before);
      const r = await client.manifest(install, signal);
      if (signal.aborted) return fail('aborted');
      if (!r.ok) return Object.assign({ ok: false as const, error: failureOf(r.error) }, 'configureUrl' in r ? { configureUrl: r.configureUrl } : {});
      const after = taken();                              // a second press may have been faster
      if (after) return fail(after);
      const addon: AddonInfo = { id, host, name: r.manifest.name, adult: r.manifest.behaviorHints.adult, enabled: true };
      const old = infoOf(id);
      const others = (): AddonInfo[] => savedAddons(settings).filter((a) => a.id !== id);
      // The list first: the store cannot list its keys, so a URL without an entry would stay there for ever.
      const listed = save(others().concat(addon)), stored = settings.secrets.set(key, install.url);
      try {
        await Promise.all([listed, stored]);
      } catch (_e) {
        void settings.secrets.del(key).catch(() => undefined);
        void save(old ? others().concat(old) : others());
        return fail('storage');
      }
      manifests.set(id, { install, manifest: r.manifest });
      return { ok: true, addon };
    },
    async setEnabled(id, on) {
      if (!infoOf(id)) return;
      if (!on) drop(id);
      await change(id, { enabled: on });
    },
    async remove(id) {
      await change(id, { enabled: false });               // from now on nothing starts
      drop(id);
      await settings.secrets.del(PREF.addonUrl(id));
      drop(id);                                           // what was on its way meanwhile
      await save(savedAddons(settings).filter((a) => a.id !== id));
    },

    search(request, { signal, onChange }) {
      const title = JSON.stringify(request);
      const state = new Map<string, AddonVersions>(kept && kept.title === title ? Array.from(kept.found) : []);
      const runs = new Map<string, AbortController>();
      const keys = kept && kept.title === title ? kept.keys : new Map<string, string>();
      const changed = (): void => { if (!signal.aborted) onChange(); };

      /** The same stream keeps its key (and the remote's focus) when its add-on is asked again. */
      function keyOf(id: string, url: string, seen: Map<string, number>): string {
        const n = (seen.get(url) ?? 0) + 1;
        seen.set(url, n);
        const of = `${id} ${n} ${url}`;
        const key = keys.get(of) ?? `${id}-${++lastKey}`;
        keys.set(of, key);
        return key;
      }

      async function run(id: string, again: boolean): Promise<void> {
        const addon = usable().find((a) => a.id === id);
        if (!addon || signal.aborted) return;
        runs.get(id)?.abort();
        const me = new AbortController();
        runs.set(id, me);
        const put = (v: Omit<AddonVersions, 'addon'>): void => {
          if (me.signal.aborted || !usable().some((a) => a.id === id)) return;
          const entry: AddonVersions = Object.assign({ addon }, v);
          state.set(id, entry);
          if (v.status !== 'loading') {
            if (!kept || kept.title !== title) kept = { title, found: new Map(), keys };
            kept.found.set(id, entry);
          }
          changed();
        };
        const shown = state.get(id);
        put({ status: 'loading', versions: shown ? shown.versions : [], skipped: shown ? shown.skipped : {} });
        const m = await manifestOf(id, me.signal);
        if (me.signal.aborted || !usable().some((a) => a.id === id)) { if (runs.get(id) === me) { state.delete(id); changed(); } return; }
        if ('reason' in m) { put({ status: 'error', versions: [], skipped: {}, error: m }); return; }
        const t = client.title(request, [m], {
          signal: me.signal,
          onChange: () => {
            const r = t.results()[0];
            if (!r) return;
            const seen = new Map<string, number>();
            put({
              status: r.status, skipped: r.skipped, ...(r.stale ? { stale: true } : {}), ...(r.error ? { error: r.error } : {}),
              versions: r.status === 'loading' && !r.streams.length && shown ? shown.versions
                : r.streams.map((stream) => ({ key: keyOf(id, stream.url, seen), stream, verdict: streamVerdict(stream, target) })),
            });
          },
        });
        if (!t.addons.length) put({ status: 'done', versions: [], skipped: {}, other: true });
        else await (again ? t.refresh() : t.ask());
      }

      const open: Open = {
        drop(id) { runs.get(id)?.abort(); runs.delete(id); if (state.delete(id)) changed(); },
        clear() { runs.forEach((r) => r.abort()); runs.clear(); state.clear(); changed(); },
      };
      if (!signal.aborted) {
        searches.add(open);
        signal.addEventListener('abort', () => { searches.delete(open); open.clear(); }, { once: true });
      }
      return {
        ask: () => Promise.all(usable().filter((a) => !state.has(a.id)).map((a) => run(a.id, false))).then(() => undefined),
        refresh: (id) => run(id, true),
        results: () => usable().map((a) => state.get(a.id)).filter((r): r is AddonVersions => !!r),
      };
    },

    allowed: (id) => usable().some((a) => a.id === id),
    source(stream, name) {
      rememberSecrets([stream.url, ...Object.keys(stream.headers ?? {}).map((k) => stream.headers![k]!), ...stream.subtitles.map((x) => x.url)]);
      return toPlayerSource(stream, target, { metadata: { title: name } });
    },
  };
}
