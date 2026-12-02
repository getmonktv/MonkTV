import type { Dict } from '../../i18n';
import type { SourceKind } from '@monktv/sources';
import type { SyncFailure } from '../../state/sources';
import type { AddErrorKey, MediaLang } from './model';

export type CategoryId = 'sources' | 'playback' | 'languages' | 'adult' | 'about';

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
  orderNote: string;
  emptyTitle: string;
  emptyBody: string;
  kinds: Record<SourceKind, string>;
  kindsShort: Record<SourceKind, string>;
  rowSyncing: string;
  rowFailed: string;
  rowExpired: string;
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
  guideLink: string;
  guideDialog: string;
  guideDialogNote: string;
  guideReset: string;
  guideBad: string;
  shift: string;
  shiftNote: string;
  shiftNone: string;
  channelsSection: string;
  groups: string;
  groupsOne: string;
  groupsOther: string;
  groupsHidden: string;
  orderSection: string;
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
  guideAdd: string;
  guide: string;
  guideNote: string;
  guideEditNote: string;
  addGo: string;
  checking: string;
  playlistAsk: string;
  playlistYes: string;
  playlistNo: string;
  added: string;
  saved: string;
  errors: Record<AddErrorKey, string>;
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
  checkInUse: string;
  checkInUseNote: string;
  // Languages
  appLanguage: string;
  videoSection: string;
  audio: string;
  subtitles: string;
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
  pinOk: string;
  pinWrong: string;
  pinShape: string;
  pinSaved: string;
  pinRemoved: string;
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
}

