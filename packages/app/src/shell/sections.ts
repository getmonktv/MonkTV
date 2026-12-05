// The sections of the menu, in the rail's focus order (top to bottom). Each one is a stack of its own (nav): the
// system's tab bar shows it as it was left, the app's menus start it again. Search is set apart: it searches
// everything, while Movies, Series and TV search their own content. Phones leave Settings to Home's gear (as ARVIO
// leaves it behind the avatar), so their bar holds Home, Movies, Series, Library and TV; an iPhone's holds four
// sections and Search, so there Series shares Movies' tab (Browse switches between them).
import { nav, stackKey, type NavEntry, type NavState, type Params, type ScreenId } from '../nav';
import type { IconName } from '../ui/Icon';

export type SectionId = 'home' | 'movies' | 'series' | 'library' | 'tv' | 'search' | 'settings';

export interface Section {
  id: SectionId;
  icon: IconName;
  /** The SF Symbol of its tab where the system draws the tab bar (iOS). */
  symbol: string;
  screen: ScreenId;
  params?: Params;
  /** Not a tab where the bar holds four sections (`Chrome.four`): it opens from this tab's screen, and that tab shows
   *  it. */
  fourTab?: SectionId;
  /** Where the menu draws it. 'search': set apart (rail: first, above the main group; phone bar: the round button at
   *  the end, the system's search tab on iOS). 'end': the rail's last, below the main group (not a phone tab: Home's
   *  gear, `Chrome.gear`). Default: the main group. */
  place?: 'search' | 'end';
}

export const SECTIONS: readonly Section[] = [
  { id: 'search', icon: 'search', symbol: 'magnifyingglass', screen: 'search', place: 'search' },
  { id: 'home', icon: 'home', symbol: 'house.fill', screen: 'home' },
  { id: 'movies', icon: 'movies', symbol: 'film.fill', screen: 'browse', params: { type: 'movie' } },
  { id: 'series', icon: 'series', symbol: 'tv.fill', screen: 'browse', params: { type: 'series' }, fourTab: 'movies' },
  { id: 'library', icon: 'bookmark', symbol: 'bookmark.fill', screen: 'library' },
  { id: 'tv', icon: 'live', symbol: 'dot.radiowaves.left.and.right', screen: 'tv' },
  { id: 'settings', icon: 'settings', symbol: 'gearshape.fill', screen: 'settings', place: 'end' },
];

const byId = new Map(SECTIONS.map((s) => [s.id, s]));
/** The section of a menu item's id. */
export const sectionOf = (id: SectionId): Section => byId.get(id)!;

const ALL = SECTIONS.filter((s) => s.place !== 'search');
const NO_END = ALL.filter((s) => s.place !== 'end');
const FOUR = NO_END.filter((s) => !s.fourTab);
/** The tabs (each a stack the shell keeps), in order; on a phone Search is the round button after them. Phones
 *  (`gear`) leave Settings to Home's gear; an iPhone's (`four`) hold four sections and Search, as Apple's own apps (a
 *  compact UITabBarController shows five items, the search tab included). */
export const phoneTabs = (c: { gear: boolean; four: boolean }): readonly Section[] =>
  c.four ? FOUR : c.gear ? NO_END : ALL;
/** The phone bar's search button. */
export const SEARCH: Section = SECTIONS.find((s) => s.place === 'search')!;

const byKey = new Map(SECTIONS.map((s) => [stackKey(s.screen, s.params), s]));
/** The section of a nav stack (`NavState.section`, a key of `stacks`). */
export const sectionAt = (key: string): Section | undefined => byKey.get(key);
/** The tab that shows a section. */
export const tabOf = (s: Section, four: boolean): SectionId => (four && s.fourTab ? s.fourTab : s.id);
/** The section a phone tab shows: the one of its sections seen last, else its own. */
export function shownIn(tab: SectionId, recent: NavState['recent'], four: boolean): Section {
  for (const k of recent) {
    const s = sectionAt(k);
    if (s && tabOf(s, four) === tab) return s;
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
