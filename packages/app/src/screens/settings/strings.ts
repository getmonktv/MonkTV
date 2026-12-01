import type { Dict } from '../../i18n';
import type { SourceKind } from '@monktv/sources';
import type { SyncFailure } from '../../state/sources';
import type { AddErrorKey, MediaLang } from './model';

export interface SettingsStrings {
  title: string;
  sections: { sources: string; catalog: string; playback: string; language: string; parental: string; about: string };
  // Sources
  sourcesBody: string;
  noSources: string;
  add: string;
  kinds: Record<SourceKind, string>;
  syncing: string;
  syncedToday: string;
  synced: string;
  syncFailed: string;
  syncErrors: Record<SyncFailure, string>;
  refresh: string;
  refreshPlaying: string;
  edit: string;
  expires: string;
  expired: string;
  connection: string;
  connections: string;
  off: string;
  on: string;
  moveUp: string;
  moveDown: string;
  remove: string;
  removeTitle: string;
  removeBody: string;
  removed: string;
  cancel: string;
  close: string;
  // Add or edit a source
  addTitle: string;
  editTitle: string;
  name: string;
  link: string;
  linkNote: string;
  newLink: string;
  newLinkNote: string;
  guide: string;
  guideAdd: string;
  guideNote: string;
  guideEditNote: string;
  playlistAsk: string;
  playlistYes: string;
  playlistNo: string;
  saved: string;
  user: string;
  pass: string;
  mac: string;
  needsNote: string;
  addGo: string;
  checking: string;
  added: string;
  errors: Record<AddErrorKey, string>;
  // Catalog
  catalogBody: string;
  tmdbKey: string;
  tmdbKeyNote: string;
  tmdbKeyNoteNoBundled: string;
  save: string;
  clearKey: string;
  keySaved: string;
  keyCleared: string;
  keyRejected: string;
  keyUnchecked: string;
  // Playback
  playbackBody: string;
  audio: string;
  subtitles: string;
  autoplay: string;
  autoplayNote: string;
  deviceLanguage: string;
  langs: Record<MediaLang, string>;
  // Language
  languageBody: string;
  // Parental
  parentalBody: string;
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
  licenses: string;
  licensesBody: string;
}

