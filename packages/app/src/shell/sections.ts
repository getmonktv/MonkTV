// The sections of the menu, in order. Each one is a stack root: choosing it resets the stack.
import type { NavEntry, Params, ScreenId } from '../nav';
import type { IconName } from '../ui/Icon';

export type SectionId = 'home' | 'movies' | 'series' | 'live' | 'guide' | 'search' | 'settings';

export interface Section {
  id: SectionId;
  icon: IconName;
  screen: ScreenId;
  params?: Params;
  /** Not a phone tab (six tabs fit a phone's width): on phones it opens from this tab's screen, which shows as active. */
  phoneTab?: SectionId;
}

export const SECTIONS: readonly Section[] = [
  { id: 'home', icon: 'home', screen: 'home' },
  { id: 'movies', icon: 'movies', screen: 'browse', params: { type: 'movie' } },
  { id: 'series', icon: 'series', screen: 'browse', params: { type: 'series' } },
  { id: 'live', icon: 'live', screen: 'live' },
  { id: 'guide', icon: 'guide', screen: 'guide', phoneTab: 'live' },
  { id: 'search', icon: 'search', screen: 'search' },
  { id: 'settings', icon: 'settings', screen: 'settings' },
];

/** The section a stack root belongs to. */
export function sectionOf(root: NavEntry): SectionId | undefined {
  for (const s of SECTIONS) {
    if (s.screen !== root.screen) continue;
    if (!s.params || s.params.type === root.params.type) return s.id;
  }
  return undefined;
}

export const menuKey = (id: SectionId): string => `menu-${id}`;
