import { dict } from '../../i18n/dict';
import type { Catalog, MediaType } from '@monktv/catalog';
import type { GuideError, GuideFrom, SourceKind } from '@monktv/sources';
import type { AddErrorKey, AddKind } from './model';
import type { GroundId, PigmentId } from '../../ui/theme';

export type CategoryId = 'sources' | 'home' | 'playback' | 'tracks' | 'appearance' | 'adult' | 'profiles' | 'about';

/** Settings › Profiles. `removeTitle` takes {name}. */
interface ProfilesStrings {
  switchTo: string;
  add: string;
  inUse: string;
  name: string;
  avatar: string;
  kids: string;
  kidsNote: string;
  remove: string;
  removeTitle: string;
  removeBody: string;
}
export interface SettingsStrings {
  title: string;
  sections: Record<CategoryId, string>;
  // Root values
  sourcesNone: string;
  sourcesCheck: string;
  adultHidden: string;
  adultShown: string;
  // Sources
  add: string;
  /** What plays, in the user's order, and what only adds to it. */
  playOrder: string;
  playEmpty: string;
  /** Catalog lists without the titles none of the sources has. */
  hideMissing: string;
  torrServer: string;
  torrServerOff: string;
  torrServerNote: string;
  extras: string;
  /** What a row gives, after its kind. */
  tags: { channels: string; films: string; series: string; subtitles: string; builtin: string; setup: string };
  rowsOne: string;
  rowsOther: string;
  holdHint: string;
  holdHintTv: string;
  /** "1st", "2nd"… ({n}: the number). */
  nth: (n: number) => string;
  orderOf: string;
  orderBefore: string;
  orderAfter: string;
  orderHere: string;
  setUp: string;
  setUpTitle: string;
  setUpBodyTv: string;
  setUpOpen: string;
  setUpLink: string;
  updated: string;
  homeRows: string;
  kindsShort: Record<SourceKind, string>;
  rowSyncing: string;
  rowFailed: string;
  rowExpired: string;
  /** A source row whose last sync found no guide. */
  rowNoGuide: string;
  rowExpires: string;
  useLabel: string;
  // A source
  use: string;
  syncedToday: string;
  syncFailed: string;
  expires: string;
  expired: string;
  connection: string;
  connections: string;
  refresh: string;
  refreshPlaying: string;
  name: string;
  renameTitle: string;
  editLink: string;
  /** A source signed in with a code (Plex). */
  signInAgain: string;
  guideSection: string;
  guideCover: string;
  guideUntil: string;
  /** Why its link gave nothing; the guide still in use. */
  guideWhy: Record<GuideError, string>;
  guideKept: string;
  guideLink: string;
  guideLinkValue: Record<GuideFrom, string>;
  guideDialog: string;
  guideReset: string;
  guideRemove: string;
  guideBad: string;
  shift: string;
  shiftNone: string;
  groups: string;
  moveUp: string;
  moveDown: string;
  moveTop: string;
  removeSource: string;
  removeTitle: string;
  removeBody: string;
  removeGo: string;
  removed: string;
  gone: string;
  save: string;
  cancel: string;
  // Add or change a source
  addTitle: string;
  /** The add-ons the community lists: the add-on form's button, the page, its search, note and nothing found. */
  browse: string;
  community: string;
  communitySearch: string;
  communityNote: string;
  communityNone: string;
  communityFailed: string;
  retry: string;
  link: string;
  editNote: string;
  /** A Jellyfin source's password is not on the device. */
  passNote: string;
  /** The sign-in with a code: `type` takes {page}. */
  code: {
    scan: string;
    open: string;
    type: string;
    waiting: string;
    expired: string;
    renew: string;
    choose: string;
    none: string;
  };
  /** The one link with a panel's server and sign-in. */
  copyWhole: string;
  user: string;
  pass: string;
  mac: string;
  needsNote: string;
  guideAdd: string;
  guide: string;
  addGo: string;
  checking: string;
  scopeLabel: string;
  scopeAll: string;
  scopeMe: string;
  /** The first run (Setup.tsx). `listShared` takes {names}; `step` {n} and {of}. */
  setup: {
    nameTitle: string;
    nameTitleAdded: string;
    namePlaceholder: string;
    nameNeeded: string;
    avatarTitle: string;
    listTitle: string;
    listShared: string;
    later: string;
    next: string;
    start: string;
    step: string;
  };
  playlistAsk: string;
  playlistYes: string;
  playlistNo: string;
  /** `{name}`: the source a new link repeats (the same add-on with other settings). */
  twinAsk: string;
  twinReplace: string;
  twinBoth: string;
  added: string;
  saved: string;
  /** On the web, a kind only the app can add. */
  onlyApp: string;
  /** `notKind`: a chosen kind found nothing at the address. */
  errors: Record<AddErrorKey, string> & { notKind: Record<SourceKind, string> };
  // Channel groups
  groupsFilter: string;
  channelsOne: string;
  channelsOther: string;
  hide: string;
  show: string;
  resetAll: string;
  resetAllTitle: string;
  resetAllBody: string;
  groupsEmpty: string;
  groupsNone: string;
  groupHidden: string;
  groupsError: string;
  // Playback
  autoplay: string;
  autoSkip: string;
  checkInUse: string;
  downloadMobile: string;
  // Audio and subtitles: the languages a video starts with, the subtitles' look; Appearance: the app's language
  languagesSection: string;
  lookSection: string;
  appLanguage: string;
  audioLanguage: string;
  subtitleLanguage: string;
  /** The secondary subtitle language: when the first is missing. */
  secondSubtitleLanguage: string;
  secondSubtitleNote: string;
  bothSubtitles: string;
  secondNone: string;
  /** Filter subtitles by language (also the player's Subtitles panel). */
  subtitleFilter: string;
  subtitlesOff: string;
  deviceLanguage: string;
  // Adult content
  showAdult: string;
  /** Under Show adult content once a PIN is set. */
  showAdultPinNote: string;
  pinSet: string;
  pinChange: string;
  pinRemove: string;
  pinRemoveTitle: string;
  pinEnter: string;
  pinNew: string;
  pinSaved: string;
  pinRemoved: string;
  profiles: ProfilesStrings;
  // About
  version: string;
  newVersion: string;
  privacyPolicy: string;
  communityPage: string;
  /** Over its authors' GitHub names. */
  madeBy: string;
  catalogSection: string;
  tmdbKey: string;
  tmdbBuiltIn: string;
  tmdbOwn: string;
  tmdbNone: string;
  tmdbNoteNoBundled: string;
  clearKey: string;
  keySaved: string;
  keyRejected: string;
  keyUnchecked: string;
  credits: string;
  /** The notice the catalog's terms ask for (Catalog.attribution). */
  attribution: Record<Catalog['attribution'], string>;
  licences: string;
  /** Each third-party work every build ships and its licence, one per line (the player adds its engine's). */
  licenceList: string;
  // Appearance
  appearanceValue: string;
  themeSection: string;
  themes: Record<GroundId, string>;
  modeSection: string;
  modes: Record<'auto' | 'dark' | 'light', string>;
  oled: string;
  accentSection: string;
  accents: Record<PigmentId, string>;
  /** The pigment swatches' label. */
  play: string;
  layoutSection: string;
  layouts: Record<'monktv' | 'cards', string>;
  animations: string;
  // Playback: trailers
  trailers: string;
  // Playback: the automatic pick (play/pick.ts) and the quality filters
  autoPick: string;
  /** Under the automatic pick's section. */
  autoPickNote: string;
  minQuality: string;
  maxQuality: string;
  maxSize: string;
  anyQuality: string;
  noLimit: string;
  filters: string;
  addFilter: string;
  editFilter: string;
  filterName: string;
  filterPattern: string;
  filterNote: string;
  filterBad: string;
  filterOn: string;
  filterOff: string;
  turnOn: string;
  turnOff: string;
  /** The filter's presets, in FILTER_PRESETS order. */
  presets: [string, string, string];
  // Home rows
  addRow: string;
  yours: string;
  editRow: string;
  removeRow: string;
  resetOrder: string;
  resetOrderTitle: string;
  rowsNeedTmdb: string;
  rowsMax: string;
  newRow: string;
  editRowTitle: string;
  rowFilters: string;
  rowLink: string;
  rowType: string;
  movies: string;
  series: string;
  genre: string;
  years: string;
  language: string;
  service: string;
  order: string;
  any: string;
  decade: string;
  before1980: string;
  sortPopular: string;
  sortRated: string;
  sortNewest: string;
  cards: string;
  posters: string;
  wide: string;
  rowName: string;
  /** A custom row's name when nothing narrows it. */
  sortedRow: Record<MediaType, Record<'popular' | 'rated' | 'newest' | 'oldest', string>>;
  preview: string;
  previewEmpty: string;
  previewFailed: string;
  listLink: string;
  listNote: string;
  listNoteWeb: string;
  linkBad: string;
  linkMdbHere: string;
  linkNotList: string;
  linkGone: string;
  addRowGo: string;
  rowAdded: string;
  // Add a source: the kind first
  kindName: Record<AddKind, string>;
  kindNote: Partial<Record<AddKind, string>>;
  server: string;
  portal: string;
  playlist: string;
  addon: string;
  optional: string;
}

