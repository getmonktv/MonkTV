// The sections of the menu, in the rail's focus order (top to bottom). Each one is a stack of its own (nav): choosing
// it shows that stack as it was left. Search is set apart: it searches everything, while Movies, Series and Live search
// their own content.
import { nav, stackKey, type NavState, type Params, type ScreenId } from '../nav';
import type { IconName } from '../ui/Icon';

export type SectionId = 'home' | 'movies' | 'series' | 'live' | 'guide' | 'search' | 'settings';

export interface Section {
  id: SectionId;
  icon: IconName;
  /** The SF Symbol of its tab where the system draws the tab bar (iOS). */
  symbol: string;
  screen: ScreenId;
  params?: Params;
  /** Not a phone tab: on phones it opens from this tab's screen, and that tab shows it. */
  phoneTab?: SectionId;
  /** Where the menu draws it. 'search': set apart (rail: at the top; phone bar: the round button at the end, the
   *  system's search tab on iOS). 'end': the rail's bottom (on phones, a normal tab). Default: the main group. */
  place?: 'search' | 'end';
}

export const SECTIONS: readonly Section[] = [
  { id: 'search', icon: 'search', symbol: 'magnifyingglass', screen: 'search', place: 'search' },
  { id: 'home', icon: 'home', symbol: 'house.fill', screen: 'home' },
  { id: 'movies', icon: 'movies', symbol: 'film.fill', screen: 'browse', params: { type: 'movie' } },
  { id: 'series', icon: 'series', symbol: 'tv.fill', screen: 'browse', params: { type: 'series' } },
  { id: 'live', icon: 'live', symbol: 'dot.radiowaves.left.and.right', screen: 'live' },
  { id: 'guide', icon: 'guide', symbol: 'list.bullet.rectangle', screen: 'guide', phoneTab: 'live' },
  { id: 'settings', icon: 'settings', symbol: 'gearshape.fill', screen: 'settings', place: 'end' },
];

/** A phone's tabs, in order; Search is the round button after them. */
export const PHONE_TABS: readonly Section[] = SECTIONS.filter((s) => !s.phoneTab && s.place !== 'search');
/** The phone bar's search button. */
export const SEARCH: Section = SECTIONS.find((s) => s.place === 'search')!;

const byKey = new Map(SECTIONS.map((s) => [stackKey(s.screen, s.params), s]));
/** The section of a nav stack (`NavState.section`, a key of `stacks`). */
export const sectionAt = (key: string): Section | undefined => byKey.get(key);
/** The phone tab that shows a section. */
export const tabOf = (s: Section): SectionId => s.phoneTab ?? s.id;
/** The section a phone tab shows: the one of its sections seen last (Live or the Guide), else its own. */
export function shownIn(tab: SectionId, recent: NavState['recent']): Section {
  for (const k of recent) {
    const s = sectionAt(k);
    if (s && tabOf(s) === tab) return s;
  }
  return SECTIONS.find((s) => s.id === tab)!;
}

/** The rail's item: that section, as it was left (the one shown: back to its root). */
export const openSection = (s: Section): void => nav.select(s.screen, s.params);
/** A phone tab: the section it shows, as it was left (the one shown: back to its root). */
export const openTab = (tab: SectionId): void => openSection(shownIn(tab, nav.getState().recent));

export const menuKey = (id: SectionId): string => `menu-${id}`;
