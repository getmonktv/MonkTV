// App-owned navigation stack for web/TV (DESIGN §5.3): a zustand store plus the Back ladder. Back closes the IME first,
// then an overlay, then leaves a pane, then pops the screen, and at the root asks to exit. Screens register their
// IME/overlay/pane handlers with `registerBack`; the most recent registration of a level runs first.
import { createStore } from 'zustand/vanilla';
import type { Nav, ScreenId, ScreenProps } from '../contracts';

export interface NavEntry { screen: ScreenId; params?: ScreenProps['params']; key: number }
export interface NavState {
  stack: readonly NavEntry[];
  /** True after Back at the root: the shell shows the exit prompt. */
  exitPrompt: boolean;
  /** Increments on every Back that popped a screen (the shell marks nav:back-focused after it paints). */
  backs: number;
}
export type BackLevel = 'ime' | 'overlay' | 'pane';
const LEVELS: readonly BackLevel[] = ['ime', 'overlay', 'pane'];

export interface NavStore extends Nav {
  getState(): NavState;
  subscribe(cb: (s: NavState) => void): () => void;
  /** Registers a Back handler; it returns true when it consumed the press. Returns the unregister function. */
  registerBack(level: BackLevel, handler: () => boolean): () => void;
  dismissExit(): void;
  reset(screen: ScreenId, params?: ScreenProps['params']): void;
  /** At a section root, before the exit prompt: the shell moves focus to the section menu (returns true when it did). */
  setRootBack(handler: (() => boolean) | undefined): void;
  /** Called on Back while the exit prompt is shown: the platform leaves the app (Tizen/webOS). */
  setExit(handler: (() => void) | undefined): void;
}

export function createNavStore(initial: ScreenId): NavStore {
  let seq = 0;
  const store = createStore<NavState>(() => ({ stack: [{ screen: initial, key: ++seq }], exitPrompt: false, backs: 0 }));
  const handlers: Record<BackLevel, (() => boolean)[]> = { ime: [], overlay: [], pane: [] };
  let rootBack: (() => boolean) | undefined;
  let exit: (() => void) | undefined;
  const entry = (screen: ScreenId, params?: ScreenProps['params']): NavEntry => (params ? { screen, params, key: ++seq } : { screen, key: ++seq });
  return {
    getState: () => store.getState(),
    subscribe: (cb) => store.subscribe(cb),
    push(screen, params) {
      store.setState((s) => ({ stack: s.stack.concat([entry(screen, params)]), exitPrompt: false }));
    },
    replace(screen, params) {
      store.setState((s) => ({ stack: s.stack.slice(0, -1).concat([entry(screen, params)]), exitPrompt: false }));
    },
    reset(screen, params) { store.setState({ stack: [entry(screen, params)], exitPrompt: false }); },
    back() {
      for (const level of LEVELS) {
        const list = handlers[level];
        for (let i = list.length - 1; i >= 0; i--) if (list[i]!()) return true;
      }
      const s = store.getState();
      if (s.stack.length > 1) { store.setState({ stack: s.stack.slice(0, -1), backs: s.backs + 1, exitPrompt: false }); return true; }
      if (!s.exitPrompt) {
        if (rootBack && rootBack()) return true;
        store.setState({ exitPrompt: true });
        return true;
      }
      // Second Back on the exit prompt: the platform exits; where it cannot (web), the prompt goes away.
      store.setState({ exitPrompt: false });
      if (exit) exit();
      return false;
    },
    registerBack(level, handler) {
      handlers[level].push(handler);
      return () => { const i = handlers[level].indexOf(handler); if (i >= 0) handlers[level].splice(i, 1); };
    },
    dismissExit() { if (store.getState().exitPrompt) store.setState({ exitPrompt: false }); },
    setRootBack(h) { rootBack = h; },
    setExit(h) { exit = h; },
  };
}
