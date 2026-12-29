// A new version of MonkTV, on the builds the user updates by hand (`config.updates`): once a day the app asks GitHub which
// release is the latest. Settings › About then has it, and Home says it once per version (shell/hints.ts). Nothing is
// downloaded: the user gets it from its page.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';

const LATEST = 'https://api.github.com/repos/getmonktv/MonkTV/releases/latest';
/** The latest release: what is new, and a file for each device. */
export const RELEASE_PAGE = 'https://github.com/getmonktv/MonkTV/releases/latest';
const KEY = 'app:update';
const EVERY_MS = 24 * 3600_000;

interface Saved {
  /** When GitHub last answered. */
  at: number;
  /** The latest release then ("0.8.0"). */
  latest: string;
  /** The version Home has already told. */
  told?: string;
}

export interface UpdateState {
  /** A release newer than this build. */
  version?: string;
  /** Home has told it. */
  told?: boolean;
}
export interface Update extends StoreApi<UpdateState> {
  /** Asks GitHub, if it has not answered in the last day. Never rejects. */
  check(): Promise<void>;
  told(): void;
}

/** "0.7.0" of "v0.7.0-alpha"; undefined when it is not a version. */
const numbers = (v: string): string | undefined => /^v?(\d+\.\d+\.\d+)\b/.exec(v)?.[1];

export function isNewer(a: string, b: string): boolean {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i]! > y[i]!;
}

/** `current`: this build's version. */
export function createUpdate(kv: Kv, fetch: typeof globalThis.fetch, current: () => string, now = Date.now): Update {
  const store = createStore<UpdateState>(() => ({}));
  let saved: Saved | undefined;
  let asking: Promise<void> | undefined;
  const show = (): void => {
    if (saved && isNewer(saved.latest, current()))
      store.setState({ version: saved.latest, told: saved.told === saved.latest });
  };
  const save = (s: Saved): void => {
    saved = s;
    show();
    void kv.set(KEY, s).catch(() => undefined);
  };
  const ask = async (): Promise<void> => {
    if (!saved) {
      saved = await kv.get<Saved>(KEY).catch(() => undefined);
      show();
    }
    // A clock set back counts as a day gone by.
    if (saved && Math.abs(now() - saved.at) < EVERY_MS) return;
    try {
      const res = await fetch(LATEST);
      const { tag_name: tag } = (await res.json()) as { tag_name?: unknown };
      const latest = res.ok && typeof tag === 'string' ? numbers(tag) : undefined;
      if (latest) save({ ...saved, at: now(), latest });
    } catch {
      // No network: asked again the next time the app opens or comes back.
    }
  };
  return {
    ...store,
    check: () => (asking ??= ask().finally(() => (asking = undefined))),
    told() {
      if (saved) save({ ...saved, told: saved.latest });
    },
  };
}
