import type { Dict } from '../../i18n';
import type { SourceErrorReason } from '@monktv/sources';

interface Plural {
  one: string;
  other: string;
}

export interface TitleStrings {
  /** Season 0 when the provider names none. */
  specials: string;
  trailer: string;
  soundOn: string;
  soundOff: string;
  trailerFailed: string;
  play: string;
  /** {ep}: the episode code. */
  playEpisode: string;
  continue: string;
  startOver: string;
  continueEpisode: string;
  /** {s} season, {e} episode. */
  episodeCode: string;
  /** {t}: a duration. */
  left: string;
  sources: string;
  markWatched: string;
  watched: string;
  addFavourite: string;
  favourite: string;
  /** {n}: the season number. */
  season: string;
  episodesFailed: string;
  retry: string;
  loadFailed: string;
  missing: string;
  cast: string;
  similar: string;
  /** {date} */
  airs: string;
  /** {ep}: the episode code and name. */
  sourcesFor: string;
  /** {done}, {total} */
  searching: string;
  searchingOne: string;
  found: Plural;
  notHere: string;
  lastUsed: string;
  /** The player's Sources panel: the candidate that plays. */
  playingNow: string;
  possible: string;
  /** {format}: MKV, TS... */
  cannotPlay: string;
  cannotPlayThis: string;
  showMore: Plural;
  none: string;
  noneHint: string;
  addSource: string;
  addTitle: string;
  addBody: string;
  errors: Record<SourceErrorReason, string>;
}

export const strings: Dict<TitleStrings> = {
  en: {
    play: 'Play',
    playEpisode: 'Play {ep}',
    continue: 'Continue',
    startOver: 'Start over',
    continueEpisode: 'Continue {ep}',
    episodeCode: 'S{s} E{e}',
    left: '{t} left',
    sources: 'Sources',
    markWatched: 'Mark as watched',
    watched: 'Watched',
    addFavourite: 'Add to favourites',
    favourite: 'In favourites',
    season: 'Season {n}',
    episodesFailed: 'Could not load the episodes. Check the connection and try again.',
    retry: 'Try again',
    loadFailed: 'Could not load this title. Check the connection and try again.',
    missing: 'This title is not available.',
    cast: 'Cast',
    similar: 'More like this',
    airs: 'Coming {date}',
    sourcesFor: 'For {ep}',
    searching: 'Searching your sources: {done} of {total} done',
    searchingOne: 'Searching',
    found: { one: '{n} found', other: '{n} found' },
    notHere: 'Not found here',
    lastUsed: 'Last used',
    playingNow: 'Playing',
    possible: 'May be a different title',
    cannotPlay: 'This device cannot play {format} files',
    cannotPlayThis: 'This device cannot play this video',
    showMore: { one: 'Show 1 more', other: 'Show {n} more' },
    none: 'None of your sources has this title',
    noneHint: 'Add another source, or check back later.',
    addSource: 'Add a source',
    addTitle: 'No sources yet',
    addBody: 'Movies and series play from your own sources: an IPTV list, a media server or an add-on.',
    errors: {
      auth: 'Sign-in failed. Check this source in Settings.',
      expired: 'The subscription has expired.',
      unreachable: 'Did not answer. Try again later.',
      'not-a-source': 'This source does not work. Check it in Settings.',
      'blocked-here': 'This device cannot reach this source.',
      'app-only': 'This source works only in the Android and iPhone apps.',
      'no-streams': 'This add-on has no videos.',
      'not-ready': 'Its list has not loaded yet. It is searched again once it has.',
    },
    specials: 'Specials',
    trailer: 'Trailer',
    soundOn: 'Sound on',
    soundOff: 'Sound off',
    trailerFailed: "This trailer can't play here.",
  },
  it: {
    play: 'Riproduci',
    playEpisode: 'Riproduci {ep}',
    continue: 'Continua',
    startOver: 'Dall’inizio',
    continueEpisode: 'Continua {ep}',
    episodeCode: 'S{s} E{e}',
    left: 'Mancano {t}',
    sources: 'Fonti',
    markWatched: 'Segna come visto',
    watched: 'Visto',
    addFavourite: 'Aggiungi ai preferiti',
    favourite: 'Nei preferiti',
    season: 'Stagione {n}',
    episodesFailed: 'Impossibile caricare gli episodi. Controlla la connessione e riprova.',
    retry: 'Riprova',
    loadFailed: 'Impossibile caricare questo titolo. Controlla la connessione e riprova.',
    missing: 'Questo titolo non è disponibile.',
    cast: 'Cast',
    similar: 'Altri titoli simili',
    airs: 'Esce il {date}',
    sourcesFor: 'Per {ep}',
    searching: 'Ricerca nelle tue fonti: {done} di {total} completate',
    searchingOne: 'Ricerca in corso',
    found: { one: '{n} trovato', other: '{n} trovati' },
    notHere: 'Non trovato qui',
    lastUsed: 'Usato di recente',
    playingNow: 'In riproduzione',
    possible: 'Potrebbe essere un altro titolo',
    cannotPlay: 'Questo dispositivo non riproduce i file {format}',
    cannotPlayThis: 'Questo dispositivo non può riprodurre questo video',
    showMore: { one: 'Mostra 1 altro', other: 'Mostra altri {n}' },
    none: 'Nessuna delle tue fonti ha questo titolo',
    noneHint: 'Aggiungi un’altra fonte o riprova più tardi.',
    addSource: 'Aggiungi una fonte',
    addTitle: 'Ancora nessuna fonte',
    addBody: 'Film e serie si guardano dalle tue fonti: una lista IPTV, un media server o un add-on.',
    errors: {
      auth: 'Accesso non riuscito. Controlla questa fonte in Opzioni.',
      expired: 'L’abbonamento è scaduto.',
      unreachable: 'Non ha risposto. Riprova più tardi.',
      'not-a-source': 'Questa fonte non funziona. Controllala in Opzioni.',
      'blocked-here': 'Questo dispositivo non raggiunge questa fonte.',
      'app-only': 'Questa fonte funziona solo nelle app per Android e iPhone.',
      'no-streams': 'Questo add-on non ha video.',
      'not-ready': 'Il suo elenco non è ancora caricato. Verrà cercato di nuovo appena lo sarà.',
    },
    specials: 'Speciali',
    trailer: 'Trailer',
    soundOn: 'Attiva audio',
    soundOff: 'Disattiva audio',
    trailerFailed: 'Questo trailer non si può riprodurre qui.',
  },
};
