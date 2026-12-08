import type { Dict } from '../../i18n';
import type { GuideError, SourceKind } from '@monktv/sources';
import type { SyncFailure } from '../../state/sources';
import type { AddErrorKey, AddGroup, AddKind } from './model';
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
  kidsInUse: string;
  /** Under the profile's Set PIN and Change PIN. */
  pinNote: string;
  remove: string;
  removeTitle: string;
  removeBody: string;
}
/** Original languages a custom row can filter by (ISO 639-1). */
export type RowLang = 'it' | 'en' | 'es' | 'fr' | 'de' | 'ja' | 'ko' | 'hi' | 'zh' | 'pt' | 'tr';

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
  /** Under Play order: what the order means. */
  playOrderNote: string;
  playEmpty: string;
  /** Catalog lists without the titles none of the sources has. */
  hideMissing: string;
  hideMissingNote: string;
  extras: string;
  extrasNote: string;
  /** What a row gives, after its kind. */
  tags: { channels: string; films: string; series: string; subtitles: string; builtin: string; setup: string };
  rowsOne: string;
  rowsOther: string;
  moving: string;
  holdHint: string;
  holdHintTv: string;
  addedPlay: string;
  addedExtras: string;
  /** "1st", "2nd"… ({n}: the number). */
  nth: (n: number) => string;
  orderOf: string;
  orderBefore: string;
  orderAfter: string;
  orderHere: string;
  gives: string;
  setUp: string;
  setUpTitle: string;
  setUpBody: string;
  setUpBodyTv: string;
  setUpOpen: string;
  setUpLink: string;
  update: string;
  updated: string;
  homeRows: string;
  kinds: Record<SourceKind, string>;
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
  useOff: string;
  syncing: string;
  syncedToday: string;
  synced: string;
  syncFailed: string;
  syncErrors: Record<SyncFailure, string>;
  expires: string;
  expired: string;
  connection: string;
  connections: string;
  refresh: string;
  refreshPlaying: string;
  name: string;
  renameTitle: string;
  editLink: string;
  guideSection: string;
  /** The guide in use: where it came from, its channels with programmes, the day most of them reach. */
  guideFrom: { user: string; panel: string; playlist: string };
  guideCoverOne: string;
  guideCoverOther: string;
  guideCoverAll: string;
  guideUntil: string;
  /** No guide: a playlist's, any other source's. */
  guideNone: { playlist: string; other: string };
  /** Whose link gave nothing, and why; the guide still in use. */
  guideWho: { user: string; panel: string; playlist: string };
  guideWhy: Record<GuideError, string>;
  guideKept: string;
  guideLink: string;
  guideLinkValue: { user: string; own: string; none: string };
  guideDialog: string;
  guideDialogNote: string;
  guideReset: string;
  guideRemove: string;
  guideBad: string;
  shift: string;
  shiftNote: string;
  shiftNone: string;
  channelsSection: string;
  groups: string;
  groupsOne: string;
  groupsOther: string;
  groupsHidden: string;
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
  link: string;
  editNote: string;
  user: string;
  pass: string;
  mac: string;
  needsNote: string;
  guideAdd: string;
  guide: string;
  guideEditNote: string;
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
    listTitleMore: string;
    listBody: string;
    listShared: string;
    later: string;
    next: string;
    start: string;
    step: string;
  };
  playlistAsk: string;
  playlistYes: string;
  playlistNo: string;
  added: string;
  saved: string;
  /** `notKind`: a chosen kind found nothing at the address. */
  errors: Record<AddErrorKey, string> & { notKind: Record<SourceKind, string> };
  // Channel groups
  groupsFilter: string;
  channelsOne: string;
  channelsOther: string;
  tagHidden: string;
  hide: string;
  show: string;
  resetAll: string;
  resetAllTitle: string;
  resetAllBody: string;
  groupsEmpty: string;
  groupsNone: string;
  groupsError: string;
  // Playback
  autoplay: string;
  autoplayNote: string;
  autoSkip: string;
  autoSkipNote: string;
  checkInUse: string;
  checkInUseNote: string;
  // Audio and subtitles: the languages a video starts with, the subtitles' look; Appearance: the app's language
  languagesSection: string;
  audioNote: string;
  subtitlesNote: string;
  lookSection: string;
  languageSection: string;
  appLanguage: string;
  audioLanguage: string;
  subtitleLanguage: string;
  /** ARVIO's secondary subtitle language: when the first is missing. */
  secondSubtitleLanguage: string;
  secondSubtitleNote: string;
  secondNone: string;
  /** ARVIO's Filter subtitles by language (also the player's Subtitles panel). */
  subtitleFilter: string;
  subtitleFilterNote: string;
  subtitlesOff: string;
  deviceLanguage: string;
  // Adult content
  showAdult: string;
  showAdultNote: string;
  /** After showAdultNote once a PIN is set. */
  showAdultPinNote: string;
  /** Under Set PIN and Change PIN: what the adult content's PIN guards. */
  pinAdultNote: string;
  pinSet: string;
  pinChange: string;
  pinRemove: string;
  pinEnter: string;
  pinNew: string;
  pinSaved: string;
  pinRemoved: string;
  profiles: ProfilesStrings;
  // About
  version: string;
  privacy: string;
  catalogSection: string;
  tmdbKey: string;
  tmdbBuiltIn: string;
  tmdbOwn: string;
  tmdbNone: string;
  tmdbNoteNoBundled: string;
  clearKey: string;
  keySaved: string;
  keyCleared: string;
  keyRejected: string;
  keyUnchecked: string;
  credits: string;
  licences: string;
  /** Each third-party work the app ships and its licence, one per line. */
  licenceList: string;
  // Appearance
  appearanceValue: string;
  themeSection: string;
  themes: Record<GroundId, string>;
  modeSection: string;
  modes: Record<'auto' | 'dark' | 'light', string>;
  oled: string;
  oledNote: string;
  accentSection: string;
  accents: Record<PigmentId, string>;
  /** The pigment swatches' label. */
  play: string;
  motionSection: string;
  layoutSection: string;
  layouts: Record<'monktv' | 'cards', string>;
  animations: string;
  animationsNote: string;
  // Playback: trailers
  trailers: string;
  trailersNote: string;
  // Playback: the automatic pick (play/pick.ts) and the quality filters
  autoPick: string;
  /** Under the automatic pick's section. */
  autoPickNote: string;
  minQuality: string;
  minQualityNote: string;
  maxQuality: string;
  maxQualityNote: string;
  maxSize: string;
  maxSizeNote: string;
  anyQuality: string;
  noLimit: string;
  filters: string;
  addFilter: string;
  addFilterNote: string;
  editFilter: string;
  filterName: string;
  filterPattern: string;
  filterBad: string;
  filterOn: string;
  filterOff: string;
  turnOn: string;
  turnOff: string;
  deleteFilter: string;
  /** ARVIO's presets, in FILTER_PRESETS order. */
  presets: [string, string, string];
  // Home rows
  homeValue: string;
  homeValueOwn: string;
  addRow: string;
  yours: string;
  hideRow: string;
  showRow: string;
  hiddenRow: string;
  editRow: string;
  removeRow: string;
  removeRowAsk: string;
  resetOrder: string;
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
  preview: string;
  previewEmpty: string;
  previewFailed: string;
  listLink: string;
  listNote: string;
  listNoteWeb: string;
  linkBad: string;
  linkMdbHere: string;
  linkNotList: string;
  linkSite: string;
  linkGone: string;
  addRowGo: string;
  rowAdded: string;
  langNames: Record<RowLang, string>;
  // Add a source: the kind first
  kindName: Record<AddKind, string>;
  kindNote: Record<AddKind, string>;
  addGroups: Record<AddGroup, string>;
  appOnly: string;
  server: string;
  portal: string;
  playlist: string;
  addon: string;
  optional: string;
}

