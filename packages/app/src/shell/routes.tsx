// Screen ids → lazy screen modules (screens/<id>/index.tsx, default export) and how the shell frames them.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { NavEntry, Params, ScreenId } from '../nav';
import type { ScreenProps } from './screen';

export interface Route {
  Screen: LazyExoticComponent<ComponentType<ScreenProps<never, never>>>;
  load(): Promise<unknown>;
  /** What plays keeps playing on this screen, and the video shows: 'full' behind it (its background is transparent),
   *  'box' only in the box the screen names (useVideoBox), hidden until it names one. */
  video?: 'full' | 'box';
  /** The section menu shows (default true); a function decides per entry (a form page has the whole screen). */
  menu?: boolean | ((params: Params) => boolean);
}

type Loader = () => Promise<{ default: ComponentType<ScreenProps<never, never>> }>;
const route = (load: Loader, opts: Pick<Route, 'video' | 'menu'> = {}): Route => ({
  Screen: lazy(load),
  load,
  ...opts,
});

export const routes: Readonly<Record<ScreenId, Route>> = {
  home: route(() => import('../screens/home')),
  browse: route(() => import('../screens/browse')),
  title: route(() => import('../screens/title')),
  live: route(() => import('../screens/live'), { video: 'box' }),
  guide: route(() => import('../screens/guide'), { video: 'box' }),
  search: route(() => import('../screens/search')),
  player: route(() => import('../screens/player'), { video: 'full', menu: false }),
  settings: route(() => import('../screens/settings'), { menu: (p) => p.page !== 'add' && p.page !== 'edit' }),
};

/** Whether the section menu shows over this entry. */
export const menuOn = (e: NavEntry): boolean => {
  const m = routes[e.screen].menu;
  return typeof m === 'function' ? m(e.params) : m !== false;
};