export const strings: Dict<SettingsStrings> = {
  en: {
    title: 'Settings',
    sections: {
      sources: 'Sources',
      catalog: 'Catalogue',
      playback: 'Playback',
      language: 'Language',
      parental: 'Parental controls',
      about: 'About',
    },
    sourcesBody: 'Play tries your sources from the top, one at a time.',
    noSources: 'Add a source to watch. Posters and lists work without one.',
    add: 'Add a source',
    kinds: {
      xtream: 'Xtream panel',
      m3u: 'Playlist',
      stalker: 'Portal',
      jellyfin: 'Jellyfin server',
      stremio: 'Stremio add-on',
    },
    syncing: 'Updating now',
    syncedToday: 'Updated today at {time}',
    synced: 'Updated {date}',
    syncFailed: 'Update failed: {why}',
    syncErrors: {
      auth: 'the sign-in was not accepted. Edit fixes it.',
      expired: 'the account has expired.',
      unreachable: 'the server did not answer.',
      'not-a-source': 'the link no longer works. Edit fixes it.',
      'blocked-here': 'this device cannot reach the server.',
      'app-only': 'this kind of source works only in the Android and iPhone apps.',
      'no-streams': 'the add-on has no streams.',
      other: 'something went wrong.',
    },
    refresh: 'Update now',
    refreshPlaying: 'Stop the video first: sources update only while nothing plays.',
    edit: 'Edit',
    expires: 'Expires {date}',
    expired: 'Expired {date}',
    connection: '1 stream at a time',
    connections: '{n} streams at a time',
    off: 'Off',
    on: 'On',
    moveUp: 'Move up',
    moveDown: 'Move down',
    remove: 'Remove',
    removeTitle: 'Remove {name}?',
    removeBody: 'Its lists and sign-in details are deleted from this device.',
    removed: '{name} removed',
    cancel: 'Cancel',
    close: 'Close',
    addTitle: 'Add a source',
    editTitle: 'Edit {name}',
    name: 'Name',
    link: 'Link',
    linkNote: 'Type or paste a playlist, panel, portal, server or add-on link.',
    newLink: 'New link (optional)',
    newLinkNote: 'Only to change the server, the playlist or the sign-in. Favourites and history stay.',
    guide: 'Guide link (optional)',
    guideAdd: 'Add a guide link',
    guideNote: 'An XMLTV link, for a playlist or a panel without its own guide.',
    guideEditNote: 'An XMLTV link used instead of the source’s own guide. Empty keeps the current one.',
    playlistAsk:
      'Is this link a playlist (a list of channels)? If it is a single video, opening it would use a connection of your account.',
    playlistYes: 'Yes, a playlist',
    playlistNo: 'No, something else',
    saved: '{name} saved',
    user: 'Username',
    pass: 'Password',
    mac: 'MAC address',
    needsNote: 'This source needs a sign-in.',
    addGo: 'Add',
    checking: 'Checking the link',
    added: '{name} added',
    errors: {
      empty: 'Type or paste a link first.',
      missing: 'Fill in every field to sign in.',
      auth: 'The sign-in was not accepted. Check it and try again.',
      expired: 'This account has expired. Renew it with your provider.',
      unreachable: 'The server did not answer. Check the link and your connection.',
      'not-a-source': 'This link is not a playlist, panel, portal, server or add-on.',
      'blocked-here':
        'Could not reach this server. Check the link. If it works in other apps, this server blocks browsers: use MonkTV on your TV or phone.',
      'app-only':
        'Portals (Stalker) work only in the Android and iPhone apps: browsers and TVs cannot send what portals require.',
      'no-streams': 'This add-on only has catalogues, no streams.',
      other: 'Something went wrong. Try again.',
    },
    catalogBody: 'Posters, lists and details come from a public catalogue, not from your sources.',
    tmdbKey: 'Your TMDB key (optional)',
    tmdbKeyNote: 'Leave it empty to use the built-in key.',
    tmdbKeyNoteNoBundled: 'Add a key for posters and details in your language.',
    save: 'Save',
    clearKey: 'Use the built-in key',
    keySaved: 'Key saved',
    keyCleared: 'Back to the built-in key',
    keyRejected: 'TMDB did not accept this key. Check it and try again.',
    keyUnchecked: 'TMDB did not answer. Check your connection and try again.',
    playbackBody: 'Used whenever the video offers a choice.',
    audio: 'Audio language',
    subtitles: 'Subtitles',
    autoplay: 'Play the next episode',
    autoplayNote: 'Starts on its own when an episode ends.',
    deviceLanguage: 'Device language',
    langs: { en: 'English', it: 'Italian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' },
    languageBody: 'The language of the app. Titles and overviews follow it where the catalogue has them.',
    parentalBody: 'Choose what shows in Live TV and the guide.',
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
    licenses: 'Open source licenses',
    licensesBody: 'MonkTV is built with open source software. The full list comes in a later version.',
  },
  it: {
    title: 'Impostazioni',
    sections: {
      sources: 'Fonti',
      catalog: 'Catalogo',
      playback: 'Riproduzione',
      language: 'Lingua',
      parental: 'Controllo genitori',
      about: 'Informazioni',
    },
    sourcesBody: 'Riproduci prova le fonti dall’alto, una alla volta.',
    noSources: 'Aggiungi una fonte per guardare. Locandine e liste funzionano anche senza.',
    add: 'Aggiungi una fonte',
    kinds: {
      xtream: 'Pannello Xtream',
      m3u: 'Playlist',
      stalker: 'Portale',
      jellyfin: 'Server Jellyfin',
      stremio: 'Add-on Stremio',
    },
    syncing: 'Aggiornamento in corso',
    syncedToday: 'Ultimo aggiornamento oggi alle {time}',
    synced: 'Ultimo aggiornamento il {date}',
    syncFailed: 'Aggiornamento non riuscito: {why}',
    syncErrors: {
      auth: 'l’accesso non è stato accettato. Correggilo con Modifica.',
      expired: 'l’abbonamento è scaduto.',
      unreachable: 'il server non ha risposto.',
      'not-a-source': 'il link non funziona più. Correggilo con Modifica.',
      'blocked-here': 'questo dispositivo non raggiunge il server.',
      'app-only': 'questo tipo di fonte funziona solo nelle app per Android e iPhone.',
      'no-streams': 'l’add-on non ha stream.',
      other: 'qualcosa è andato storto.',
    },
    refresh: 'Aggiorna ora',
    refreshPlaying: 'Ferma prima il video: le fonti si aggiornano solo quando non si guarda nulla.',
    edit: 'Modifica',
    expires: 'Scade il {date}',
    expired: 'Scaduto il {date}',
    connection: '1 stream alla volta',
    connections: '{n} stream alla volta',
    off: 'Disattivata',
    on: 'Attivata',
    moveUp: 'Sposta su',
    moveDown: 'Sposta giù',
    remove: 'Rimuovi',
    removeTitle: 'Rimuovere {name}?',
    removeBody: 'Le sue liste e i dati di accesso vengono cancellati da questo dispositivo.',
    removed: 'Fonte rimossa: {name}',
    cancel: 'Annulla',
    close: 'Chiudi',
    addTitle: 'Aggiungi una fonte',
    editTitle: 'Modifica {name}',
    name: 'Nome',
    link: 'Link',
    linkNote: 'Scrivi o incolla il link di una playlist, un pannello, un portale, un server o un add-on.',
    newLink: 'Nuovo link (facoltativo)',
    newLinkNote: 'Solo per cambiare server, playlist o accesso. Preferiti e cronologia restano.',
    guide: 'Link della guida (facoltativo)',
    guideAdd: 'Aggiungi il link della guida',
    guideNote: 'Un link XMLTV, per una playlist o un pannello senza guida propria.',
    guideEditNote: 'Un link XMLTV usato al posto della guida della fonte. Vuoto lascia quella attuale.',
    playlistAsk:
      'Questo link è una playlist (un elenco di canali)? Se è un singolo video, aprirlo userebbe una connessione del tuo account.',
    playlistYes: 'Sì, una playlist',
    playlistNo: 'No, altro',
    saved: '{name} salvata',
    user: 'Nome utente',
    pass: 'Password',
    mac: 'Indirizzo MAC',
    needsNote: 'Questa fonte richiede l’accesso.',
    addGo: 'Aggiungi',
    checking: 'Controllo il link',
    added: 'Fonte aggiunta: {name}',
    errors: {
      empty: 'Scrivi o incolla prima un link.',
      missing: 'Compila tutti i campi per accedere.',
      auth: 'L’accesso non è stato accettato. Controlla i dati e riprova.',
      expired: 'Questo abbonamento è scaduto. Rinnovalo con il tuo fornitore.',
      unreachable: 'Il server non ha risposto. Controlla il link e la connessione.',
      'not-a-source': 'Questo link non è una playlist, un pannello, un portale, un server o un add-on.',
      'blocked-here':
        'Impossibile raggiungere il server. Controlla il link. Se funziona in altre app, il server blocca i browser: usa MonkTV sulla TV o sul telefono.',
      'app-only':
        'I portali (Stalker) funzionano solo nelle app per Android e iPhone: browser e TV non possono inviare ciò che i portali richiedono.',
      'no-streams': 'Questo add-on ha solo cataloghi, nessuno stream.',
      other: 'Qualcosa è andato storto. Riprova.',
    },
    catalogBody: 'Locandine, liste e dettagli arrivano da un catalogo pubblico, non dalle tue fonti.',
    tmdbKey: 'La tua chiave TMDB (facoltativa)',
    tmdbKeyNote: 'Lasciala vuota per usare la chiave inclusa.',
    tmdbKeyNoteNoBundled: 'Aggiungi una chiave per locandine e dettagli nella tua lingua.',
    save: 'Salva',
    clearKey: 'Usa la chiave inclusa',
    keySaved: 'Chiave salvata',
    keyCleared: 'Torni alla chiave inclusa',
    keyRejected: 'TMDB non ha accettato questa chiave. Controllala e riprova.',
    keyUnchecked: 'TMDB non ha risposto. Controlla la connessione e riprova.',
    playbackBody: 'Si usano ogni volta che il video offre una scelta.',
    audio: 'Lingua dell’audio',
    subtitles: 'Sottotitoli',
    autoplay: 'Riproduci l’episodio successivo',
    autoplayNote: 'Parte da solo quando un episodio finisce.',
    deviceLanguage: 'Lingua del dispositivo',
    langs: { en: 'Inglese', it: 'Italiano', es: 'Spagnolo', fr: 'Francese', de: 'Tedesco', pt: 'Portoghese' },
    languageBody: 'La lingua dell’app. Titoli e trame la seguono quando il catalogo li ha.',
    parentalBody: 'Scegli cosa mostrare in TV in diretta e nella guida.',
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
    licenses: 'Licenze open source',
    licensesBody: 'MonkTV usa software open source. L’elenco completo arriverà in una prossima versione.',
  },
};
