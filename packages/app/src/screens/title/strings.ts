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
  closeTrailer: string;
  trailerFailed: string;
  play: string;
  /** {ep}: the episode code. */
  playEpisode: string;
  continue: string;
  /** {ep}: the episode code. */
  continueEpisode: string;
  /** {t}: a duration. */
  left: string;
  sources: string;
  markWatched: string;
  markUnwatched: string;
  watched: string;
  addWatchlist: string;
  inWatchlist: string;
  addToList: string;
  /** The same on a touch tile, whose words fit one line. */
  lists: string;
  streamsOn: string;
  justWatch: string;
  /** {n}: the season number. */
  season: string;
  episodesFailed: string;
  /** A phone's held row, told once. */
  holdEpisode: string;
  retry: string;
  loadFailed: string;
  missing: string;
  cast: string;
  /** The saga's row: "3 films · 2001–2003". */
  sagaNote: string;
  director: string;
  similar: string;
  /** {date} */
  /** Read aloud only: the row shows a calendar and the day. */
  airs: string;
  /** {ep}: the episode code and name. */
  sourcesFor: string;
  /** {done}, {total} */
  searching: string;
  searchingOne: string;
  notHere: string;
  lastUsed: string;
  /** The player's Sources panel: the candidate that plays. */
  playingNow: string;
  possible: string;
  /** A source's state on the user's download service, and a torrent's seeders ({n}). */
  ready: string;
  waits: string;
  seedersOne: string;
  seedersOther: string;
  /** {format}: MKV, TS... */
  cannotPlay: string;
  cannotPlayThis: string;
  showMore: Plural;
  none: string;
  noneHint: string;
  addSource: string;
  addTitle: string;
  errors: Record<SourceErrorReason, string>;
}

export const strings: Dict<TitleStrings> = {
  en: {
    play: 'Play',
    playEpisode: 'Play {ep}',
    continue: 'Resume',
    continueEpisode: 'Resume {ep}',
    left: '{t} left',
    sources: 'Sources',
    markWatched: 'Mark as watched',
    markUnwatched: 'Mark as not watched',
    watched: 'Watched',
    addWatchlist: 'Watchlist',
    inWatchlist: 'In Watchlist',
    addToList: 'Add to list',
    lists: 'Lists',
    streamsOn: 'Streams on {names}',
    justWatch: 'Data: JustWatch',
    season: 'Season {n}',
    episodesFailed: 'Could not load the episodes. Check the connection and try again.',
    holdEpisode: 'Hold an episode for more options',
    retry: 'Try again',
    loadFailed: 'Could not load this title. Check the connection and try again.',
    missing: 'This title is not available.',
    cast: 'Cast',
    sagaNote: '{n} films · {years}',
    director: 'Director',
    similar: 'More like this',
    airs: 'Coming {date}',
    sourcesFor: 'For {ep}',
    searching: 'Searching your sources: {done} of {total} done',
    searchingOne: 'Searching',
    notHere: 'Not found here',
    lastUsed: 'Last used',
    playingNow: 'Playing',
    possible: 'May be a different title',
    ready: 'Cached',
    waits: 'Downloads first',
    seedersOne: '{n} seeder',
    seedersOther: '{n} seeders',
    cannotPlay: 'This device cannot play {format} files',
    cannotPlayThis: 'This device cannot play this video',
    showMore: { one: 'Show 1 more', other: 'Show {n} more' },
    none: 'None of your sources has this title',
    noneHint: 'Add another source, or check back later.',
    addSource: 'Add a source',
    addTitle: 'No sources yet',
    errors: {
      auth: 'Sign-in failed. Check this source in Settings.',
      expired: 'The subscription has expired.',
      unreachable: 'Did not answer. Try again later.',
      'not-a-source': 'This source does not work. Check it in Settings.',
      'blocked-here': 'This device cannot reach this source.',
      'app-only': 'This source does not work in this version of the app.',
      'not-ready': 'Its list has not loaded yet.',
    },
    specials: 'Specials',
    trailer: 'Trailer',
    closeTrailer: 'Close the trailer',
    trailerFailed: 'This trailer cannot play here.',
  },
  it: {
    play: 'Riproduci',
    playEpisode: 'Riproduci {ep}',
    continue: 'Riprendi',
    continueEpisode: 'Riprendi {ep}',
    left: 'Mancano {t}',
    sources: 'Fonti',
    markWatched: 'Segna come visto',
    markUnwatched: 'Segna come non visto',
    watched: 'Visto',
    addWatchlist: 'Da guardare',
    inWatchlist: 'Nella lista',
    addToList: 'Aggiungi a una lista',
    lists: 'Liste',
    streamsOn: 'In streaming su {names}',
    justWatch: 'Dati: JustWatch',
    season: 'Stagione {n}',
    episodesFailed: 'Impossibile caricare gli episodi. Controlla la connessione e riprova.',
    holdEpisode: 'Tieni premuto un episodio per altre opzioni',
    retry: 'Riprova',
    loadFailed: 'Impossibile caricare questo titolo. Controlla la connessione e riprova.',
    missing: 'Questo titolo non è disponibile.',
    cast: 'Cast',
    sagaNote: '{n} film · {years}',
    director: 'Regia',
    similar: 'Altri titoli simili',
    airs: 'Esce il {date}',
    sourcesFor: 'Per {ep}',
    searching: 'Ricerca nelle tue fonti: {done} di {total} completate',
    searchingOne: 'Ricerca in corso',
    notHere: 'Non trovato qui',
    lastUsed: 'Usato di recente',
    playingNow: 'In riproduzione',
    possible: 'Potrebbe essere un altro titolo',
    ready: 'In cache',
    waits: 'Da scaricare',
    seedersOne: '{n} seeder',
    seedersOther: '{n} seeder',
    cannotPlay: 'Questo dispositivo non riproduce i file {format}',
    cannotPlayThis: 'Questo dispositivo non può riprodurre questo video',
    showMore: { one: 'Mostra 1 altro', other: 'Mostra altri {n}' },
    none: 'Nessuna delle tue fonti ha questo titolo',
    noneHint: 'Aggiungi un’altra fonte o riprova più tardi.',
    addSource: 'Aggiungi una fonte',
    addTitle: 'Ancora nessuna fonte',
    errors: {
      auth: 'Accesso non riuscito. Controlla questa fonte nelle Impostazioni.',
      expired: 'L’abbonamento è scaduto.',
      unreachable: 'Non ha risposto. Riprova più tardi.',
      'not-a-source': 'Questa fonte non funziona. Controllala nelle Impostazioni.',
      'blocked-here': 'Questo dispositivo non raggiunge questa fonte.',
      'app-only': 'Questa fonte non funziona in questa versione dell’app.',
      'not-ready': 'Il suo elenco non è ancora pronto.',
    },
    specials: 'Speciali',
    trailer: 'Trailer',
    closeTrailer: 'Chiudi il trailer',
    trailerFailed: 'Questo trailer non si può riprodurre qui.',
  },
};
