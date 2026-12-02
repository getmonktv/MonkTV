// The sections of the menu, in the rail's focus order (top to bottom). Each one is a stack root: choosing it resets the
// stack. Search is set apart: it searches everything, while Movies, Series and Live search their own content.
import type { NavEntry, Params, ScreenId } from '../nav';
import type { IconName } from '../ui/Icon';

export type SectionId = 'home' | 'movies' | 'series' | 'live' | 'guide' | 'search' | 'settings';

export interface Section {
  id: SectionId;
  icon: IconName;
  screen: ScreenId;
  params?: Params;
  /** Not a phone tab: on phones it opens from this tab's screen, which shows as active. */
  phoneTab?: SectionId;
  /** Where the menu draws it. 'search': set apart (rail: at the top; phone bar: the round button at the end). 'end':
   *  the rail's bottom (on phones, a normal tab). Default: the main group. */
  place?: 'search' | 'end';
}

export const SECTIONS: readonly Section[] = [
  { id: 'search', icon: 'search', screen: 'search', place: 'search' },
  { id: 'home', icon: 'home', screen: 'home' },
  { id: 'movies', icon: 'movies', screen: 'browse', params: { type: 'movie' } },
  { id: 'series', icon: 'series', screen: 'browse', params: { type: 'series' } },
  { id: 'live', icon: 'live', screen: 'live' },
  { id: 'guide', icon: 'guide', screen: 'guide', phoneTab: 'live' },
  { id: 'settings', icon: 'settings', screen: 'settings', place: 'end' },
];

/** A phone's tabs, in order; Search is the round button after them. */
export const PHONE_TABS: readonly Section[] = SECTIONS.filter((s) => !s.phoneTab && s.place !== 'search');
/** The phone bar's search button. */
export const SEARCH: Section = SECTIONS.find((s) => s.place === 'search')!;

/** The section a stack root belongs to. */
export function sectionOf(root: NavEntry): SectionId | undefined {
  for (const s of SECTIONS) {
    if (s.screen !== root.screen) continue;
    if (!s.params || s.params.type === root.params.type) return s.id;
  }
  return undefined;
}

export const menuKey = (id: SectionId): string => `menu-${id}`;
