// Screen ids → lazy screen modules (screens/<id>/index.tsx, default export) and how the shell frames them.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { NavEntry, Params, ScreenId } from '../nav';
import { atRest, whenIdle } from '../ui/keyRest';
import type { ScreenProps } from './screen';

type ScreenModule = ComponentType<ScreenProps<never, never>>;

export interface Route {
  Screen: LazyExoticComponent<ScreenModule>;
  /** Loads the module once (later calls share the promise; a failed load is tried again). */
  load(): Promise<unknown>;
  /** The loaded screen, once `load` resolved. */
  loaded(): ScreenModule | undefined;
  /** What plays keeps playing on this screen, and the video shows: 'full' behind it (its background is transparent),
   *  'box' only in the box the screen names (useVideoBox), hidden until it names one. */
  video?: 'full' | 'box';
  /** The section menu shows (default true); a function decides per entry (a form page has the whole screen). */
  menu?: boolean | ((params: Params) => boolean);
}

type Loader = () => Promise<{ default: ScreenModule }>;
const route = (load: Loader, opts: Pick<Route, 'video' | 'menu'> = {}): Route => {
  let mod: ScreenModule | undefined;
  let p: Promise<{ default: ScreenModule }> | undefined;
  const once = (): Promise<{ default: ScreenModule }> =>
    (p ??= load().then(
      (m) => {
        mod = m.default;
        return m;
      },
      (e: unknown) => {
        p = undefined;
        throw e;
      },
    ));
  return { Screen: lazy(once), load: once, loaded: () => mod, ...opts };
};

export const routes: Readonly<Record<ScreenId, Route>> = {
  home: route(() => import('../screens/home')),
  browse: route(() => import('../screens/browse')),
  library: route(() => import('../screens/library')),
  shelf: route(() => import('../screens/library/shelf')),
  title: route(() => import('../screens/title')),
  person: route(() => import('../screens/person')),
  service: route(() => import('../screens/service')),
  tv: route(() => import('../screens/tv'), { video: 'box' }),
  sports: route(() => import('../screens/sports')),
  match: route(() => import('../screens/sports/match')),
  league: route(() => import('../screens/sports/league')),
  search: route(() => import('../screens/search')),
  player: route(() => import('../screens/player'), { video: 'full', menu: false }),
  // Forms have the whole screen: a source's (add, edit), a Home row's and the first run.
  settings: route(() => import('../screens/settings'), {
    menu: (p) => p.page !== 'add' && p.page !== 'edit' && p.page !== 'row' && p.page !== 'setup',
  }),
};

/** Whether the section menu shows over this entry. */
export const menuOn = (e: NavEntry): boolean => {
  const m = routes[e.screen].menu;
  return typeof m === 'function' ? m(e.params) : m !== false;
};

const PRELOAD: readonly ScreenId[] = [
  'title',
  'tv',
  'browse',
  'library',
  'shelf',
  'search',
  'settings',
  'player',
  'person',
  'service',
];
/** Every other screen, one per idle moment and only while the keys rest, so a first visit draws at once. On native the
 *  modules are in the bundle and this only evaluates them; on the web it fetches their chunks. A chunk that fails stops
 *  the chain: opening that screen loads it again. */
export function preloadRoutes(at = 0): void {
  const id = PRELOAD[at];
  if (!id) return;
  whenIdle(
    () =>
      atRest(() => {
        routes[id].load().then(
          () => preloadRoutes(at + 1),
          () => undefined,
        );
      }),
    2000,
    50,
  );
}
