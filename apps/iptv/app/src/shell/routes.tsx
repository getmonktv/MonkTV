// Route table (DESIGN §5.2, §6): Live is eager (the warm-start screen), every other screen is a lazy chunk.
import { lazy, type ComponentType } from 'react';
import type { ScreenId, ScreenProps } from '../contracts';
import { Screen as Live } from '../screens/live';

type ScreenComponent = ComponentType<ScreenProps>;
const lazyScreen = (load: () => Promise<{ Screen: (p: ScreenProps) => unknown }>): ScreenComponent =>
  lazy(() => load().then((m) => ({ default: m.Screen as ScreenComponent })));

export const ROUTES: Readonly<Record<ScreenId, ScreenComponent>> = {
  live: Live as ScreenComponent,
  home: lazyScreen(() => import('../screens/home')),
  guide: lazyScreen(() => import('../screens/guide')),
  movies: lazyScreen(() => import('../screens/movies')),
  series: lazyScreen(() => import('../screens/series')),
  detail: lazyScreen(() => import('../screens/detail')),
  title: lazyScreen(() => import('../screens/title')),
  search: lazyScreen(() => import('../screens/search')),
  settings: lazyScreen(() => import('../screens/settings')),
  onboarding: lazyScreen(() => import('../screens/onboarding')),
  player: lazyScreen(() => import('../screens/player')),
};
