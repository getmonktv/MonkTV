// The app's own navigation (zustand): one stack per section, as a system tab bar keeps them, and the Back ladder.
// Choosing a section shows its stack as it was left; Back walks the shown stack only. Screens handle their overlay and
// pane on Back first (useBack); what they leave reaches back(): pop the screen, then at the root focus the section
// menu, then the exit prompt, then the platform leaves (where an app can).
import { createStore, type StoreApi } from 'zustand/vanilla';

export type ScreenId =
  | 'home'
  | 'browse'
  | 'library'
  | 'title'
  | 'person'
  | 'service'
  | 'tv'
  | 'search'
  | 'player'
  | 'settings';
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
  /** After Back at the root: the shell shows "Press Back again to leave". */
  exitPrompt: boolean;
  /** How the top entry came to be on top: the way it enters. */
  last: 'push' | 'pop' | 'replace' | 'reset';
}

/** 'stay': at the root of a page or window that never leaves (Back does nothing more). */
export type BackResult = 'popped' | 'menu' | 'prompt' | 'leave' | 'stay';
/** What Back at the root does on this device (platform.rootBack): ask first, leave at once, or nothing. */
export type ExitMode = 'ask' | 'leave' | 'stay';

export interface Nav extends StoreApi<NavState> {
  push(screen: ScreenId, params?: Params): void;
  replace(screen: ScreenId, params?: Params): void;
  /** The section this screen starts shows, as it was left (a first visit starts from this screen). Choosing the section
   *  already shown goes back to its root. */
  select(screen: ScreenId, params?: Params): void;
  /** The section this screen starts shows, starting again from this screen (a search with its text, Live in a
   *  category): what it had is dropped. */
  reset(screen: ScreenId, params?: Params): void;
  /** Every stack loses this screen's pushed entries and what was pushed above them (a section's root stays). */
  drop(screen: ScreenId): void;
  /** Every section starts again from its root and Home shows (another profile): what they had is dropped. */
  restart(): void;
  /** One step of the Back ladder in the shown section. 'leave': Back on the exit prompt, the platform may leave. */
  back(): BackResult;
  /** Saves the restore state of the entry `key` (call before pushing from it). */
  save(key: number, state: unknown): void;
  dismissExit(): void;
  /** The shell's step between pop and the exit prompt: true when it moved the focus to the section menu. */
  setRootBack(handler: (() => boolean) | undefined): void;
  /** The device's root Back (once, at start): 'ask' shows the exit dialog, 'leave' arms leaving once the focus reached
   *  the menu (exitPrompt then shows nothing), 'stay' does nothing. */
  setExitMode(mode: ExitMode): void;
  top(): NavEntry;
}

/** The section a stack root starts: its screen, and its `type` where one screen serves two (Movies, Series). */
export const stackKey = (screen: ScreenId, params?: Params): string =>
  params?.type !== undefined ? `${screen}:${String(params.type)}` : screen;

/** The shown section's stack. */
export const shownStack = (s: NavState): readonly NavEntry[] => s.stacks[s.section]!;

const NONE: Params = Object.freeze({});