export const strings: Dict<SettingsStrings> = {
  en: {
    title: 'Settings',
    sections: {
      sources: 'Sources',
      playback: 'Playback',
      languages: 'Languages',
      adult: 'Adult content',
      about: 'About',
    },
    sourcesNone: 'None',
    sourcesCheck: '{n} to check',
    adultHidden: 'Hidden',
    adultShown: 'Shown',
    add: 'Add a source',
    orderNote: 'When you press Play, MonkTV tries your sources in this order, one at a time.',
    emptyTitle: 'No sources yet',
    emptyBody: 'Add a playlist, a panel, a server or an add-on to watch. Posters and lists work without one.',
    kinds: {
      xtream: 'Xtream panel',
      m3u: 'Playlist',
      stalker: 'Portal',
      jellyfin: 'Jellyfin server',
      stremio: 'Stremio add-on',
    },
    kindsShort: { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker', jellyfin: 'Jellyfin', stremio: 'Stremio' },
    rowSyncing: 'Updating…',
    rowFailed: 'Update failed',
    rowExpired: 'Subscription expired',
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
      'no-streams': 'the add-on has no streams.',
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
    guideSection: 'Guide',
    guideLink: 'Guide link',
    guideDialog: 'Guide link (XMLTV)',
    guideDialogNote: 'Used instead of the source’s own guide. It stays on this device.',
    guideReset: 'Use the source’s guide',
    guideBad: 'Type a link that starts with http:// or https://.',
    shift: 'Guide time',
    shiftNote: 'Moves every programme of this source’s guide. Use it when the guide is early or late.',
    shiftNone: 'None',
    channelsSection: 'Channels',
    groups: 'Channel groups',
    groupsOne: '1 group',
    groupsOther: '{n} groups',
    groupsHidden: ' · {h} hidden',
    orderSection: 'Order · {i} of {n}',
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
    addTitle: 'Add a source',
    link: 'Link',
    linkNote: 'An M3U playlist, an Xtream panel, a portal, a Jellyfin server or a Stremio add-on.',
    editNote: 'The new link replaces the current one. Favourites, history and groups stay.',
    user: 'Username',
    pass: 'Password',
    mac: 'MAC address',
    needsNote: 'This source needs a sign-in.',
    guideAdd: 'Add a guide link',
    guide: 'Guide link (optional)',
    guideNote: 'An XMLTV link, for a playlist or a panel without its own guide.',
    guideEditNote: 'If you used a guide link of your own, type it again.',
    addGo: 'Add',
    checking: 'Checking the link…',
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
        'This server blocks web apps like this one. If the link works elsewhere, use MonkTV for Android or iPhone.',
      'app-only':
        'Portals (Stalker) work only in the Android and iPhone apps: browsers and TVs cannot send what portals require.',
      'no-streams': 'This add-on only has catalogues, no streams.',
      other: 'Something went wrong. Try again.',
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
    autoplayNote: 'Starts on its own when an episode ends.',
    checkInUse: 'Check the account first',
    checkInUseNote: 'IPTV panels: when the account seems to use all its streams, ask before opening another.',
    appLanguage: 'App language',
    videoSection: 'Video',
    audio: 'Audio',
    subtitles: 'Subtitles',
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
    pinOk: 'OK',
    pinWrong: 'That PIN is not right.',
    pinShape: 'Use 4 to 8 digits.',
    pinSaved: 'PIN saved',
    pinRemoved: 'PIN removed',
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
  },
  it: {
    title: 'Opzioni',
    sections: {
      sources: 'Fonti',
      playback: 'Riproduzione',
      languages: 'Lingue',
      adult: 'Contenuti per adulti',
      about: 'Informazioni',
    },
    sourcesNone: 'Nessuna',
    sourcesCheck: '{n} da controllare',
    adultHidden: 'Nascosti',
    adultShown: 'Visibili',
    add: 'Aggiungi una fonte',
    orderNote: 'Quando premi Riproduci, MonkTV prova le fonti in quest’ordine, una alla volta.',
    emptyTitle: 'Ancora nessuna fonte',
    emptyBody:
      'Aggiungi una playlist, un pannello, un server o un add-on per guardare. Locandine e liste funzionano anche senza.',
    kinds: {
      xtream: 'Pannello Xtream',
      m3u: 'Playlist',
      stalker: 'Portale',
      jellyfin: 'Server Jellyfin',
      stremio: 'Add-on Stremio',
    },
    kindsShort: { xtream: 'Xtream', m3u: 'M3U', stalker: 'Stalker', jellyfin: 'Jellyfin', stremio: 'Stremio' },
    rowSyncing: 'Aggiornamento…',
    rowFailed: 'Aggiornamento non riuscito',
    rowExpired: 'Abbonamento scaduto',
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
      'no-streams': 'l’add-on non ha stream.',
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
    guideSection: 'Guida',
    guideLink: 'Link della guida',
    guideDialog: 'Link della guida (XMLTV)',
    guideDialogNote: 'Si usa al posto della guida della fonte. Resta su questo dispositivo.',
    guideReset: 'Usa la guida della fonte',
    guideBad: 'Scrivi un link che inizia con http:// o https://.',
    shift: 'Orario della guida',
    shiftNote: 'Sposta tutti i programmi della guida di questa fonte. Usalo se la guida è in anticipo o in ritardo.',
    shiftNone: 'Nessuno',
    channelsSection: 'Canali',
    groups: 'Gruppi di canali',
    groupsOne: '1 gruppo',
    groupsOther: '{n} gruppi',
    groupsHidden: ' · {h} nascosti',
    orderSection: 'Ordine · {i} di {n}',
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
    addTitle: 'Aggiungi una fonte',
    link: 'Link',
    linkNote: 'Una playlist M3U, un pannello Xtream, un portale, un server Jellyfin o un add-on Stremio.',
    editNote: 'Il nuovo link sostituisce quello attuale. Preferiti, cronologia e gruppi restano.',
    user: 'Nome utente',
    pass: 'Password',
    mac: 'Indirizzo MAC',
    needsNote: 'Questa fonte richiede l’accesso.',
    guideAdd: 'Aggiungi il link della guida',
    guide: 'Link della guida (facoltativo)',
    guideNote: 'Un link XMLTV, per una playlist o un pannello senza guida propria.',
    guideEditNote: 'Se usavi un link della guida personale, scrivilo di nuovo.',
    addGo: 'Aggiungi',
    checking: 'Controllo del link…',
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
        'Questo server blocca le app web come questa. Se il link funziona altrove, usa MonkTV per Android o iPhone.',
      'app-only':
        'I portali (Stalker) funzionano solo nelle app per Android e iPhone: browser e TV non possono inviare ciò che i portali richiedono.',
      'no-streams': 'Questo add-on ha solo cataloghi, nessuno stream.',
      other: 'Qualcosa è andato storto. Riprova.',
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
    autoplayNote: 'Parte da solo quando un episodio finisce.',
    checkInUse: 'Controlla prima l’account',
    checkInUseNote: 'Pannelli IPTV: se l’account sembra usare tutti i suoi stream, chiede prima di aprirne un altro.',
    appLanguage: 'Lingua dell’app',
    videoSection: 'Video',
    audio: 'Audio',
    subtitles: 'Sottotitoli',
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
    pinOk: 'OK',
    pinWrong: 'Il PIN non è corretto.',
    pinShape: 'Usa da 4 a 8 cifre.',
    pinSaved: 'PIN salvato',
    pinRemoved: 'PIN rimosso',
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
  },
};
