// The sections of the menu. Wide screens and TVs (the rail, the Cards layout's top bar), in the rail's focus order:
// Search, Home, Movies, Series, TV, Library, Settings. Phones (the bottom bar): Home, Browse (Movies and Series on one
// page, a Film | Series switch on top), TV and Library, and Search apart at the bar's end (the system's search tab on
// an iPhone, a round button elsewhere); Settings is Home's gear (as ARVIO leaves it behind the avatar). Each section is
// a stack of its own (nav): the system's tab bar shows it as it was left, the app's menus start it again. There is one
// Search: it starts scoped to the page it was opened from (`scope.ts`).
import { nav, stackKey, type NavEntry, type Params, type ScreenId } from '../nav';
import type { IconName } from '../ui/Icon';
import { scopeHere, scopeParams, type Scope } from './scope';

export type SectionId = 'home' | 'browse' | 'movies' | 'series' | 'library' | 'tv' | 'search' | 'settings';

export interface Section {
  id: SectionId;
  icon: IconName;
  /** The SF Symbol of its tab where the system draws the tab bar (iOS). */
  symbol: string;
  screen: ScreenId;
  params?: Params;
  /** Where the menu draws it. 'search': set apart (rail: first, above the main group; phone bar: the round button at
   *  the end, the system's search tab on iOS). 'end': the rail's last, below the main group (not a phone tab: Home's
   *  gear, `Chrome.gear`). Default: the main group. */
  place?: 'search' | 'end';
}

/** The rail's sections (wide screens, TVs). */
export const SECTIONS: readonly Section[] = [
  { id: 'search', icon: 'search', symbol: 'magnifyingglass', screen: 'search', place: 'search' },
  { id: 'home', icon: 'home', symbol: 'house.fill', screen: 'home' },
  { id: 'movies', icon: 'movies', symbol: 'film.fill', screen: 'browse', params: { type: 'movie' } },
  { id: 'series', icon: 'series', symbol: 'tv.fill', screen: 'browse', params: { type: 'series' } },
  { id: 'tv', icon: 'live', symbol: 'dot.radiowaves.left.and.right', screen: 'tv' },
  { id: 'library', icon: 'bookmark', symbol: 'bookmark.fill', screen: 'library' },
  { id: 'settings', icon: 'settings', symbol: 'gearshape.fill', screen: 'settings', place: 'end' },
];
/** A phone's Browse: Movies and Series on one page (screens/browse, no `type`). */
export const BROWSE: Section = { id: 'browse', icon: 'browse', symbol: 'square.grid.2x2.fill', screen: 'browse' };

const byId = new Map(SECTIONS.concat([BROWSE]).map((s) => [s.id, s]));
/** The section of a menu item's id. */
export const sectionOf = (id: SectionId): Section => byId.get(id)!;

const at = (id: SectionId): Section => sectionOf(id);
const PHONE = [at('home'), BROWSE, at('tv'), at('library')];
/** A phone bar's tabs (each a stack the shell keeps), in order, Search aside: Home, Browse, TV, Library, and Settings
 *  where it is not Home's gear (`gear`). */
export const phoneTabs = (c: { gear: boolean }): readonly Section[] =>
  c.gear ? PHONE : PHONE.concat([at('settings')]);
/** The phone bar's search (the round button, the system's search tab). */
export const SEARCH: Section = at('search');
/** The tab a phone bar marks for a section: Movies and Series (a wide screen's, kept after a rotation) are Browse. */
export const phoneTab = (id: SectionId | undefined): SectionId | undefined =>
  id === 'movies' || id === 'series' ? 'browse' : id;

/** Search, starting from `scope` (the page shown's, by default) and a query or none: its own section, from its top. */
export function openSearch(params: Params = {}, scope: Scope = scopeHere()): void {
  nav.reset(SEARCH.screen, { ...scopeParams(scope), ...params });
}

const byKey = new Map(SECTIONS.concat([BROWSE]).map((s) => [stackKey(s.screen, s.params), s]));
/** The section of a nav stack (`NavState.section`, a key of `stacks`). */
export const sectionAt = (key: string): Section | undefined => byKey.get(key);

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

/** A menu item opens its section at its root, as a TV's rail does (the system's tab bar keeps each tab's pages: App).
 *  Search starts from the page shown; on Search itself it keeps what it has. */
export function openSection(s: Section): void {
  if (s !== SEARCH) nav.reset(s.screen, s.params);
  else if (sectionAt(nav.getState().section) === SEARCH) nav.select(s.screen);
  else openSearch();
}

export const menuKey = (id: SectionId): string => `menu-${id}`;
