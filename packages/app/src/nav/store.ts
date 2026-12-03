// The app's own navigation (zustand): one stack per section, as a system tab bar keeps them, and the Back ladder.
// Choosing a section shows its stack as it was left; Back walks the shown stack only. Screens handle their overlay and
// pane on Back first (useBack); what they leave reaches back(): pop the screen, then at the root focus the section
// menu, then the exit prompt, then the platform leaves (where an app can).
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
  /** The section shown: the key of the stack it started from (`stackKey`). */
  section: string;
  /** Every section visited since the app started, bottom of each stack first. */
  stacks: Readonly<Record<string, readonly NavEntry[]>>;
  /** The sections visited, the one shown first. */
  recent: readonly string[];
  /** The shown section's stack (`stacks[section]`). */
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
  /** The section this screen starts shows, as it was left (a first visit starts from this screen). Choosing the section
   *  already shown goes back to its root. */
  select(screen: ScreenId, params?: Params): void;
  /** The section this screen starts shows, starting again from this screen (a search with its text, Live in a
   *  category): what it had is dropped. */
  reset(screen: ScreenId, params?: Params): void;
  /** One step of the Back ladder in the shown section. 'leave': Back on the exit prompt, the platform may leave. */
  back(): BackResult;
  /** Saves the restore state of the entry `key` (call before pushing from it). */
  save(key: number, state: unknown): void;
  dismissExit(): void;
  /** The shell's step between pop and the exit prompt: true when it moved the focus to the section menu. */
  setRootBack(handler: (() => boolean) | undefined): void;
  top(): NavEntry;
}

/** The section a stack root starts: its screen, and its `type` where one screen serves two (Movies, Series). */
export const stackKey = (screen: ScreenId, params?: Params): string =>
  params?.type !== undefined ? `${screen}:${String(params.type)}` : screen;

const NONE: Params = Object.freeze({});

export function createNav(screen: ScreenId = 'home', params: Params = NONE): Nav {
  let seq = 0;
  const entry = (s: ScreenId, p?: Params): NavEntry => ({ screen: s, params: p ?? NONE, key: ++seq });
  const first = stackKey(screen, params);
  const store = createStore<NavState>(() => {
    const stack = [entry(screen, params)];
    return { section: first, stacks: { [first]: stack }, recent: [first], stack, exitPrompt: false, last: 'reset' };
  });
  /** The shown section's stack becomes `stack`. */
  const setStack = (stack: readonly NavEntry[], last: NavState['last']): void =>
    store.setState((st) => ({ stack, stacks: { ...st.stacks, [st.section]: stack }, exitPrompt: false, last }));
  /** `section` shows with `stack`. The section left keeps its pages but not the player on top: nothing plays there any
   *  more (a player error's "Open settings"), and going back to it shows the page the player was opened from. */
  const show = (section: string, stack: readonly NavEntry[]): void =>
    store.setState((st) => {
      const left = st.stacks[st.section]!;
      const kept = left.length > 1 && left[left.length - 1]!.screen === 'player' ? left.slice(0, -1) : left;
      return {
        section,
        stack,
        stacks: { ...st.stacks, [st.section]: kept, [section]: stack },
        recent: [section].concat(st.recent.filter((x) => x !== section)),
        exitPrompt: false,
        last: 'reset',
      };
    });
  let rootBack: (() => boolean) | undefined;
  return Object.assign(store, {
    push(s: ScreenId, p?: Params) {
      setStack(store.getState().stack.concat([entry(s, p)]), 'push');
    },
    replace(s: ScreenId, p?: Params) {
      setStack(
        store
          .getState()
          .stack.slice(0, -1)
          .concat([entry(s, p)]),
        'replace',
      );
    },
    select(s: ScreenId, p?: Params) {
      const st = store.getState();
      const k = stackKey(s, p);
      const had = st.stacks[k];
      if (k !== st.section) show(k, had ?? [entry(s, p)]);
      else if (st.stack.length > 1) setStack(st.stack.slice(0, 1), 'pop');
    },
    reset(s: ScreenId, p?: Params) {
      show(stackKey(s, p), [entry(s, p)]);
    },
    back(): BackResult {
      const st = store.getState();
      if (st.exitPrompt) {
        store.setState({ exitPrompt: false });
        return 'leave';
      }
      if (st.stack.length > 1) {
        setStack(st.stack.slice(0, -1), 'pop');
        return 'popped';
      }
      if (rootBack && rootBack()) return 'menu';
      store.setState({ exitPrompt: true });
      return 'prompt';
    },
    save(key: number, state: unknown) {
      const st = store.getState();
      for (const [k, stack] of Object.entries(st.stacks)) {
        if (!stack.some((e) => e.key === key)) continue;
        const next = stack.map((e) => (e.key === key ? { ...e, state } : e));
        store.setState({ stacks: { ...st.stacks, [k]: next }, ...(k === st.section ? { stack: next } : {}) });
        return;
      }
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
