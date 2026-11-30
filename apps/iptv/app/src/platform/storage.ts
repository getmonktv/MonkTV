// Storage helpers (DESIGN §5.7): tiny synchronous prefs in localStorage (try/catch: blocked or missing on some TV
// origins → in-memory), also used as the lesson-store kv. Credentials never go here.
import type { KvSyncLike } from '@tuo/source-core';
import type { PrefStore } from '../data/client';

export function createPrefs(prefix = 'tuo:'): PrefStore & KvSyncLike {
  const mem = new Map<string, string>();
  let ls: Storage | undefined;
  try {
    ls = typeof localStorage !== 'undefined' ? localStorage : undefined;
    if (ls) { ls.setItem(`${prefix}probe`, '1'); ls.removeItem(`${prefix}probe`); }
  } catch (_e) { ls = undefined; }
  return {
    get(k) {
      if (ls) { try { const v = ls.getItem(prefix + k); return v === null ? undefined : v; } catch (_e) { /* fall through */ } }
      return mem.get(k);
    },
    set(k, v) {
      mem.set(k, v);
      if (ls) { try { ls.setItem(prefix + k, v); } catch (_e) { /* quota: the memory copy is kept */ } }
    },
    del(k) {
      mem.delete(k);
      if (ls) { try { ls.removeItem(prefix + k); } catch (_e) { /* ignore */ } }
    },
  };
}

/** The record of the last stream (player/controller.ts): localStorage is shared by the tabs of this origin. */
export function streamLog(prefs: KvSyncLike): { get(): string | undefined; set(v: string): void; shared: boolean } {
  return { get: () => prefs.get('stream') ?? undefined, set: (v) => prefs.set('stream', v), shared: true };
}

/** `?muted=1` (tests): the player starts muted. */
export function wantsMuted(): boolean {
  try { return typeof location !== 'undefined' && /[?&]muted=1(&|$)/.test(location.search); } catch (_e) { return false; }
}

/** `?listprobe=<spec>` (perf harness only, DESIGN §5.5): the list-probe variant to run, see listProbe.ts. */
export function listProbeParam(): string | undefined {
  try {
    const m = typeof location !== 'undefined' ? /[?&]listprobe=([^&]*)/.exec(location.search) : null;
    return m ? decodeURIComponent(m[1]!) : undefined;
  } catch (_e) { return undefined; }
}

export function pageProtocol(): string | undefined {
  try { return typeof location !== 'undefined' ? location.protocol : undefined; } catch (_e) { return undefined; }
}

/** The page's query string: `?metaBase=` sends metadata requests to a local test server. */
export function metaBase(): string {
  try { return typeof location !== 'undefined' ? location.search : ''; } catch (_e) { return ''; }
}