export const strings = dict<SettingsStrings>('settings', {
  title: 'Settings',
  sections: {
    sources: 'Sources',
    home: 'Home',
    playback: 'Playback',
    tracks: 'Audio and subtitles',
    appearance: 'Appearance',
    adult: 'Adult content',
    profiles: 'Profiles',
    about: 'About',
  },
  sourcesNone: 'None',
  sourcesCheck: '{n} to check',
  adultHidden: 'Hidden',
  adultShown: 'Shown',
  add: 'Add source',
  playOrder: 'Play order',
  playEmpty: 'No sources yet',
  hideMissing: 'Hide unavailable titles',
  torrServer: 'TorrServer',
  torrServerOff: 'Off',
  torrServerNote: 'For your add-ons’ torrents',
  extras: 'Extras',
  tags: {
    channels: 'Channels',
    films: 'Movies',
    series: 'Series',
    subtitles: 'Subtitles',
    builtin: 'Built-in',
    setup: 'Needs setup',
  },
  rowsOne: '1 Home row',
  rowsOther: '{n} Home rows',
  holdHint: 'Hold to move',
  holdHintTv: 'Hold OK to move',
  nth: (n) => {
    const ten = n % 100 >= 11 && n % 100 <= 13;
    return `${n}${ten ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
  },
  orderOf: '{i} of {n}',
  orderBefore: '{nth} · before {name}',
  orderAfter: '{nth} · after {name}',
  orderHere: '{nth}',
  setUp: 'Set up',
  setUpTitle: 'Set up {name}',
  setUpBodyTv: 'Scan the code, then enter the new link here.',
  setUpOpen: 'Open its page',
  setUpLink: 'New link',
  updated: 'Updated: {name}',
  homeRows: 'Home rows',
  kindsShort: {
    xtream: 'Xtream',
    m3u: 'M3U',
    stalker: 'Stalker',
    jellyfin: 'Jellyfin',
    emby: 'Emby',
    plex: 'Plex',
    stremio: 'Add-on',
  },
  rowSyncing: 'Updating…',
  rowFailed: 'Not updated',
  rowExpired: 'Expired',
  rowNoGuide: 'No guide',
  rowExpires: 'Expires {date}',
  useLabel: 'Use {name}',
  use: 'Enabled',
  syncedToday: 'Today {time}',
  syncFailed: 'Not updated · {why}',
  expires: 'Expires {date}',
  expired: 'Expired {date}',
  connection: 'max 1 stream',
  connections: 'max {n} streams',
  refresh: 'Update',
  refreshPlaying: 'Stop the video to update',
  name: 'Name',
  renameTitle: 'Rename',
  editLink: 'Link and sign-in',
  signInAgain: 'Sign in again',
  guideSection: 'TV guide',
  guideCover: '{n}/{total} channels',
  guideUntil: 'until {day}',
  guideWhy: {
    'not-found': 'Link not found',
    refused: 'Access refused',
    unreachable: 'The server does not answer',
    timeout: 'Server too slow',
    blocked: 'Not reachable from here',
    format: 'Not an XMLTV guide',
    empty: 'Empty guide',
    unmatched: 'No channel matches',
    old: 'Only past programmes',
  },
  guideKept: 'using the one from {date}',
  guideLink: 'Guide link',
  guideLinkValue: { user: 'Yours', panel: 'Provider', playlist: 'Playlist', none: 'None' },
  guideDialog: 'Guide link (XMLTV)',
  guideReset: 'Reset',
  guideRemove: 'Remove link',
  guideBad: 'The link must start with http:// or https://',
  shift: 'Shift guide times',
  shiftNone: 'No shift',
  groups: 'TV categories',
  moveUp: 'Move up',
  moveDown: 'Move down',
  moveTop: 'Move to top',
  removeSource: 'Remove source',
  removeTitle: 'Remove {name}?',
  removeBody: 'Its lists and sign-in are deleted from this device.',
  removeGo: 'Remove',
  removed: 'Source removed: {name}',
  gone: 'Source removed',
  save: 'Save',
  cancel: 'Cancel',
  addTitle: 'Add source',
  browse: 'Browse add-ons',
  community: 'Community add-ons',
  communitySearch: 'Search add-ons',
  communityNote: 'Add only the ones you trust',
  communityNone: 'No add-on matches',
  communityFailed: 'List not available',
  retry: 'Try again',
  link: 'Link',
  editNote: 'Favourites and history stay',
  passNote: 'Not kept on this device: type it to save a change',
  code: {
    scan: 'Scan the code with your phone',
    open: 'Sign in to Plex',
    type: 'Or type this code at {page}',
    waiting: 'Waiting for your sign-in…',
    expired: 'Code expired',
    renew: 'New code',
    choose: 'Choose a server',
    none: 'This account has no server',
  },
  copyWhole: 'Copy playlist link',
  user: 'Username',
  pass: 'Password',
  mac: 'MAC address',
  needsNote: 'Sign-in needed',
  guideAdd: 'Add guide link',
  guide: 'Guide link (XMLTV)',
  addGo: 'Add',
  checking: 'Checking…',
  scopeLabel: 'Available to',
  scopeAll: 'All profiles',
  scopeMe: 'Only me',
  setup: {
    nameTitle: 'What should I call you?',
    nameTitleAdded: 'Who’s joining?',
    namePlaceholder: 'Your name',
    nameNeeded: 'Enter a name',
    avatarTitle: 'Pick an avatar',
    listTitle: 'Add a source',
    listShared: 'Already here: {names}',
    later: 'Later',
    next: 'Continue',
    start: 'Start watching',
    step: 'Step {n} of {of}',
  },
  playlistAsk: 'Is it a playlist?',
  playlistYes: 'Yes',
  playlistNo: 'No',
  twinAsk: '{name} is already here',
  twinReplace: 'Replace',
  twinBoth: 'Keep both',
  added: 'Source added',
  saved: 'Source saved: {name}',
  onlyApp: 'Only in the app',
  errors: {
    empty: 'Enter a link',
    missing: 'Required',
    auth: 'Wrong sign-in details',
    expired: 'Subscription expired',
    unreachable: 'The server does not answer',
    'not-a-source': 'Not a valid link',
    'blocked-here': 'Cannot reach this server from here',
    'app-only': 'Not available here',
    other: 'Something went wrong',
    notKind: {
      xtream: 'Not an Xtream panel',
      m3u: 'Not a playlist',
      stalker: 'Not a Stalker portal',
      jellyfin: 'Not a Jellyfin server',
      emby: 'Not an Emby server',
      plex: 'Not a Plex server',
      stremio: 'Not a Stremio add-on',
    },
  },
  groupsFilter: 'Find a category',
  channelsOne: '1 channel',
  channelsOther: '{n} channels',
  hide: 'Hide',
  show: 'Show',
  resetAll: 'Reset',
  resetAllTitle: 'Reset the categories of {name}?',
  resetAllBody: 'Their order and the hidden ones go back to the provider’s.',
  groupsEmpty: 'No categories',
  groupsNone: 'No results',
  groupHidden: 'Hidden',
  groupsError: 'Channels not available',
  autoplay: 'Next episode automatically',
  autoSkip: 'Skip intros automatically',
  checkInUse: 'Warn if the account is in use',
  downloadMobile: 'Download over mobile data',
  languagesSection: 'Languages',
  lookSection: 'Subtitle appearance',
  appLanguage: 'App language',
  audioLanguage: 'Audio language',
  subtitleLanguage: 'Subtitle language',
  secondSubtitleLanguage: 'Second subtitle language',
  secondSubtitleNote: 'Used when the first is missing',
  bothSubtitles: 'Both languages at once',
  secondNone: 'None',
  subtitleFilter: 'Only my languages',
  subtitlesOff: 'Off',
  deviceLanguage: 'Automatic',
  showAdult: 'Show adult content',
  showAdultPinNote: 'Turns off at every start',
  pinSet: 'Set PIN',
  pinChange: 'Change PIN',
  pinRemove: 'Remove PIN',
  pinRemoveTitle: 'Remove the PIN?',
  pinEnter: 'Enter PIN',
  pinNew: 'New PIN (4–8 digits)',
  pinSaved: 'PIN saved',
  pinRemoved: 'PIN removed',
  profiles: {
    switchTo: 'Switch profile',
    add: 'Add profile',
    inUse: 'In use',
    name: 'Name',
    avatar: 'Avatar',
    kids: 'Kids profile',
    kidsNote: 'No adult content, no settings',
    remove: 'Remove profile',
    removeTitle: 'Remove {name}?',
    removeBody: 'Its history and Watchlist are deleted from this device.',
  },
  version: 'Version {v}',
  newVersion: 'New version',
  privacyPolicy: 'Privacy policy',
  communityPage: 'Community',
  madeBy: 'Made by',
  catalogSection: 'Catalogue',
  tmdbKey: 'TMDB key',
  tmdbBuiltIn: 'Built-in',
  tmdbOwn: 'Yours',
  tmdbNone: 'None (Cinemeta)',
  tmdbNoteNoBundled: 'For posters in your language',
  clearKey: 'Built-in key',
  keySaved: 'Key saved',
  keyRejected: 'Key not valid',
  keyUnchecked: 'TMDB is not answering. Try again.',
  credits: 'Credits',
  attribution: {
    tmdb: 'This product uses the TMDB API but is not endorsed or certified by TMDB.\nData: JustWatch',
    cinemeta: 'Data: Cinemeta (English only)',
  },
  licences: 'Licences',
  licenceList: 'Allo typeface by Josh Puckett: SIL Open Font License 1.1 (OFL.txt ships with the app)',
  appearanceValue: '{theme} · {accent}',
  themeSection: 'Background',
  themes: { warm: 'Warm', indigo: 'Indigo', moss: 'Moss', graphite: 'Graphite' },
  modeSection: 'Mode',
  modes: { auto: 'Auto', dark: 'Night', light: 'Day' },
  oled: 'Pure black',
  accentSection: 'Colour',
  accents: { vermilion: 'Vermilion', ochre: 'Ochre', pine: 'Pine', cobalt: 'Cobalt' },
  play: 'Play',
  layoutSection: 'Layout',
  layouts: { monktv: 'MonkTV', cards: 'Cards' },
  animations: 'Animations',
  trailers: 'Automatic trailers',
  autoPick: 'When you press Play',
  autoPickNote: 'A source you pick yourself ignores these limits',
  minQuality: 'Min quality',
  maxQuality: 'Max quality',
  maxSize: 'Max file size',
  anyQuality: 'Any',
  noLimit: 'No limit',
  filters: 'Hide sources',
  addFilter: 'Add filter',
  editFilter: 'Filter',
  filterName: 'Name',
  filterPattern: 'Words to hide',
  filterNote: 'Put | between words. A regex works too.',
  filterBad: 'Not a valid regex',
  filterOn: 'On',
  filterOff: 'Off',
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  presets: ['Below 1080p', 'All but 1080p', 'Below 720p'],
  addRow: 'Add row',
  yours: 'Yours',
  editRow: 'Edit',
  removeRow: 'Remove',
  resetOrder: 'Reset order',
  resetOrderTitle: 'Reset the order?',
  rowsNeedTmdb: 'Needs a TMDB key',
  rowsMax: 'Up to {n}',
  newRow: 'New row',
  editRowTitle: 'Edit row',
  rowFilters: 'Filters',
  rowLink: 'Paste a link',
  rowType: 'Type',
  movies: 'Movies',
  series: 'Series',
  genre: 'Genre',
  years: 'Years',
  language: 'Original language',
  service: 'Streaming service',
  order: 'Order',
  any: 'Any',
  decade: '{d}s',
  before1980: 'Before 1980',
  sortPopular: 'Most popular',
  sortRated: 'Top rated',
  sortNewest: 'Newest',
  cards: 'Shape',
  posters: 'Posters',
  wide: 'Wide',
  rowName: 'Name',
  sortedRow: {
    movie: {
      popular: 'Most popular movies',
      rated: 'Top rated movies',
      newest: 'Newest movies',
      oldest: 'Oldest movies',
    },
    series: {
      popular: 'Most popular series',
      rated: 'Top rated series',
      newest: 'Newest series',
      oldest: 'Oldest series',
    },
  },
  preview: 'Preview',
  previewEmpty: 'No titles',
  previewFailed: 'Preview not loaded',
  listLink: 'Link',
  listNote: 'TMDB or MDBList link',
  listNoteWeb: 'TMDB link (MDBList in the apps)',
  linkBad: 'Use a TMDB or MDBList link',
  linkMdbHere: 'Use a TMDB link here',
  linkNotList: 'This link is not a list',
  linkGone: 'List not found or private',
  addRowGo: 'Add row',
  rowAdded: 'Row added',
  kindName: {
    xtream: 'Xtream panel',
    m3u: 'M3U playlist',
    stalker: 'Stalker portal',
    jellyfin: 'Jellyfin server',
    emby: 'Emby server',
    plex: 'Plex',
    stremio: 'Stremio add-on',
    link: 'Paste any link',
  },
  kindNote: {
    xtream: 'Server, username and password',
    stalker: 'Portal and MAC address',
    jellyfin: 'Server and account',
    emby: 'Server and account',
    plex: 'Sign in on Plex’s site',
    stremio: 'manifest.json link',
  },
  server: 'Server address',
  portal: 'Portal address',
  playlist: 'Playlist link',
  addon: 'Add-on link',
  optional: '{label} (optional)',
});