export const strings: Dict<SettingsStrings> = {
  en: {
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
    playOrderNote: 'Play tries them in this order, one at a time.',
    playEmpty: 'No sources yet',
    hideMissing: 'Hide unavailable titles',
    hideMissingNote: 'Removes from lists the films and series none of your sources has.',
    extras: 'Extras',
    extrasNote: 'They add subtitles or Home rows, not video.',
    tags: {
      channels: 'Channels',
      films: 'Films',
      series: 'Series',
      subtitles: 'Subtitles',
      builtin: 'Built-in',
      setup: 'Needs setup',
    },
    rowsOne: '1 Home row',
    rowsOther: '{n} Home rows',
    moving: 'Moving',
    holdHint: 'Hold a row to move it',
    holdHintTv: 'Hold OK to move',
    addedPlay: 'Added · {nth} in Play order',
    addedExtras: 'Added to Extras',
    nth: (n) => {
      const ten = n % 100 >= 11 && n % 100 <= 13;
      return `${n}${ten ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
    },
    orderOf: '{i} of {n}',
    orderBefore: '{nth} · before {name}',
    orderAfter: '{nth} · after {name}',
    orderHere: '{nth} · now',
    gives: 'Gives: {list}',
    setUp: 'Set up',
    setUpTitle: 'Set up {name}',
    setUpBody: 'Choose its options on its page, then paste the new link.',
    setUpBodyTv: 'Scan the code, choose its options, then send the new link.',
    setUpOpen: 'Open its page',
    setUpLink: 'New link',
    update: 'Update',
    updated: 'Updated: {name}',
    homeRows: 'Home rows',
    kinds: {
      xtream: 'Xtream panel',
      m3u: 'Playlist',
      stalker: 'Portal',
      jellyfin: 'Jellyfin server',
      stremio: 'Stremio add-on',
    },
    kindsShort: { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker', jellyfin: 'Jellyfin', stremio: 'Add-on' },
    rowSyncing: 'Updating…',
    rowFailed: 'Update failed',
    rowExpired: 'Subscription expired',
    rowNoGuide: 'No guide',
    rowExpires: 'Expires {date}',
    useLabel: 'Use {name}',
    use: 'Enabled',
    useOff: 'Not in use',
    syncing: 'Updating now…',
    syncedToday: 'Updated today at {time}',
    synced: 'Updated on {date}',
    syncFailed: 'Update failed: {why}',
    syncErrors: {
      auth: 'the sign-in was not accepted. Fix it in “Link and sign-in”.',
      expired: 'the account has expired.',
      unreachable: 'the server did not answer.',
      'not-a-source': 'the link no longer works. Fix it in “Link and sign-in”.',
      'blocked-here': 'this device cannot reach the server.',
      'app-only': 'this kind of source works only in the Android and iPhone apps.',
      other: 'something went wrong.',
    },
    expires: 'Expires on {date}',
    expired: 'Expired on {date}',
    connection: '1 stream at a time',
    connections: '{n} streams at a time',
    refresh: 'Update now',
    refreshPlaying: 'Stop the video to update',
    name: 'Name',
    renameTitle: 'Rename',
    editLink: 'Link and sign-in',
    guideSection: 'TV guide',
    guideFrom: { user: 'From your link', panel: 'From the provider', playlist: 'From the playlist' },
    guideCoverOne: '{n} of {total} channels',
    guideCoverOther: '{n} of {total} channels',
    guideCoverAll: 'all {total} channels',
    guideUntil: 'until {day}',
    guideNone: {
      playlist: 'This playlist has no guide',
      other: 'This source has no guide',
    },
    guideWho: { user: 'Your guide link', panel: 'The provider’s guide', playlist: 'The playlist’s guide' },
    guideWhy: {
      'not-found': 'nothing at that address',
      refused: 'the server refuses access',
      unreachable: 'the server cannot be reached',
      timeout: 'the server is too slow',
      blocked: 'this browser cannot reach it: use the app',
      format: 'not an XMLTV guide',
      empty: 'no programmes in it',
      unmatched: 'its channels are not this source’s',
      old: 'only past programmes',
    },
    guideKept: 'still showing the one from {date}',
    guideLink: 'Guide link',
    guideLinkValue: { user: 'Yours', own: 'Source’s', none: 'None' },
    guideDialog: 'Guide link (XMLTV)',
    guideDialogNote: 'Replaces the source’s guide',
    guideReset: 'Use the source’s guide',
    guideRemove: 'Remove link',
    guideBad: 'Type a link that starts with http:// or https://.',
    shift: 'Guide time',
    shiftNote: 'Moves the guide’s times when they are off.',
    shiftNone: 'None',
    channelsSection: 'Channels',
    groups: 'Groups',
    groupsOne: '1 group',
    groupsOther: '{n} groups',
    groupsHidden: ' · {h} hidden',
    moveUp: 'Move up',
    moveDown: 'Move down',
    moveTop: 'Move to top',
    removeSource: 'Remove source',
    removeTitle: 'Remove {name}?',
    removeBody: 'Its lists and sign-in are deleted from this device.',
    removeGo: 'Remove',
    removed: 'Source removed: {name}',
    gone: 'This source is no longer here.',
    save: 'Save',
    cancel: 'Cancel',
    addTitle: 'Add source',
    link: 'Link',
    editNote: 'Favourites and history stay',
    user: 'Username',
    pass: 'Password',
    mac: 'MAC address',
    needsNote: 'Sign-in needed',
    guideAdd: 'Add guide link',
    guide: 'Guide link (XMLTV)',
    guideEditNote: 'Type your guide link again, if any',
    addGo: 'Add',
    checking: 'Checking…',
    scopeLabel: 'Available to',
    scopeAll: 'All profiles',
    scopeMe: 'Only me',
    setup: {
      nameTitle: 'What should I call you?',
      nameTitleAdded: 'Who’s joining?',
      namePlaceholder: 'Your name',
      nameNeeded: 'Type a name.',
      avatarTitle: 'Pick your picture',
      listTitle: 'Add your first source',
      listTitleMore: 'Add one of your own',
      listBody: 'Playlists, panels, servers or add-ons',
      listShared: 'Already here: {names}',
      later: 'Later',
      next: 'Continue',
      start: 'Start watching',
      step: 'Step {n} of {of}',
    },
    playlistAsk: 'Is this link a list of channels?',
    playlistYes: 'Yes, a playlist',
    playlistNo: 'No, something else',
    added: 'Source added: {name}',
    saved: 'Source saved: {name}',
    errors: {
      empty: 'Type or paste a link first.',
      missing: 'Fill in every field to sign in.',
      auth: 'The sign-in was not accepted. Check it and try again.',
      expired: 'This account has expired. Renew it with your provider.',
      unreachable: 'The server did not answer. Check the link and your connection.',
      'not-a-source': 'This is not a link to a playlist, panel, portal, server or add-on.',
      'blocked-here': 'This server does not answer browsers. The MonkTV app connects to it directly.',
      'app-only':
        'Portals (Stalker) work only in the Android and iPhone apps: browsers and TVs cannot send what portals require.',
      other: 'Something went wrong. Try again.',
      notKind: {
        xtream: 'No Xtream panel answers at this address.',
        m3u: 'This link is not a playlist.',
        stalker: 'No portal answers at this address.',
        jellyfin: 'No Jellyfin server answers at this address.',
        stremio: 'This is not a Stremio add-on link.',
      },
    },
    groupsFilter: 'Find a group',
    channelsOne: '1 channel',
    channelsOther: '{n} channels',
    tagHidden: 'hidden',
    hide: 'Hide',
    show: 'Show',
    resetAll: 'Reset',
    resetAllTitle: 'Reset the groups of {name}?',
    resetAllBody: 'Their order and the hidden groups go back to the provider’s.',
    groupsEmpty: 'This source has no channel groups.',
    groupsNone: 'No group matches “{q}”.',
    groupsError: 'The channels of this source could not be read. Update it and try again.',
    autoplay: 'Next episode automatically',
    autoplayNote: 'When an episode ends, the next one starts. Off, you start it.',
    autoSkip: 'Skip intros automatically',
    autoSkipNote: 'Skips intros and recaps with no press. Off, the Skip button stays.',
    checkInUse: 'Warn if the account is busy',
    checkInUseNote: 'IPTV: if your account is already in use, asks you before opening.',
    languagesSection: 'Languages',
    audioNote: 'Videos start in this language, if they have it.',
    subtitlesNote: 'They turn on by themselves in this language, if there are any.',
    lookSection: 'Subtitle appearance',
    languageSection: 'Language',
    appLanguage: 'App language',
    audioLanguage: 'Audio language',
    subtitleLanguage: 'Subtitle language',
    secondSubtitleLanguage: 'Second subtitle language',
    secondSubtitleNote: 'Used when the first is missing.',
    secondNone: 'None',
    subtitleFilter: 'Only my languages',
    subtitleFilterNote: 'Shows only the subtitles in the languages you chose. If there are none, it shows them all.',
    subtitlesOff: 'Off',
    deviceLanguage: 'Device language',
    showAdult: 'Show adult content',
    showAdultNote: 'Adult titles show in the catalogue and in search.',
    showAdultPinNote: 'It turns off again at every start.',
    pinAdultNote: 'Asked before adult content shows.',
    pinSet: 'Set PIN',
    pinChange: 'Change PIN',
    pinRemove: 'Remove PIN',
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
      kidsNote: 'No adult content and no settings.',
      kidsInUse: 'Change it from another profile',
      pinNote: 'Asked before this profile opens.',
      remove: 'Remove profile',
      removeTitle: 'Remove {name}?',
      removeBody: 'Its history and Watchlist are deleted from this device.',
    },
    version: 'Version {v}',
    privacy: 'Your sources, sign-ins and links stay on this device.',
    catalogSection: 'Catalogue',
    tmdbKey: 'TMDB key',
    tmdbBuiltIn: 'Built-in',
    tmdbOwn: 'Yours',
    tmdbNone: 'None (Cinemeta)',
    tmdbNoteNoBundled: 'For posters in your language',
    clearKey: 'Use built-in key',
    keySaved: 'Key saved',
    keyCleared: 'Using the built-in key',
    keyRejected: 'TMDB did not accept this key. Check it and try again.',
    keyUnchecked: 'TMDB did not answer. Check your connection and try again.',
    credits: 'Credits',
    licences: 'Licences',
    licenceList: 'Allo typeface by Josh Puckett: SIL Open Font License 1.1 (OFL.txt ships with the app)',
    appearanceValue: '{theme} · {accent}',
    themeSection: 'Background',
    themes: { warm: 'Warm', indigo: 'Indigo', moss: 'Moss', graphite: 'Graphite' },
    modeSection: 'Mode',
    modes: { auto: 'Auto', dark: 'Night', light: 'Day' },
    oled: 'Pure black',
    oledNote: 'At night the background is pure black: best on OLED screens.',
    accentSection: 'Colour',
    accents: { vermilion: 'Vermilion', ochre: 'Ochre', pine: 'Pine', cobalt: 'Cobalt' },
    play: 'Play',
    motionSection: 'Motion',
    layoutSection: 'Layout',
    layouts: { monktv: 'MonkTV', cards: 'Cards' },
    animations: 'Animations',
    animationsNote: 'Off, screens change without movement.',
    trailers: 'Automatic trailers',
    trailersNote: 'On a title’s page and on the Cards Home, the trailer starts by itself, muted.',
    autoPick: 'When you press Play',
    autoPickNote: 'A source you pick yourself ignores these limits.',
    minQuality: 'Min quality',
    minQualityNote: 'Skips sources below this quality',
    maxQuality: 'Max quality',
    maxQualityNote: 'Skips sources above this quality',
    maxSize: 'Max file size',
    maxSizeNote: 'Skips larger files',
    anyQuality: 'Any',
    noLimit: 'No limit',
    filters: 'Hide sources',
    addFilter: 'Add filter',
    addFilterNote: 'Sources whose name matches disappear from the list.',
    editFilter: 'Filter',
    filterName: 'Name',
    filterPattern: 'Pattern (regex)',
    filterBad: 'Not a valid regex',
    filterOn: 'On',
    filterOff: 'Off',
    turnOn: 'Turn on',
    turnOff: 'Turn off',
    deleteFilter: 'Delete',
    presets: ['1080p and up', '1080p only', '720p and up'],
    homeValue: '{n} rows',
    homeValueOwn: '{n} rows · {k} yours',
    addRow: 'Add row',
    yours: 'Yours',
    hideRow: 'Hide from Home',
    showRow: 'Show on Home',
    hiddenRow: 'Hidden',
    editRow: 'Edit',
    removeRow: 'Remove',
    removeRowAsk: 'Remove “{name}” from Home?',
    resetOrder: 'Reset order',
    rowsNeedTmdb: 'Needs a TMDB key (About)',
    rowsMax: 'Up to {n} rows of your own',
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
    sortRated: 'Best rated',
    sortNewest: 'Newest',
    cards: 'Cards',
    posters: 'Posters',
    wide: 'Wide',
    rowName: 'Name',
    preview: 'Preview',
    previewEmpty: 'Nothing matches these choices.',
    previewFailed: 'The preview did not load. Check the connection.',
    listLink: 'Link',
    listNote: 'TMDB or MDBList link',
    listNoteWeb: 'TMDB link (MDBList in the apps)',
    linkBad: 'This is not a TMDB or MDBList link.',
    linkMdbHere:
      'MDBList lists work in the Android, Android TV, iPhone and iPad apps: mdblist.com does not let browsers or Samsung and LG TVs read them.',
    linkNotList: 'This {site} page is not a list.',
    linkSite: 'MonkTV cannot read {site} lists. Paste a TMDB or MDBList link instead.',
    linkGone: 'Nothing was found at this link, or the list is private.',
    addRowGo: 'Add row',
    rowAdded: 'Row added: {name}',
    langNames: {
      it: 'Italian',
      en: 'English',
      es: 'Spanish',
      fr: 'French',
      de: 'German',
      ja: 'Japanese',
      ko: 'Korean',
      hi: 'Hindi',
      zh: 'Chinese',
      pt: 'Portuguese',
      tr: 'Turkish',
    },
    kindName: {
      xtream: 'Xtream panel',
      m3u: 'M3U playlist',
      stalker: 'Stalker portal',
      jellyfin: 'Jellyfin server',
      stremio: 'Stremio add-on',
      link: 'Paste any link',
    },
    kindNote: {
      xtream: 'Server, username and password',
      m3u: '.m3u link',
      stalker: 'Portal and MAC address',
      jellyfin: 'Server and account',
      stremio: 'manifest.json link',
      link: 'Detects the kind',
    },
    addGroups: { iptv: 'IPTV', server: 'Media server', addons: 'Add-ons' },
    appOnly: 'Android and iOS only',
    server: 'Server address',
    portal: 'Portal address',
    playlist: 'Playlist link',
    addon: 'Add-on link',
    optional: '{label} (optional)',
  },
  it: {
    title: 'Opzioni',
    sections: {
      sources: 'Fonti',
      home: 'Home',
      playback: 'Riproduzione',
      tracks: 'Audio e sottotitoli',
      appearance: 'Aspetto',
      adult: 'Contenuti per adulti',
      profiles: 'Profili',
      about: 'Info',
    },
    sourcesNone: 'Nessuna',
    sourcesCheck: '{n} da controllare',
    adultHidden: 'Nascosti',
    adultShown: 'Visibili',
    add: 'Aggiungi fonte',
    playOrder: 'Ordine di riproduzione',
    playOrderNote: 'Riproduci le prova in quest’ordine, una alla volta.',
    playEmpty: 'Ancora nessuna fonte',
    hideMissing: 'Nascondi titoli non disponibili',
    hideMissingNote: 'Toglie dalle liste i film e le serie che nessuna tua fonte ha.',
    extras: 'Extra',
    extrasNote: 'Aggiungono sottotitoli o righe della Home, non video.',
    tags: {
      channels: 'Canali',
      films: 'Film',
      series: 'Serie',
      subtitles: 'Sottotitoli',
      builtin: 'Integrato',
      setup: 'Da configurare',
    },
    rowsOne: '1 riga Home',
    rowsOther: '{n} righe Home',
    moving: 'In spostamento',
    holdHint: 'Tieni premuta una riga per spostarla',
    holdHintTv: 'Tieni premuto OK per spostare',
    addedPlay: 'Aggiunto · {nth} nell’ordine',
    addedExtras: 'Aggiunto agli Extra',
    nth: (n) => `${n}°`,
    orderOf: '{i} di {n}',
    orderBefore: '{nth} · prima di {name}',
    orderAfter: '{nth} · dopo {name}',
    orderHere: '{nth} · ora',
    gives: 'Offre: {list}',
    setUp: 'Configura',
    setUpTitle: 'Configura {name}',
    setUpBody: 'Scegli le opzioni nella sua pagina, poi incolla il nuovo link.',
    setUpBodyTv: 'Inquadra il codice, scegli le opzioni, poi invia il nuovo link.',
    setUpOpen: 'Apri la pagina',
    setUpLink: 'Nuovo link',
    update: 'Aggiorna',
    updated: 'Aggiornato: {name}',
    homeRows: 'Righe Home',
    kinds: {
      xtream: 'Pannello Xtream',
      m3u: 'Playlist',
      stalker: 'Portale',
      jellyfin: 'Server Jellyfin',
      stremio: 'Add-on Stremio',
    },
    kindsShort: { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker', jellyfin: 'Jellyfin', stremio: 'Add-on' },
    rowSyncing: 'Aggiornamento…',
    rowFailed: 'Aggiornamento non riuscito',
    rowExpired: 'Abbonamento scaduto',
    rowNoGuide: 'Senza guida',
    rowExpires: 'Scade il {date}',
    useLabel: 'Usa {name}',
    use: 'Attiva',
    useOff: 'Non in uso',
    syncing: 'Aggiornamento in corso…',
    syncedToday: 'Aggiornata oggi alle {time}',
    synced: 'Aggiornata il {date}',
    syncFailed: 'Aggiornamento non riuscito: {why}',
    syncErrors: {
      auth: 'l’accesso non è stato accettato. Correggilo in «Link e accesso».',
      expired: 'l’abbonamento è scaduto.',
      unreachable: 'il server non ha risposto.',
      'not-a-source': 'il link non funziona più. Correggilo in «Link e accesso».',
      'blocked-here': 'questo dispositivo non raggiunge il server.',
      'app-only': 'questo tipo di fonte funziona solo nelle app per Android e iPhone.',
      other: 'qualcosa è andato storto.',
    },
    expires: 'Scade il {date}',
    expired: 'Scaduto il {date}',
    connection: '1 stream alla volta',
    connections: '{n} stream alla volta',
    refresh: 'Aggiorna ora',
    refreshPlaying: 'Ferma il video per aggiornare',
    name: 'Nome',
    renameTitle: 'Rinomina',
    editLink: 'Link e accesso',
    guideSection: 'Guida TV',
    guideFrom: { user: 'Dal tuo link', panel: 'Presa dal pannello', playlist: 'Presa dalla playlist' },
    guideCoverOne: '{n} canale su {total}',
    guideCoverOther: '{n} canali su {total}',
    guideCoverAll: 'tutti i {total} canali',
    guideUntil: 'fino a {day}',
    guideNone: {
      playlist: 'Questa playlist non ha la guida',
      other: 'Questa fonte non ha la guida',
    },
    guideWho: { user: 'Il tuo link della guida', panel: 'La guida del pannello', playlist: 'La guida della playlist' },
    guideWhy: {
      'not-found': 'a quell’indirizzo non c’è niente',
      refused: 'il server nega l’accesso',
      unreachable: 'il server non è raggiungibile',
      timeout: 'il server è troppo lento',
      blocked: 'questo browser non può raggiungerla: usa l’app',
      format: 'non è una guida XMLTV',
      empty: 'senza programmi',
      unmatched: 'i suoi canali non sono quelli di questa fonte',
      old: 'solo programmi già passati',
    },
    guideKept: 'resta quella del {date}',
    guideLink: 'Link guida',
    guideLinkValue: { user: 'Il tuo', own: 'Della fonte', none: 'Nessuno' },
    guideDialog: 'Link guida (XMLTV)',
    guideDialogNote: 'Sostituisce la guida della fonte',
    guideReset: 'Usa la guida della fonte',
    guideRemove: 'Rimuovi link',
    guideBad: 'Il link deve iniziare con http:// o https://',
    shift: 'Orario guida',
    shiftNote: 'Sposta gli orari della guida, se sono sfasati.',
    shiftNone: 'Nessuno',
    channelsSection: 'Canali',
    groups: 'Gruppi',
    groupsOne: '1 gruppo',
    groupsOther: '{n} gruppi',
    groupsHidden: ' · {h} nascosti',
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
    moveTop: 'Sposta in cima',
    removeSource: 'Rimuovi fonte',
    removeTitle: 'Rimuovere {name}?',
    removeBody: 'Liste e dati di accesso vengono cancellati da questo dispositivo.',
    removeGo: 'Rimuovi',
    removed: 'Fonte rimossa: {name}',
    gone: 'Questa fonte non c’è più.',
    save: 'Salva',
    cancel: 'Annulla',
    addTitle: 'Aggiungi fonte',
    link: 'Link',
    editNote: 'Preferiti e cronologia restano',
    user: 'Nome utente',
    pass: 'Password',
    mac: 'Indirizzo MAC',
    needsNote: 'Serve l’accesso',
    guideAdd: 'Aggiungi link guida',
    guide: 'Link guida (XMLTV)',
    guideEditNote: 'Riscrivi il tuo link guida, se c’era',
    addGo: 'Aggiungi',
    checking: 'Controllo…',
    scopeLabel: 'Disponibile per',
    scopeAll: 'Tutti i profili',
    scopeMe: 'Solo io',
    setup: {
      nameTitle: 'Come ti chiamo?',
      nameTitleAdded: 'Chi si aggiunge?',
      namePlaceholder: 'Il tuo nome',
      nameNeeded: 'Scrivi un nome.',
      avatarTitle: 'Scegli la tua immagine',
      listTitle: 'Aggiungi la prima fonte',
      listTitleMore: 'Aggiungine una tua',
      listBody: 'Playlist, pannelli, server o add-on',
      listShared: 'Già qui: {names}',
      later: 'Più tardi',
      next: 'Continua',
      start: 'Inizia a guardare',
      step: 'Passo {n} di {of}',
    },
    playlistAsk: 'Questo link è un elenco di canali?',
    playlistYes: 'Sì, è una playlist',
    playlistNo: 'No, è altro',
    added: 'Fonte aggiunta: {name}',
    saved: 'Fonte salvata: {name}',
    errors: {
      empty: 'Scrivi o incolla prima un link.',
      missing: 'Compila tutti i campi per accedere.',
      auth: 'L’accesso non è stato accettato. Controlla i dati e riprova.',
      expired: 'Questo abbonamento è scaduto. Rinnovalo con il tuo fornitore.',
      unreachable: 'Il server non ha risposto. Controlla il link e la connessione.',
      'not-a-source': 'Questo non è il link di una playlist, un pannello, un portale, un server o un add-on.',
      'blocked-here': 'Questo server non risponde ai browser. L’app MonkTV si collega direttamente.',
      'app-only':
        'I portali (Stalker) funzionano solo nelle app per Android e iPhone: browser e TV non possono inviare ciò che i portali richiedono.',
      other: 'Qualcosa è andato storto. Riprova.',
      notKind: {
        xtream: 'A questo indirizzo non risponde nessun pannello Xtream.',
        m3u: 'Questo link non è una playlist.',
        stalker: 'A questo indirizzo non risponde nessun portale.',
        jellyfin: 'A questo indirizzo non risponde nessun server Jellyfin.',
        stremio: 'Questo non è il link di un add-on Stremio.',
      },
    },
    groupsFilter: 'Cerca un gruppo',
    channelsOne: '1 canale',
    channelsOther: '{n} canali',
    tagHidden: 'nascosto',
    hide: 'Nascondi',
    show: 'Mostra',
    resetAll: 'Ripristina',
    resetAllTitle: 'Ripristinare i gruppi di {name}?',
    resetAllBody: 'Ordine e gruppi nascosti tornano come li dà il provider.',
    groupsEmpty: 'Questa fonte non ha gruppi di canali.',
    groupsNone: 'Nessun gruppo corrisponde a «{q}».',
    groupsError: 'Impossibile leggere i canali di questa fonte. Aggiornala e riprova.',
    autoplay: 'Prossimo episodio in automatico',
    autoplayNote: 'A fine episodio parte da solo. Spento, lo avvii tu.',
    autoSkip: 'Salta sigle in automatico',
    autoSkipNote: 'Salta sigle e riassunti senza premere. Spento, resta il pulsante Salta.',
    checkInUse: 'Avvisa se l’account è occupato',
    checkInUseNote: 'IPTV: se il tuo account è già in uso, te lo chiede prima di aprire.',
    languagesSection: 'Lingue',
    audioNote: 'I video partono in questa lingua, se c’è.',
    subtitlesNote: 'Si accendono da soli in questa lingua, se ci sono.',
    lookSection: 'Aspetto dei sottotitoli',
    languageSection: 'Lingua',
    appLanguage: 'Lingua dell’app',
    audioLanguage: 'Lingua audio',
    subtitleLanguage: 'Lingua sottotitoli',
    secondSubtitleLanguage: 'Seconda lingua sottotitoli',
    secondSubtitleNote: 'Usata se manca la prima.',
    secondNone: 'Nessuna',
    subtitleFilter: 'Solo le mie lingue',
    subtitleFilterNote: 'Mostra solo i sottotitoli nelle lingue scelte. Se non ce ne sono, li mostra tutti.',
    subtitlesOff: 'Disattivati',
    deviceLanguage: 'Lingua del dispositivo',
    showAdult: 'Mostra contenuti per adulti',
    showAdultNote: 'Compaiono nel catalogo e nella ricerca.',
    showAdultPinNote: 'Si rispegne a ogni avvio.',
    pinAdultNote: 'Chiesto prima di mostrare i contenuti per adulti.',
    pinSet: 'Imposta PIN',
    pinChange: 'Cambia PIN',
    pinRemove: 'Rimuovi PIN',
    pinEnter: 'Inserisci il PIN',
    pinNew: 'Nuovo PIN (4-8 cifre)',
    pinSaved: 'PIN salvato',
    pinRemoved: 'PIN rimosso',
    profiles: {
      switchTo: 'Cambia profilo',
      add: 'Aggiungi profilo',
      inUse: 'In uso',
      name: 'Nome',
      avatar: 'Avatar',
      kids: 'Profilo bambini',
      kidsNote: 'Niente contenuti per adulti e niente impostazioni.',
      kidsInUse: 'Si cambia da un altro profilo',
      pinNote: 'Chiesto prima di aprire questo profilo.',
      remove: 'Rimuovi profilo',
      removeTitle: 'Rimuovere {name}?',
      removeBody: 'Cronologia e lista Da guardare vengono cancellate da questo dispositivo.',
    },
    version: 'Versione {v}',
    privacy: 'Fonti, dati di accesso e link restano su questo dispositivo.',
    catalogSection: 'Catalogo',
    tmdbKey: 'Chiave TMDB',
    tmdbBuiltIn: 'Inclusa',
    tmdbOwn: 'Personale',
    tmdbNone: 'Nessuna (Cinemeta)',
    tmdbNoteNoBundled: 'Per locandine nella tua lingua',
    clearKey: 'Usa la chiave inclusa',
    keySaved: 'Chiave salvata',
    keyCleared: 'Ora si usa la chiave inclusa',
    keyRejected: 'TMDB non ha accettato questa chiave. Controllala e riprova.',
    keyUnchecked: 'TMDB non ha risposto. Controlla la connessione e riprova.',
    credits: 'Crediti',
    licences: 'Licenze',
    licenceList: 'Carattere Allo di Josh Puckett: SIL Open Font License 1.1 (OFL.txt è incluso nell’app)',
    appearanceValue: '{theme} · {accent}',
    themeSection: 'Sfondo',
    themes: { warm: 'Caldo', indigo: 'Indaco', moss: 'Muschio', graphite: 'Grafite' },
    modeSection: 'Modalità',
    modes: { auto: 'Auto', dark: 'Notte', light: 'Giorno' },
    oled: 'Nero assoluto',
    oledNote: 'Di notte lo sfondo è nero puro: meglio sugli schermi OLED.',
    accentSection: 'Colore',
    accents: { vermilion: 'Vermiglio', ochre: 'Ocra', pine: 'Pino', cobalt: 'Cobalto' },
    play: 'Riproduci',
    motionSection: 'Movimento',
    layoutSection: 'Layout',
    layouts: { monktv: 'MonkTV', cards: 'Schede' },
    animations: 'Animazioni',
    animationsNote: 'Spente, le schermate cambiano senza movimento.',
    trailers: 'Trailer automatici',
    trailersNote: 'Nella pagina di un titolo e nella Home a schede il trailer parte da solo, senza audio.',
    autoPick: 'Quando premi Riproduci',
    autoPickNote: 'Una fonte che scegli tu a mano ignora questi limiti.',
    minQuality: 'Qualità minima',
    minQualityNote: 'Salta le fonti sotto questa qualità',
    maxQuality: 'Qualità massima',
    maxQualityNote: 'Salta le fonti sopra questa qualità',
    maxSize: 'Dimensione massima',
    maxSizeNote: 'Salta i file più pesanti',
    anyQuality: 'Qualsiasi',
    noLimit: 'Nessun limite',
    filters: 'Nascondi fonti',
    addFilter: 'Aggiungi filtro',
    addFilterNote: 'Le fonti il cui nome corrisponde spariscono dall’elenco.',
    editFilter: 'Filtro',
    filterName: 'Nome',
    filterPattern: 'Schema (regex)',
    filterBad: 'Regex non valida',
    filterOn: 'Attivo',
    filterOff: 'Spento',
    turnOn: 'Attiva',
    turnOff: 'Disattiva',
    deleteFilter: 'Elimina',
    presets: ['1080p e oltre', 'Solo 1080p', '720p e oltre'],
    homeValue: '{n} righe',
    homeValueOwn: '{n} righe · {k} tue',
    addRow: 'Aggiungi riga',
    yours: 'Tua',
    hideRow: 'Nascondi dalla Home',
    showRow: 'Mostra nella Home',
    hiddenRow: 'Nascosta',
    editRow: 'Modifica',
    removeRow: 'Rimuovi',
    removeRowAsk: 'Rimuovere «{name}» dalla Home?',
    resetOrder: 'Ripristina ordine',
    rowsNeedTmdb: 'Serve una chiave TMDB (Info)',
    rowsMax: 'Massimo {n} righe tue',
    newRow: 'Nuova riga',
    editRowTitle: 'Modifica riga',
    rowFilters: 'Filtri',
    rowLink: 'Incolla un link',
    rowType: 'Tipo',
    movies: 'Film',
    series: 'Serie',
    genre: 'Genere',
    years: 'Anni',
    language: 'Lingua originale',
    service: 'Servizio di streaming',
    order: 'Ordine',
    any: 'Qualsiasi',
    decade: 'Anni {d}',
    before1980: 'Prima del 1980',
    sortPopular: 'Più popolari',
    sortRated: 'Più votati',
    sortNewest: 'Più recenti',
    cards: 'Schede',
    posters: 'Locandine',
    wide: 'Orizzontali',
    rowName: 'Nome',
    preview: 'Anteprima',
    previewEmpty: 'Nessun titolo con queste scelte.',
    previewFailed: 'L’anteprima non si è caricata. Controlla la connessione.',
    listLink: 'Link',
    listNote: 'Link TMDB o MDBList',
    listNoteWeb: 'Link TMDB (MDBList nelle app)',
    linkBad: 'Questo non è un link di TMDB o MDBList.',
    linkMdbHere:
      'Le liste MDBList funzionano nelle app Android, Android TV, iPhone e iPad: mdblist.com non le fa leggere ai browser né ai TV Samsung e LG.',
    linkNotList: 'Questa pagina di {site} non è una lista.',
    linkSite: 'MonkTV non può leggere le liste di {site}. Incolla invece un link di TMDB o MDBList.',
    linkGone: 'Non c’è niente a questo link, oppure la lista è privata.',
    addRowGo: 'Aggiungi riga',
    rowAdded: 'Riga aggiunta: {name}',
    langNames: {
      it: 'italiano',
      en: 'inglese',
      es: 'spagnolo',
      fr: 'francese',
      de: 'tedesco',
      ja: 'giapponese',
      ko: 'coreano',
      hi: 'hindi',
      zh: 'cinese',
      pt: 'portoghese',
      tr: 'turco',
    },
    kindName: {
      xtream: 'Pannello Xtream',
      m3u: 'Playlist M3U',
      stalker: 'Portale Stalker',
      jellyfin: 'Server Jellyfin',
      stremio: 'Add-on Stremio',
      link: 'Incolla un link qualsiasi',
    },
    kindNote: {
      xtream: 'Server, nome utente e password',
      m3u: 'Link .m3u',
      stalker: 'Portale e indirizzo MAC',
      jellyfin: 'Server e account',
      stremio: 'Link manifest.json',
      link: 'Riconosce il tipo da solo',
    },
    addGroups: { iptv: 'IPTV', server: 'Server multimediale', addons: 'Add-on' },
    appOnly: 'Solo Android e iOS',
    server: 'Indirizzo del server',
    portal: 'Indirizzo del portale',
    playlist: 'Link della playlist',
    addon: 'Link dell’add-on',
    optional: '{label} (facoltativo)',
  },
};
