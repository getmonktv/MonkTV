// The app's own navigation stack (zustand) and the Back ladder. Screens handle their overlay and pane on Back first
// (useBack); what they leave reaches back(): pop the screen, then at the root focus the section menu, then the exit prompt,
// then the platform leaves (where an app can).
import { createStore, type StoreApi } from 'zustand/vanilla';

export type ScreenId = 'home' | 'browse' | 'title' | 'live' | 'guide' | 'search' | 'player' | 'settings';
export type Params = Readonly<Record<string, string | number | boolean | undefined>>;

export interface NavEntry {
  screen: ScreenId;
  params: Params;
  /** Unique per push: React key of the screen. */
  key: number;
  /** What the screen saved to come back to (focus, scroll, selection). Lives in the entry, not in module globals. */
  state?: unknown;
}

export interface NavState {
  stack: readonly NavEntry[];
  /** After Back at the root: the shell shows "Press Back again to leave". */
  exitPrompt: boolean;
  /** How the top entry came to be on top: the way it enters. */
  last: 'push' | 'pop' | 'replace' | 'reset';
}

export type BackResult = 'popped' | 'menu' | 'prompt' | 'leave';

export interface Nav extends StoreApi<NavState> {
  push(screen: ScreenId, params?: Params): void;
  replace(screen: ScreenId, params?: Params): void;
  /** A section: a new stack with this screen at its root. */
  reset(screen: ScreenId, params?: Params): void;
  /** One step of the Back ladder. 'leave': Back on the exit prompt, the platform may leave. */
  back(): BackResult;
  /** Saves the restore state of the entry `key` (call before pushing from it). */
  save(key: number, state: unknown): void;
  dismissExit(): void;
  /** The shell's step between pop and the exit prompt: true when it moved the focus to the section menu. */
  setRootBack(handler: (() => boolean) | undefined): void;
  top(): NavEntry;
}

const NONE: Params = Object.freeze({});

export function createNav(screen: ScreenId = 'home', params: Params = NONE): Nav {
  let seq = 0;
  const entry = (s: ScreenId, p?: Params): NavEntry => ({ screen: s, params: p ?? NONE, key: ++seq });
  const store = createStore<NavState>(() => ({ stack: [entry(screen, params)], exitPrompt: false, last: 'reset' }));
  let rootBack: (() => boolean) | undefined;
  return Object.assign(store, {
    push(s: ScreenId, p?: Params) {
      store.setState((st) => ({ stack: st.stack.concat([entry(s, p)]), exitPrompt: false, last: 'push' }));
    },
    replace(s: ScreenId, p?: Params) {
      store.setState((st) => ({
        stack: st.stack.slice(0, -1).concat([entry(s, p)]),
        exitPrompt: false,
        last: 'replace',
      }));
    },
    reset(s: ScreenId, p?: Params) {
      store.setState({ stack: [entry(s, p)], exitPrompt: false, last: 'reset' });
    },
    back(): BackResult {
      const st = store.getState();
      if (st.exitPrompt) {
        store.setState({ exitPrompt: false });
        return 'leave';
      }
      if (st.stack.length > 1) {
        store.setState({ stack: st.stack.slice(0, -1), last: 'pop' });
        return 'popped';
      }
      if (rootBack && rootBack()) return 'menu';
      store.setState({ exitPrompt: true });
      return 'prompt';
    },
    save(key: number, state: unknown) {
      store.setState((st) => ({ stack: st.stack.map((e) => (e.key === key ? { ...e, state } : e)) }));
    },
    dismissExit() {
      if (store.getState().exitPrompt) store.setState({ exitPrompt: false });
    },
    setRootBack(h: (() => boolean) | undefined) {
      rootBack = h;
    },
    top(): NavEntry {
      const s = store.getState().stack;
      return s[s.length - 1]!;
    },
  });
}

/** The app's navigation. */
export const nav = createNav();
