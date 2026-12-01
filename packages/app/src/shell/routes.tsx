// Screen ids → lazy screen modules (screens/<id>/index.tsx, default export) and how the shell frames them.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { ScreenId } from '../nav';
import type { ScreenProps } from './screen';

export interface Route {
  Screen: LazyExoticComponent<ComponentType<ScreenProps<never, never>>>;
  load(): Promise<unknown>;
  /** The video shows behind this screen (its background is transparent). */
  video?: boolean;
  /** The section menu shows (default true). */
  menu?: boolean;
}

type Loader = () => Promise<{ default: ComponentType<ScreenProps<never, never>> }>;
const route = (load: Loader, opts: { video?: boolean; menu?: boolean } = {}): Route => ({
  Screen: lazy(load),
  load,
  ...opts,
});

export const routes: Readonly<Record<ScreenId, Route>> = {
  home: route(() => import('../screens/home')),
  browse: route(() => import('../screens/browse')),
  title: route(() => import('../screens/title')),
  live: route(() => import('../screens/live'), { video: true }),
  guide: route(() => import('../screens/guide')),
  search: route(() => import('../screens/search')),
  player: route(() => import('../screens/player'), { video: true, menu: false }),
  settings: route(() => import('../screens/settings')),
};
