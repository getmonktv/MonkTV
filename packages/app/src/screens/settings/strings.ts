import type { Dict } from '../../i18n';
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
  privacyPolicy: string;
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
  langNames: Record<RowLang, string>;
  // Add a source: the kind first
  kindName: Record<AddKind, string>;
  kindNote: Partial<Record<AddKind, string>>;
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
    kindsShort: { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker', jellyfin: 'Jellyfin', stremio: 'Add-on' },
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
    privacyPolicy: 'Privacy policy',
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
      stalker: 'Portal and MAC address',
      jellyfin: 'Server and account',
      stremio: 'manifest.json link',
    },
    server: 'Server address',
    portal: 'Portal address',
    playlist: 'Playlist link',
    addon: 'Add-on link',
    optional: '{label} (optional)',
  },
  it: {
    title: 'Impostazioni',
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
    playEmpty: 'Ancora nessuna fonte',
    hideMissing: 'Nascondi titoli non disponibili',
    torrServer: 'TorrServer',
    torrServerOff: 'Disattivato',
    torrServerNote: 'Per i torrent degli add-on',
    extras: 'Extra',
    tags: {
      channels: 'Canali',
      films: 'Film',
      series: 'Serie',
      subtitles: 'Sottotitoli',
      builtin: 'Integrato',
      setup: 'Da configurare',
    },
    rowsOne: '1 riga nella Home',
    rowsOther: '{n} righe nella Home',
    holdHint: 'Tieni premuto per spostare',
    holdHintTv: 'Tieni premuto OK per spostare',
    nth: (n) => `${n}ª`,
    orderOf: '{i} di {n}',
    orderBefore: '{nth} · prima di {name}',
    orderAfter: '{nth} · dopo {name}',
    orderHere: '{nth}',
    setUp: 'Configura',
    setUpTitle: 'Configura {name}',
    setUpBodyTv: 'Inquadra il codice e copia qui il nuovo link.',
    setUpOpen: 'Apri la pagina',
    setUpLink: 'Nuovo link',
    updated: 'Aggiornata: {name}',
    homeRows: 'Righe della Home',
    kindsShort: { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker', jellyfin: 'Jellyfin', stremio: 'Add-on' },
    rowSyncing: 'Aggiornamento…',
    rowFailed: 'Non aggiornata',
    rowExpired: 'Scaduto',
    rowNoGuide: 'Nessuna guida',
    rowExpires: 'Scade {date}',
    useLabel: 'Usa {name}',
    use: 'Attiva',
    syncedToday: 'Oggi {time}',
    syncFailed: 'Non aggiornata · {why}',
    expires: 'Scade {date}',
    expired: 'Scaduto {date}',
    connection: 'max 1 stream',
    connections: 'max {n} stream',
    refresh: 'Aggiorna',
    refreshPlaying: 'Ferma il video per aggiornare',
    name: 'Nome',
    renameTitle: 'Rinomina',
    editLink: 'Link e accesso',
    guideSection: 'Guida TV',
    guideCover: '{n}/{total} canali',
    guideUntil: 'fino a {day}',
    guideWhy: {
      'not-found': 'Link non trovato',
      refused: 'Accesso negato',
      unreachable: 'Il server non risponde',
      timeout: 'Server troppo lento',
      blocked: 'Non raggiungibile da qui',
      format: 'Non è una guida XMLTV',
      empty: 'Guida vuota',
      unmatched: 'Nessun canale corrisponde',
      old: 'Solo programmi passati',
    },
    guideKept: 'in uso quella del {date}',
    guideLink: 'Link guida',
    guideLinkValue: { user: 'Tuo', panel: 'Provider', playlist: 'Playlist', none: 'Nessuno' },
    guideDialog: 'Link guida (XMLTV)',
    guideReset: 'Ripristina',
    guideRemove: 'Rimuovi link',
    guideBad: 'Il link deve iniziare con http:// o https://',
    shift: 'Sposta orari guida',
    shiftNone: 'Nessuno',
    groups: 'Categorie TV',
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
    moveTop: 'Sposta in cima',
    removeSource: 'Rimuovi fonte',
    removeTitle: 'Rimuovere {name}?',
    removeBody: 'Liste e dati di accesso vengono cancellati da questo dispositivo.',
    removeGo: 'Rimuovi',
    removed: 'Fonte rimossa: {name}',
    gone: 'Fonte rimossa',
    save: 'Salva',
    cancel: 'Annulla',
    addTitle: 'Aggiungi fonte',
    browse: 'Sfoglia gli add-on',
    community: 'Add-on della comunità',
    communitySearch: 'Cerca add-on',
    communityNote: 'Aggiungi solo quelli di cui ti fidi',
    communityNone: 'Nessun add-on trovato',
    communityFailed: 'Elenco non disponibile',
    retry: 'Riprova',
    link: 'Link',
    editNote: 'Preferiti e cronologia restano',
    passNote: 'Non è salvata sul dispositivo: scrivila per salvare una modifica',
    copyWhole: 'Copia link playlist',
    user: 'Nome utente',
    pass: 'Password',
    mac: 'Indirizzo MAC',
    needsNote: 'Serve l’accesso',
    guideAdd: 'Aggiungi link guida',
    guide: 'Link guida (XMLTV)',
    addGo: 'Aggiungi',
    checking: 'Controllo…',
    scopeLabel: 'Disponibile per',
    scopeAll: 'Tutti i profili',
    scopeMe: 'Solo io',
    setup: {
      nameTitle: 'Come ti chiami?',
      nameTitleAdded: 'Chi si aggiunge?',
      namePlaceholder: 'Il tuo nome',
      nameNeeded: 'Scrivi un nome',
      avatarTitle: 'Scegli un avatar',
      listTitle: 'Aggiungi una fonte',
      listShared: 'Già qui: {names}',
      later: 'Più tardi',
      next: 'Continua',
      start: 'Inizia a guardare',
      step: 'Passo {n} di {of}',
    },
    playlistAsk: 'È una playlist?',
    playlistYes: 'Sì',
    playlistNo: 'No',
    twinAsk: '{name} c’è già',
    twinReplace: 'Sostituisci',
    twinBoth: 'Tieni entrambi',
    added: 'Fonte aggiunta',
    saved: 'Fonte salvata: {name}',
    onlyApp: 'Solo nell’app',
    errors: {
      empty: 'Manca il link',
      missing: 'Obbligatorio',
      auth: 'Dati di accesso errati',
      expired: 'Abbonamento scaduto',
      unreachable: 'Il server non risponde',
      'not-a-source': 'Link non valido',
      'blocked-here': 'Server non raggiungibile da qui',
      'app-only': 'Non disponibile qui',
      other: 'Qualcosa è andato storto',
      notKind: {
        xtream: 'Non è un pannello Xtream',
        m3u: 'Non è una playlist',
        stalker: 'Non è un portale Stalker',
        jellyfin: 'Non è un server Jellyfin',
        stremio: 'Non è un add-on Stremio',
      },
    },
    groupsFilter: 'Cerca una categoria',
    channelsOne: '1 canale',
    channelsOther: '{n} canali',
    hide: 'Nascondi',
    show: 'Mostra',
    resetAll: 'Ripristina',
    resetAllTitle: 'Ripristinare le categorie di {name}?',
    resetAllBody: 'Ordine e categorie nascoste tornano come li dà il provider.',
    groupsEmpty: 'Nessuna categoria',
    groupsNone: 'Nessun risultato',
    groupHidden: 'Nascosta',
    groupsError: 'Canali non disponibili',
    autoplay: 'Prossimo episodio in automatico',
    autoSkip: 'Salta le sigle in automatico',
    checkInUse: 'Avvisa se l’account è già in uso',
    downloadMobile: 'Scarica anche con i dati mobili',
    languagesSection: 'Lingue',
    lookSection: 'Aspetto dei sottotitoli',
    appLanguage: 'Lingua dell’app',
    audioLanguage: 'Lingua audio',
    subtitleLanguage: 'Lingua sottotitoli',
    secondSubtitleLanguage: 'Seconda lingua sottotitoli',
    secondSubtitleNote: 'Usata se manca la prima',
    bothSubtitles: 'Due lingue insieme',
    secondNone: 'Nessuna',
    subtitleFilter: 'Solo le mie lingue',
    subtitlesOff: 'Disattivati',
    deviceLanguage: 'Automatica',
    showAdult: 'Mostra contenuti per adulti',
    showAdultPinNote: 'Si disattiva a ogni avvio',
    pinSet: 'Imposta PIN',
    pinChange: 'Cambia PIN',
    pinRemove: 'Rimuovi PIN',
    pinRemoveTitle: 'Rimuovere il PIN?',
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
      kidsNote: 'Senza contenuti per adulti né impostazioni',
      remove: 'Rimuovi profilo',
      removeTitle: 'Rimuovere {name}?',
      removeBody: 'Cronologia e lista Da guardare vengono cancellate da questo dispositivo.',
    },
    version: 'Versione {v}',
    privacyPolicy: 'Informativa sulla privacy',
    catalogSection: 'Catalogo',
    tmdbKey: 'Chiave TMDB',
    tmdbBuiltIn: 'Inclusa',
    tmdbOwn: 'Personale',
    tmdbNone: 'Nessuna (Cinemeta)',
    tmdbNoteNoBundled: 'Per locandine nella tua lingua',
    clearKey: 'Chiave inclusa',
    keySaved: 'Chiave salvata',
    keyRejected: 'Chiave non valida',
    keyUnchecked: 'TMDB non risponde. Riprova.',
    credits: 'Crediti',
    attribution: {
      tmdb: 'Questo prodotto usa l’API di TMDB ma non è approvato né certificato da TMDB.\nDati: JustWatch',
      cinemeta: 'Dati: Cinemeta (in inglese)',
    },
    licences: 'Licenze',
    licenceList: 'Carattere Allo di Josh Puckett: SIL Open Font License 1.1 (OFL.txt è incluso nell’app)',
    appearanceValue: '{theme} · {accent}',
    themeSection: 'Sfondo',
    themes: { warm: 'Caldo', indigo: 'Indaco', moss: 'Muschio', graphite: 'Grafite' },
    modeSection: 'Modalità',
    modes: { auto: 'Auto', dark: 'Notte', light: 'Giorno' },
    oled: 'Nero assoluto',
    accentSection: 'Colore',
    accents: { vermilion: 'Vermiglio', ochre: 'Ocra', pine: 'Pino', cobalt: 'Cobalto' },
    play: 'Riproduci',
    layoutSection: 'Layout',
    layouts: { monktv: 'MonkTV', cards: 'Schede' },
    animations: 'Animazioni',
    trailers: 'Trailer automatici',
    autoPick: 'Quando premi Riproduci',
    autoPickNote: 'Una fonte scelta da te ignora questi limiti',
    minQuality: 'Qualità minima',
    maxQuality: 'Qualità massima',
    maxSize: 'Dimensione massima',
    anyQuality: 'Qualsiasi',
    noLimit: 'Nessun limite',
    filters: 'Nascondi fonti',
    addFilter: 'Aggiungi filtro',
    editFilter: 'Filtro',
    filterName: 'Nome',
    filterPattern: 'Parole da nascondere',
    filterNote: 'Separa le parole con |. Va bene anche una regex.',
    filterBad: 'Regex non valida',
    filterOn: 'Attivo',
    filterOff: 'Disattivato',
    turnOn: 'Attiva',
    turnOff: 'Disattiva',
    presets: ['Sotto 1080p', 'Tutto tranne 1080p', 'Sotto 720p'],
    addRow: 'Aggiungi riga',
    yours: 'Tua',
    editRow: 'Modifica',
    removeRow: 'Rimuovi',
    resetOrder: 'Ripristina ordine',
    resetOrderTitle: 'Ripristinare l’ordine?',
    rowsNeedTmdb: 'Serve una chiave TMDB',
    rowsMax: 'Massimo {n}',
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
    cards: 'Formato',
    posters: 'Locandine',
    wide: 'Orizzontali',
    rowName: 'Nome',
    sortedRow: {
      movie: {
        popular: 'Film più popolari',
        rated: 'Film più votati',
        newest: 'Film più recenti',
        oldest: 'Film meno recenti',
      },
      series: {
        popular: 'Serie più popolari',
        rated: 'Serie più votate',
        newest: 'Serie più recenti',
        oldest: 'Serie meno recenti',
      },
    },
    preview: 'Anteprima',
    previewEmpty: 'Nessun titolo',
    previewFailed: 'Anteprima non caricata',
    listLink: 'Link',
    listNote: 'Link TMDB o MDBList',
    listNoteWeb: 'Link TMDB (MDBList nelle app)',
    linkBad: 'Serve un link TMDB o MDBList',
    linkMdbHere: 'Qui serve un link TMDB',
    linkNotList: 'Questo link non è una lista',
    linkGone: 'Lista non trovata o privata',
    addRowGo: 'Aggiungi riga',
    rowAdded: 'Riga aggiunta',
    langNames: {
      it: 'Italiano',
      en: 'Inglese',
      es: 'Spagnolo',
      fr: 'Francese',
      de: 'Tedesco',
      ja: 'Giapponese',
      ko: 'Coreano',
      hi: 'Hindi',
      zh: 'Cinese',
      pt: 'Portoghese',
      tr: 'Turco',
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
      stalker: 'Portale e indirizzo MAC',
      jellyfin: 'Server e account',
      stremio: 'Link manifest.json',
    },
    server: 'Indirizzo del server',
    portal: 'Indirizzo del portale',
    playlist: 'Link della playlist',
    addon: 'Link dell’add-on',
    optional: '{label} (opzionale)',
  },
};