export function createNav(screen: ScreenId = 'home', params: Params = NONE): Nav {
  let seq = 0;
  const entry = (s: ScreenId, p?: Params): NavEntry => ({ screen: s, params: p ?? NONE, key: ++seq });
  const first = stackKey(screen, params);
  const store = createStore<NavState>(() => ({
    section: first,
    stacks: { [first]: [entry(screen, params)] },
    recent: [first],
    exitPrompt: false,
    last: 'reset',
  }));
  const shown = (): readonly NavEntry[] => shownStack(store.getState());
  /** The shown section's stack becomes `stack`. */
  const setStack = (stack: readonly NavEntry[], last: NavState['last']): void =>
    store.setState((st) => ({ stacks: { ...st.stacks, [st.section]: stack }, exitPrompt: false, last }));
  /** `section` shows with `stack`. */
  const show = (section: string, stack: readonly NavEntry[]): void =>
    store.setState((st) => ({
      section,
      stacks: { ...st.stacks, [section]: stack },
      recent: [section].concat(st.recent.filter((x) => x !== section)),
      exitPrompt: false,
      last: 'reset',
    }));
  let rootBack: (() => boolean) | undefined;
  let exitMode: ExitMode = 'ask';
  return Object.assign(store, {
    push(s: ScreenId, p?: Params) {
      setStack(shown().concat([entry(s, p)]), 'push');
    },
    replace(s: ScreenId, p?: Params) {
      setStack(
        shown()
          .slice(0, -1)
          .concat([entry(s, p)]),
        'replace',
      );
    },
    select(s: ScreenId, p?: Params) {
      const st = store.getState();
      const k = stackKey(s, p);
      const had = st.stacks[k];
      if (k !== st.section) show(k, had ?? [entry(s, p)]);
      else if (had!.length > 1) setStack(had!.slice(0, 1), 'pop');
    },
    reset(s: ScreenId, p?: Params) {
      show(stackKey(s, p), [entry(s, p)]);
    },
    drop(s: ScreenId) {
      const st = store.getState();
      const stacks: Record<string, readonly NavEntry[]> = {};
      let changed = false;
      for (const [k, stack] of Object.entries(st.stacks)) {
        const at = stack.findIndex((e, i) => i > 0 && e.screen === s);
        changed ||= at > 0;
        stacks[k] = at > 0 ? stack.slice(0, at) : stack;
      }
      if (changed) store.setState({ stacks });
    },
    restart() {
      const st = store.getState();
      const stacks: Record<string, readonly NavEntry[]> = {};
      // Roots keep only what names their section (`type`): a search's text or Live's category was the other profile's.
      for (const k of Object.keys(st.stacks)) {
        const root = st.stacks[k]![0]!;
        const type = root.params.type;
        stacks[k] = [entry(root.screen, type !== undefined ? { type } : NONE)];
      }
      const home = stackKey(screen, params);
      stacks[home] = stacks[home] ?? [entry(screen, params)];
      // The sections keep their order (a tab shows the section of it seen last, whose stack exists).
      const recent = [home].concat(st.recent.filter((x) => x !== home));
      store.setState({ section: home, stacks, recent, exitPrompt: false, last: 'reset' });
    },
    back(): BackResult {
      const st = store.getState();
      if (st.exitPrompt) {
        store.setState({ exitPrompt: false });
        return 'leave';
      }
      const stack = shownStack(st);
      if (stack.length > 1) {
        setStack(stack.slice(0, -1), 'pop');
        return 'popped';
      }
      if (rootBack && rootBack()) {
        // Leaving at once: armed now, so the next Back leaves (tvOS hands Menu to the system only while armed).
        if (exitMode === 'leave') store.setState({ exitPrompt: true });
        return 'menu';
      }
      if (exitMode === 'stay') return 'stay';
      if (exitMode === 'leave') return 'leave';
      store.setState({ exitPrompt: true });
      return 'prompt';
    },
    save(key: number, state: unknown) {
      const st = store.getState();
      for (const [k, stack] of Object.entries(st.stacks)) {
        if (!stack.some((e) => e.key === key)) continue;
        const next = stack.map((e) => (e.key === key ? { ...e, state } : e));
        store.setState({ stacks: { ...st.stacks, [k]: next } });
        return;
      }
    },
    dismissExit() {
      if (store.getState().exitPrompt) store.setState({ exitPrompt: false });
    },
    setExitMode(mode: ExitMode) {
      exitMode = mode;
    },
    setRootBack(h: (() => boolean) | undefined) {
      rootBack = h;
    },
    top(): NavEntry {
      const s = shown();
      return s[s.length - 1]!;
    },
  });
}

/** The app's navigation. */
export const nav = createNav();
