// The sections of the menu, in the rail's focus order (top to bottom). Each one is a stack of its own (nav): the
// system's tab bar shows it as it was left, the app's menus start it again. Search is set apart: it searches
// everything, while Movies, Series and Live search their own content.
import { nav, stackKey, type NavEntry, type NavState, type Params, type ScreenId } from '../nav';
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
  /** Where the menu draws it. 'search': set apart (rail: first, above the main group; phone bar: the round button at
   *  the end, the system's search tab on iOS). 'end': the rail's last, below the main group (on phones a normal tab,
   *  but an iPhone's bar leaves it out: `Chrome.gear`). Default: the main group. */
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

const byId = new Map(SECTIONS.map((s) => [s.id, s]));
/** The section of a menu item's id. */
export const sectionOf = (id: SectionId): Section => byId.get(id)!;

const TABS = SECTIONS.filter((s) => !s.phoneTab && s.place !== 'search');
const NO_END = TABS.filter((s) => s.place !== 'end');
/** A phone's tabs, in order; Search is the round button after them. An iPhone's (`gear`) leave Settings to Home's
 *  gear: four sections and Search, as Apple's own apps. */
export const phoneTabs = (gear: boolean): readonly Section[] => (gear ? NO_END : TABS);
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
  return sectionOf(tab);
}

/** Settings, opened from a screen. From a page (Home's gear, an empty state's or a sheet's button) it is pushed in the
 *  section shown, so Back comes back to the page. From the player (`player`: a failed play's "Open settings", nothing
 *  plays any more) it takes the player's place where Settings is a page of each tab (`Chrome.gear`), else Settings'
 *  own section shows from its root. */
export function openSettings(params?: Params, player?: { gear: boolean }): void {
  if (!player) nav.push('settings', params);
  else if (player.gear) nav.replace('settings', params);
  else nav.reset('settings', params);
}
/** The section a menu marks. Where Settings is a page of each tab (`Chrome.gear`): the section shown. The app's other
 *  menus mark the section the top screen starts when it starts one (Settings opened from a title page), else the one
 *  shown. */
export const markedSection = (gear: boolean, shown: Section | undefined, top: NavEntry): Section | undefined =>
  gear ? shown : (sectionAt(stackKey(top.screen, top.params)) ?? shown);

export const menuKey = (id: SectionId): string => `menu-${id}`;
