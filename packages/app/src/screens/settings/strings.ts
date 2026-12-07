import type { Dict } from '../../i18n';
import type { GuideError, SourceKind } from '@monktv/sources';
import type { SyncFailure } from '../../state/sources';
import type { AddErrorKey, AddGroup, AddKind, MediaLang } from './model';
import type { GroundId, PigmentId } from '../../ui/theme';

export type CategoryId = 'sources' | 'home' | 'playback' | 'languages' | 'appearance' | 'adult' | 'profiles' | 'about';

/** Settings › Profiles. `removeTitle` takes {name}. */
export interface ProfilesStrings {
  note: string;
  switchTo: string;
  add: string;
  inUse: string;
  name: string;
  avatar: string;
  kids: string;
  kidsNote: string;
  kidsInUse: string;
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
  playOrderNote: string;
  playEmpty: string;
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
  updateNote: string;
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
  /** What a guide is, for whoever does not know the word: one line under the status. */
  guideAbout: string;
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
  linkNote: string;
  editNote: string;
  user: string;
  pass: string;
  mac: string;
  needsNote: string;
  /** The form says the source's own guide comes by itself, and offers a link of the user's as an extra. */
  guideAuto: string;
  guideAdd: string;
  guide: string;
  guideNote: string;
  guideEditNote: string;
  addGo: string;
  checking: string;
  scopeLabel: string;
  scopeAll: string;
  scopeMe: string;
  scopeAllNote: string;
  scopeMeNote: string;
  /** A source's line: who sees it. */
  scopeGlobal: string;
  scopePersonal: string;
  setup: {
    sourcesTitle: string;
    sourcesBody: string;
    doneTitle: string;
    doneBody: string;
    next: string;
    skip: string;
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
  // Languages
  /** Languages: three sections (the app, audio, subtitles), one choice each. */
  appSection: string;
  appLanguage: string;
  appLanguageNote: string;
  languageLine: string;
  preferredLanguage: string;
  audio: string;
  audioNote: string;
  subtitles: string;
  subtitlesNote: string;
  subtitlesOff: string;
  deviceLanguage: string;
  langs: Record<MediaLang, string>;
  // Adult content
  showAdult: string;
  showAdultNote: string;
  showAdultNotePin: string;
  pin: string;
  pinSet: string;
  pinNote: string;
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
  tmdbNote: string;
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
  minQuality: string;
  minQualityNote: string;
  maxQuality: string;
  maxQualityNote: string;
  maxSize: string;
  maxSizeNote: string;
  anyQuality: string;
  noLimit: string;
  filters: string;
  filtersNote: string;
  addFilter: string;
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
  rowsNote: string;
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
  chooseKind: string;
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
      sources: 'Sources & add-ons',
      home: 'Home',
      playback: 'Playback',
      languages: 'Languages',
      appearance: 'Appearance',
      adult: 'Adult content',
      profiles: 'Profiles',
      about: 'About',
    },
    sourcesNone: 'None',
    sourcesCheck: '{n} to check',
    adultHidden: 'Hidden',
    adultShown: 'Shown',
    add: 'Add a source or add-on',
    playOrder: 'Play order',
    playOrderNote: 'Play tries these from the top, one at a time. Live TV lists channels in this order too.',
    playEmpty:
      'Nothing to play from yet. Add a panel, a playlist, a server or an add-on with videos. Posters and lists work without one.',
    extras: 'Extras',
    extrasNote: 'Subtitles and Home rows. They never play video.',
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
    setUpBody: 'Open its page, choose its options, then paste the link it gives here.',
    setUpBodyTv: 'Scan the code with your phone, choose its options, then send the link it gives here.',
    setUpOpen: 'Open its page',
    setUpLink: 'New link',
    update: 'Update',
    updateNote: 'Reads the add-on again: its videos, subtitles and rows.',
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
    use: 'Use this source',
    useOff: 'Off: Play, Live TV and Search skip it.',
    syncing: 'Updating now…',
    syncedToday: 'Updated today at {time}',
    synced: 'Updated on {date}',
    syncFailed: 'Update failed: {why}',
    syncErrors: {
      auth: 'the sign-in was not accepted. Fix it with “Change link or sign-in”.',
      expired: 'the account has expired.',
      unreachable: 'the server did not answer.',
      'not-a-source': 'the link no longer works. Fix it with “Change link or sign-in”.',
      'blocked-here': 'this device cannot reach the server.',
      'app-only': 'this kind of source works only in the Android and iPhone apps.',
      other: 'something went wrong.',
    },
    expires: 'Expires on {date}',
    expired: 'Expired on {date}',
    connection: '1 stream at a time',
    connections: '{n} streams at a time',
    refresh: 'Update now',
    refreshPlaying: 'Stop the video first: sources update only while nothing plays.',
    name: 'Name',
    renameTitle: 'Rename the source',
    editLink: 'Change link or sign-in',
    guideSection: 'TV guide',
    guideAbout:
      'The guide shows what is on each channel. The source usually gives it; add a link (XMLTV) only if it is missing or wrong.',
    guideFrom: { user: 'From your link', panel: 'From the provider', playlist: 'From the playlist' },
    guideCoverOne: '{n} of {total} channels',
    guideCoverOther: '{n} of {total} channels',
    guideCoverAll: 'all {total} channels',
    guideUntil: 'until {day}',
    guideNone: {
      playlist: 'This playlist has no guide: add a link if you want to see what is on.',
      other: 'This source has no guide: add a link if you want to see what is on.',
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
    guideLinkValue: { user: 'Yours', own: 'The source’s', none: 'None' },
    guideDialog: 'Guide link (XMLTV)',
    guideDialogNote: 'Used instead of the source’s own guide. It stays on this device.',
    guideReset: 'Use the source’s guide',
    guideRemove: 'Remove your link',
    guideBad: 'Type a link that starts with http:// or https://.',
    shift: 'Guide time',
    shiftNote: 'Moves every programme of this source’s guide. Use it when the guide is early or late.',
    shiftNone: 'None',
    channelsSection: 'Channels',
    groups: 'Channel groups',
    groupsOne: '1 group',
    groupsOther: '{n} groups',
    groupsHidden: ' · {h} hidden',
    moveUp: 'Move up',
    moveDown: 'Move down',
    moveTop: 'Move to the top',
    removeSource: 'Remove the source',
    removeTitle: 'Remove {name}?',
    removeBody: 'Its lists and sign-in details are deleted from this device.',
    removeGo: 'Remove',
    removed: 'Source removed: {name}',
    gone: 'This source is no longer here.',
    save: 'Save',
    cancel: 'Cancel',
    addTitle: 'Add a source or add-on',
    link: 'Link',
    linkNote: 'An M3U playlist, an Xtream panel, a portal, a Jellyfin server or a Stremio add-on.',
    editNote: 'The new link replaces the current one. Favourites, history and groups stay.',
    user: 'Username',
    pass: 'Password',
    mac: 'MAC address',
    needsNote: 'This source needs a sign-in.',
    guideAuto: 'The TV guide comes from the source by itself.',
    guideAdd: 'I have a guide link',
    guide: 'Guide link (optional)',
    guideNote: 'An XMLTV link, only if the source has no guide or a wrong one. It stays on this device.',
    guideEditNote: 'If you used a guide link of your own, type it again.',
    addGo: 'Add',
    checking: 'Checking the link…',
    scopeLabel: 'Available to',
    scopeAll: 'All profiles',
    scopeMe: 'Only me',
    scopeAllNote: 'Every profile on this device can use it.',
    scopeMeNote: 'Only this profile sees it.',
    scopeGlobal: 'All profiles',
    scopePersonal: 'Only {name}',
    setup: {
      sourcesTitle: 'Add your sources',
      sourcesBody: 'Playlists, panels, servers or add-ons. Share one with every profile, or keep it for you.',
      doneTitle: 'All set',
      doneBody: 'Enjoy MonkTV.',
      next: 'Continue',
      skip: 'Skip for now',
      start: 'Start watching',
      step: 'Step {n} of {of}',
    },
    playlistAsk:
      'Is this link a playlist (a list of channels)? If it is a single video, opening it would use a connection of your account.',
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
      'blocked-here':
        'Your provider’s server does not let browsers connect (or is not answering). The MonkTV app connects to it directly.',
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
    autoplay: 'Play the next episode',
    autoplayNote: 'When an episode ends, the next one starts after 10 seconds.',
    autoSkip: 'Skip intros and recaps',
    autoSkipNote: 'Without asking, when their times are known.',
    checkInUse: 'Check the account first',
    checkInUseNote: 'IPTV panels: when the account seems to use all its streams, ask before opening another.',
    appSection: 'App',
    appLanguage: 'App language',
    appLanguageNote: 'Menus, buttons and messages.',
    languageLine: 'Language',
    preferredLanguage: 'Preferred language',
    audio: 'Audio',
    audioNote: 'The track picked when a video has more than one.',
    subtitles: 'Subtitles',
    subtitlesNote: 'Turned on by themselves when a video has them in this language.',
    subtitlesOff: 'Off',
    deviceLanguage: 'Device language',
    langs: { en: 'English', it: 'Italian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' },
    showAdult: 'Show adult content',
    showAdultNote: 'Adult channels, groups and add-ons stay hidden while this is off.',
    showAdultNotePin: 'Needs the PIN to turn on. Off again whenever the app starts.',
    pin: 'PIN',
    pinSet: 'Set a PIN',
    pinNote: 'Then adult content shows only after the PIN is typed.',
    pinChange: 'Change the PIN',
    pinRemove: 'Remove the PIN',
    pinEnter: 'Type the PIN',
    pinNew: 'Choose a PIN (4 to 8 digits)',
    pinSaved: 'PIN saved',
    pinRemoved: 'PIN removed',
    profiles: {
      note: 'Each profile has its own Continue watching, watched titles and Watchlist. Sources and settings are shared by the whole device.',
      switchTo: 'Switch profile',
      add: 'Add a profile',
      inUse: 'In use',
      name: 'Name',
      avatar: 'Avatar',
      kids: 'Kids profile',
      kidsNote: 'No adult content; Settings shows only Switch profile.',
      kidsInUse: 'Switch to another profile to change this one.',
      pinNote: 'Asked before this profile opens.',
      remove: 'Remove this profile',
      removeTitle: 'Remove {name}?',
      removeBody: 'Its Continue watching, watched titles and Watchlist are deleted from this device.',
    },
    version: 'Version {v}',
    privacy: 'Your sources, sign-ins and links stay on this device.',
    catalogSection: 'Catalogue',
    tmdbKey: 'Personal TMDB key',
    tmdbBuiltIn: 'Built-in',
    tmdbOwn: 'Yours',
    tmdbNone: 'None (Cinemeta)',
    tmdbNote: 'Optional. Leave it empty to use the built-in key. It stays on this device.',
    tmdbNoteNoBundled: 'Add a key for posters and details in your language. It stays on this device.',
    clearKey: 'Use the built-in key',
    keySaved: 'Key saved',
    keyCleared: 'Using the built-in key',
    keyRejected: 'TMDB did not accept this key. Check it and try again.',
    keyUnchecked: 'TMDB did not answer. Check your connection and try again.',
    credits: 'Credits',
    licences: 'Licences',
    licenceList:
      'Allo typeface by Josh Puckett: SIL Open Font License 1.1 (OFL.txt ships with the app)\nFluent Emoji (avatars) by Microsoft: MIT License',
    appearanceValue: '{theme} · {accent}',
    themeSection: 'Ground',
    themes: { warm: 'Warm', indigo: 'Indigo', moss: 'Moss', graphite: 'Graphite' },
    modeSection: 'Mode',
    modes: { auto: 'Auto', dark: 'Night', light: 'Day' },
    oled: 'Pure black',
    oledNote: 'Night on true black, for OLED screens',
    accentSection: 'Pigment',
    accents: { vermilion: 'Vermilion', ochre: 'Ochre', pine: 'Pine', cobalt: 'Cobalt' },
    play: 'Play',
    motionSection: 'Motion',
    layoutSection: 'Layout',
    layouts: { monktv: 'MonkTV', cards: 'Cards' },
    animations: 'Animations',
    animationsNote: 'Turn them off if the TV is slow',
    trailers: 'Trailers on title pages',
    trailersNote: 'Plays the YouTube trailer without sound after a moment.',
    autoPick: 'Automatic pick',
    minQuality: 'Lowest quality',
    minQualityNote: 'Play skips lower or unknown qualities when it picks a source by itself.',
    maxQuality: 'Highest quality',
    maxQualityNote: 'Play skips higher or unknown qualities when it picks a source by itself.',
    maxSize: 'Largest file',
    maxSizeNote: 'Play skips larger files, or files of unknown size, when it picks a source by itself.',
    anyQuality: 'Any',
    noLimit: 'No limit',
    filters: 'Quality filters',
    filtersNote: 'Sources whose name or details match an active filter are hidden on this device.',
    addFilter: 'Add filter',
    editFilter: 'Filter',
    filterName: 'Name',
    filterPattern: 'Pattern (regular expression)',
    filterBad: 'This is not a valid regular expression.',
    filterOn: 'On',
    filterOff: 'Off',
    turnOn: 'Turn on',
    turnOff: 'Turn off',
    deleteFilter: 'Delete',
    presets: ['1080p and up', '1080p only', '720p and up'],
    homeValue: '{n} rows',
    homeValueOwn: '{n} rows · {k} yours',
    rowsNote:
      'Rows show on Home in this order. Choose one to move or hide it; your own rows can also be edited or removed.',
    addRow: 'Add a row',
    yours: 'Yours',
    hideRow: 'Hide from Home',
    showRow: 'Show on Home',
    hiddenRow: 'Hidden',
    editRow: 'Edit',
    removeRow: 'Remove',
    removeRowAsk: 'Remove “{name}” from Home?',
    resetOrder: 'Reset the order',
    rowsNeedTmdb: 'Rows of your own come from TMDB: add your own TMDB key in About › Personal TMDB key.',
    rowsMax: 'You can have up to {n} rows of your own.',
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
    listNote:
      'A TMDB list, collection, person, studio, network, keyword or genre (themoviedb.org/…), or an MDBList list (mdblist.com/lists/…).',
    listNoteWeb:
      'A TMDB list, collection, person, studio, network, keyword or genre (themoviedb.org/…). MDBList lists work in the Android, Android TV, iPhone and iPad apps.',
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
    chooseKind: 'What do you want to add?',
    kindName: {
      xtream: 'Xtream panel',
      m3u: 'M3U playlist',
      stalker: 'Stalker portal',
      jellyfin: 'Jellyfin server',
      stremio: 'Stremio add-on',
      link: 'Paste any link',
    },
    kindNote: {
      xtream: 'Server address, username and password',
      m3u: 'A link to a playlist (.m3u)',
      stalker: 'Portal address and MAC address',
      jellyfin: 'Your server and your Jellyfin account',
      stremio: 'The add-on’s link (manifest.json)',
      link: 'MonkTV works out what it is',
    },
    addGroups: { iptv: 'IPTV', server: 'Media server', addons: 'Add-ons' },
    appOnly: 'Android and iOS apps only',
    server: 'Server address',
    portal: 'Portal address',
    playlist: 'Playlist link',
    addon: 'Add-on link',
    optional: '{label} (optional)',
  },
  it: {
    title: 'Opzioni',
    sections: {
      sources: 'Fonti e add-on',
      home: 'Home',
      playback: 'Riproduzione',
      languages: 'Lingue',
      appearance: 'Aspetto',
      adult: 'Contenuti per adulti',
      profiles: 'Profili',
      about: 'Informazioni',
    },
    sourcesNone: 'Nessuna',
    sourcesCheck: '{n} da controllare',
    adultHidden: 'Nascosti',
    adultShown: 'Visibili',
    add: 'Aggiungi una fonte o un add-on',
    playOrder: 'Ordine di riproduzione',
    playOrderNote:
      'Riproduci le prova dall’alto, una alla volta. Anche la TV in diretta elenca i canali in quest’ordine.',
    playEmpty:
      'Ancora niente da cui riprodurre. Aggiungi un pannello, una playlist, un server o un add-on con video. Locandine e liste funzionano anche senza.',
    extras: 'Extra',
    extrasNote: 'Sottotitoli e righe della Home. Non riproducono mai video.',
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
    setUpBody: 'Apri la sua pagina, scegli le opzioni, poi incolla qui il link che ti dà.',
    setUpBodyTv: 'Inquadra il codice con il telefono, scegli le opzioni, poi invia qui il link che ti dà.',
    setUpOpen: 'Apri la sua pagina',
    setUpLink: 'Nuovo link',
    update: 'Aggiorna',
    updateNote: 'Rilegge l’add-on: video, sottotitoli e righe.',
    updated: 'Aggiornato: {name}',
    homeRows: 'Righe della Home',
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
    use: 'Usa questa fonte',
    useOff: 'Non usata: Riproduci, TV in diretta e Cerca la saltano.',
    syncing: 'Aggiornamento in corso…',
    syncedToday: 'Aggiornata oggi alle {time}',
    synced: 'Aggiornata il {date}',
    syncFailed: 'Aggiornamento non riuscito: {why}',
    syncErrors: {
      auth: 'l’accesso non è stato accettato. Correggilo con «Cambia link o accesso».',
      expired: 'l’abbonamento è scaduto.',
      unreachable: 'il server non ha risposto.',
      'not-a-source': 'il link non funziona più. Correggilo con «Cambia link o accesso».',
      'blocked-here': 'questo dispositivo non raggiunge il server.',
      'app-only': 'questo tipo di fonte funziona solo nelle app per Android e iPhone.',
      other: 'qualcosa è andato storto.',
    },
    expires: 'Scade il {date}',
    expired: 'Scaduto il {date}',
    connection: '1 stream alla volta',
    connections: '{n} stream alla volta',
    refresh: 'Aggiorna ora',
    refreshPlaying: 'Ferma prima il video: le fonti si aggiornano solo quando non si guarda nulla.',
    name: 'Nome',
    renameTitle: 'Rinomina la fonte',
    editLink: 'Cambia link o accesso',
    guideSection: 'Guida dei programmi',
    guideAbout:
      'La guida mostra cosa va in onda su ogni canale. Di solito la dà la fonte; aggiungi un link (XMLTV) solo se manca o è sbagliata.',
    guideFrom: { user: 'Dal tuo link', panel: 'Presa dal pannello', playlist: 'Presa dalla playlist' },
    guideCoverOne: '{n} canale su {total}',
    guideCoverOther: '{n} canali su {total}',
    guideCoverAll: 'tutti i {total} canali',
    guideUntil: 'fino a {day}',
    guideNone: {
      playlist: 'Questa playlist non ha una guida: aggiungi un link se vuoi vedere i programmi.',
      other: 'Questa fonte non ha una guida: aggiungi un link se vuoi vedere i programmi.',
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
    guideLink: 'Link della guida',
    guideLinkValue: { user: 'Il tuo', own: 'Della fonte', none: 'Nessuno' },
    guideDialog: 'Link della guida (XMLTV)',
    guideDialogNote: 'Si usa al posto della guida della fonte. Resta su questo dispositivo.',
    guideReset: 'Usa la guida della fonte',
    guideRemove: 'Togli il tuo link',
    guideBad: 'Scrivi un link che inizia con http:// o https://.',
    shift: 'Orario della guida',
    shiftNote: 'Sposta tutti i programmi della guida di questa fonte. Usalo se la guida è in anticipo o in ritardo.',
    shiftNone: 'Nessuno',
    channelsSection: 'Canali',
    groups: 'Gruppi di canali',
    groupsOne: '1 gruppo',
    groupsOther: '{n} gruppi',
    groupsHidden: ' · {h} nascosti',
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
    moveTop: 'Sposta in cima',
    removeSource: 'Rimuovi la fonte',
    removeTitle: 'Rimuovere {name}?',
    removeBody: 'Le sue liste e i dati di accesso vengono cancellati da questo dispositivo.',
    removeGo: 'Rimuovi',
    removed: 'Fonte rimossa: {name}',
    gone: 'Questa fonte non c’è più.',
    save: 'Salva',
    cancel: 'Annulla',
    addTitle: 'Aggiungi una fonte o un add-on',
    link: 'Link',
    linkNote: 'Una playlist M3U, un pannello Xtream, un portale, un server Jellyfin o un add-on Stremio.',
    editNote: 'Il nuovo link sostituisce quello attuale. Preferiti, cronologia e gruppi restano.',
    user: 'Nome utente',
    pass: 'Password',
    mac: 'Indirizzo MAC',
    needsNote: 'Questa fonte richiede l’accesso.',
    guideAuto: 'La guida dei programmi arriva dalla fonte, da sola.',
    guideAdd: 'Ho un link della guida',
    guide: 'Link della guida (facoltativo)',
    guideNote: 'Un link XMLTV, solo se la fonte non ha una guida o è sbagliata. Resta su questo dispositivo.',
    guideEditNote: 'Se usavi un link della guida personale, scrivilo di nuovo.',
    addGo: 'Aggiungi',
    checking: 'Controllo del link…',
    scopeLabel: 'Disponibile per',
    scopeAll: 'Tutti i profili',
    scopeMe: 'Solo io',
    scopeAllNote: 'Tutti i profili di questo dispositivo possono usarla.',
    scopeMeNote: 'La vede solo questo profilo.',
    scopeGlobal: 'Tutti i profili',
    scopePersonal: 'Solo {name}',
    setup: {
      sourcesTitle: 'Aggiungi le tue sorgenti',
      sourcesBody: 'Playlist, pannelli, server o add-on. Condividine una con tutti i profili, o tienila per te.',
      doneTitle: 'Tutto pronto',
      doneBody: 'Buona visione.',
      next: 'Continua',
      skip: 'Salta per ora',
      start: 'Inizia a guardare',
      step: 'Passo {n} di {of}',
    },
    playlistAsk:
      'Questo link è una playlist (un elenco di canali)? Se è un singolo video, aprirlo userebbe una connessione del tuo account.',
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
      'blocked-here':
        'Il server del tuo provider non permette la connessione dai browser (oppure non risponde). L’app MonkTV si collega direttamente.',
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
    autoplay: 'Riproduci l’episodio successivo',
    autoplayNote: 'Quando un episodio finisce, il successivo parte dopo 10 secondi.',
    autoSkip: 'Salta sigle e riassunti',
    autoSkipNote: 'Senza chiedere, quando se ne conoscono i tempi.',
    checkInUse: 'Controlla prima l’account',
    checkInUseNote: 'Pannelli IPTV: se l’account sembra usare tutti i suoi stream, chiede prima di aprirne un altro.',
    appSection: 'App',
    appLanguage: 'Lingua dell’app',
    appLanguageNote: 'Menu, pulsanti e messaggi.',
    languageLine: 'Lingua',
    preferredLanguage: 'Lingua preferita',
    audio: 'Audio',
    audioNote: 'La traccia scelta quando un video ne ha più di una.',
    subtitles: 'Sottotitoli',
    subtitlesNote: 'Si attivano da soli quando un video li ha in questa lingua.',
    subtitlesOff: 'Disattivati',
    deviceLanguage: 'Lingua del dispositivo',
    langs: { en: 'Inglese', it: 'Italiano', es: 'Spagnolo', fr: 'Francese', de: 'Tedesco', pt: 'Portoghese' },
    showAdult: 'Mostra i contenuti per adulti',
    showAdultNote: 'Canali, gruppi e add-on per adulti restano nascosti finché l’opzione è disattivata.',
    showAdultNotePin: 'Per attivarla serve il PIN. Si disattiva a ogni avvio dell’app.',
    pin: 'PIN',
    pinSet: 'Imposta un PIN',
    pinNote: 'Poi i contenuti per adulti si vedono solo dopo aver scritto il PIN.',
    pinChange: 'Cambia il PIN',
    pinRemove: 'Rimuovi il PIN',
    pinEnter: 'Scrivi il PIN',
    pinNew: 'Scegli un PIN (da 4 a 8 cifre)',
    pinSaved: 'PIN salvato',
    pinRemoved: 'PIN rimosso',
    profiles: {
      note: 'Ogni profilo ha i suoi Continua a guardare, titoli visti e la lista Da guardare. Fonti e opzioni sono condivise da tutto il dispositivo.',
      switchTo: 'Cambia profilo',
      add: 'Aggiungi un profilo',
      inUse: 'In uso',
      name: 'Nome',
      avatar: 'Avatar',
      kids: 'Profilo bambini',
      kidsNote: 'Niente contenuti per adulti; Opzioni mostra solo Cambia profilo.',
      kidsInUse: 'Passa a un altro profilo per modificare questo.',
      pinNote: 'Chiesto prima di aprire questo profilo.',
      remove: 'Rimuovi questo profilo',
      removeTitle: 'Rimuovere {name}?',
      removeBody:
        'I suoi Continua a guardare, titoli visti e la lista Da guardare vengono cancellati da questo dispositivo.',
    },
    version: 'Versione {v}',
    privacy: 'Fonti, dati di accesso e link restano su questo dispositivo.',
    catalogSection: 'Catalogo',
    tmdbKey: 'Chiave TMDB personale',
    tmdbBuiltIn: 'Inclusa',
    tmdbOwn: 'Personale',
    tmdbNone: 'Nessuna (Cinemeta)',
    tmdbNote: 'Facoltativa. Lasciala vuota per usare la chiave inclusa. Resta su questo dispositivo.',
    tmdbNoteNoBundled: 'Aggiungi una chiave per locandine e dettagli nella tua lingua. Resta su questo dispositivo.',
    clearKey: 'Usa la chiave inclusa',
    keySaved: 'Chiave salvata',
    keyCleared: 'Ora si usa la chiave inclusa',
    keyRejected: 'TMDB non ha accettato questa chiave. Controllala e riprova.',
    keyUnchecked: 'TMDB non ha risposto. Controlla la connessione e riprova.',
    credits: 'Crediti',
    licences: 'Licenze',
    licenceList:
      'Carattere Allo di Josh Puckett: SIL Open Font License 1.1 (OFL.txt è incluso nell’app)\nFluent Emoji (avatar) di Microsoft: licenza MIT',
    appearanceValue: '{theme} · {accent}',
    themeSection: 'Fondo',
    themes: { warm: 'Caldo', indigo: 'Indaco', moss: 'Muschio', graphite: 'Grafite' },
    modeSection: 'Modalità',
    modes: { auto: 'Auto', dark: 'Notte', light: 'Giorno' },
    oled: 'Nero assoluto',
    oledNote: 'Notte su nero, per schermi OLED',
    accentSection: 'Pigmento',
    accents: { vermilion: 'Vermiglio', ochre: 'Ocra', pine: 'Pino', cobalt: 'Cobalto' },
    play: 'Riproduci',
    motionSection: 'Movimento',
    layoutSection: 'Layout',
    layouts: { monktv: 'MonkTV', cards: 'Schede' },
    animations: 'Animazioni',
    animationsNote: 'Disattivale se la TV è lenta',
    trailers: 'Trailer nelle schede dei titoli',
    trailersNote: 'Riproduce il trailer da YouTube, senza audio, dopo un attimo.',
    autoPick: 'Scelta automatica',
    minQuality: 'Qualità minima',
    minQualityNote: 'Quando sceglie da sola una fonte, la riproduzione salta qualità inferiori o sconosciute.',
    maxQuality: 'Qualità massima',
    maxQualityNote: 'Quando sceglie da sola una fonte, la riproduzione salta qualità superiori o sconosciute.',
    maxSize: 'File più grande',
    maxSizeNote: 'Quando sceglie da sola una fonte, la riproduzione salta file più grandi o di dimensione sconosciuta.',
    anyQuality: 'Qualsiasi',
    noLimit: 'Nessun limite',
    filters: 'Filtri di qualità',
    filtersNote:
      'Le fonti il cui nome o i cui dettagli corrispondono a un filtro attivo sono nascoste su questo dispositivo.',
    addFilter: 'Aggiungi filtro',
    editFilter: 'Filtro',
    filterName: 'Nome',
    filterPattern: 'Schema (espressione regolare)',
    filterBad: 'Non è un’espressione regolare valida.',
    filterOn: 'Attivo',
    filterOff: 'Spento',
    turnOn: 'Attiva',
    turnOff: 'Disattiva',
    deleteFilter: 'Elimina',
    presets: ['1080p e oltre', 'Solo 1080p', '720p e oltre'],
    homeValue: '{n} righe',
    homeValueOwn: '{n} righe · {k} tue',
    rowsNote:
      'Le righe appaiono nella Home in quest’ordine. Scegline una per spostarla o nasconderla; le tue si possono anche modificare o rimuovere.',
    addRow: 'Aggiungi una riga',
    yours: 'Tua',
    hideRow: 'Nascondi dalla Home',
    showRow: 'Mostra nella Home',
    hiddenRow: 'Nascosta',
    editRow: 'Modifica',
    removeRow: 'Rimuovi',
    removeRowAsk: 'Rimuovere «{name}» dalla Home?',
    resetOrder: 'Ripristina l’ordine',
    rowsNeedTmdb:
      'Le righe personalizzate vengono da TMDB: aggiungi la tua chiave in Informazioni › Chiave TMDB personale.',
    rowsMax: 'Puoi avere fino a {n} righe tue.',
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
    listNote:
      'Una lista, collezione, persona, casa di produzione, rete, parola chiave o genere di TMDB (themoviedb.org/…), o una lista MDBList (mdblist.com/lists/…).',
    listNoteWeb:
      'Una lista, collezione, persona, casa di produzione, rete, parola chiave o genere di TMDB (themoviedb.org/…). Le liste MDBList funzionano nelle app Android, Android TV, iPhone e iPad.',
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
    chooseKind: 'Cosa vuoi aggiungere?',
    kindName: {
      xtream: 'Pannello Xtream',
      m3u: 'Playlist M3U',
      stalker: 'Portale Stalker',
      jellyfin: 'Server Jellyfin',
      stremio: 'Add-on Stremio',
      link: 'Incolla un link qualsiasi',
    },
    kindNote: {
      xtream: 'Indirizzo del server, nome utente e password',
      m3u: 'Un link a una playlist (.m3u)',
      stalker: 'Indirizzo del portale e indirizzo MAC',
      jellyfin: 'Il tuo server e il tuo account Jellyfin',
      stremio: 'Il link dell’add-on (manifest.json)',
      link: 'MonkTV capisce di cosa si tratta',
    },
    addGroups: { iptv: 'IPTV', server: 'Server multimediale', addons: 'Add-on' },
    appOnly: 'Solo nelle app Android e iOS',
    server: 'Indirizzo del server',
    portal: 'Indirizzo del portale',
    playlist: 'Link della playlist',
    addon: 'Link dell’add-on',
    optional: '{label} (facoltativo)',
  },
};
