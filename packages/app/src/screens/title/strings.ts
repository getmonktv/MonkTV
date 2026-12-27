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
  sources: string;
  watched: string;
  addWatchlist: string;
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
  /** The same on a phone, where the years do not fit. */
  sagaSize: string;
  director: string;
  similar: string;
  /** {date}. Read aloud only: a calendar and the day are drawn. */
  airs: string;
  /** {done}, {total} */
  searching: string;
  /** The same, drawn under the ring. */
  count: string;
  notHere: string;
  lastUsed: string;
  /** The player's Sources panel: the candidate that plays. */
  playingNow: string;
  possible: string;
  /** Under a file the device cannot play; a press says why. */
  notPlayable: string;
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
    sources: 'Sources',
    watched: 'Watched',
    addWatchlist: 'Watchlist',
    addToList: 'Add to list',
    lists: 'Lists',
    streamsOn: 'Streams on {names}',
    justWatch: 'Data: JustWatch',
    season: 'Season {n}',
    episodesFailed: 'Episodes not loaded',
    holdEpisode: 'Hold for more options',
    retry: 'Try again',
    loadFailed: 'Title not loaded',
    missing: 'Title not available',
    cast: 'Cast',
    sagaNote: '{n} films · {years}',
    sagaSize: '{n} films',
    director: 'Director',
    similar: 'More like this',
    airs: 'Coming {date}',
    searching: 'Searching your sources: {done} of {total} done',
    count: '{done} of {total}',
    notHere: 'Not found',
    lastUsed: 'Last used',
    playingNow: 'Playing',
    possible: 'Maybe another title',
    notPlayable: 'Not playable',
    ready: 'Cached',
    waits: 'Downloads first',
    seedersOne: '{n} seeder',
    seedersOther: '{n} seeders',
    cannotPlay: 'This device cannot play {format} files',
    cannotPlayThis: 'This device cannot play this video',
    showMore: { one: 'Show 1 more', other: 'Show {n} more' },
    none: 'No source has it',
    addSource: 'Add source',
    addTitle: 'No sources yet',
    errors: {
      auth: 'Wrong sign-in details',
      expired: 'Subscription expired',
      unreachable: 'No answer',
      'not-a-source': 'Not a valid link',
      'blocked-here': 'Not reachable from here',
      'app-only': 'Not available here',
      'not-ready': 'List not ready yet',
    },
    specials: 'Specials',
    trailer: 'Trailer',
    closeTrailer: 'Close the trailer',
    trailerFailed: 'The trailer won’t play',
  },
  it: {
    play: 'Riproduci',
    playEpisode: 'Riproduci {ep}',
    continue: 'Riprendi',
    continueEpisode: 'Riprendi {ep}',
    sources: 'Fonti',
    watched: 'Visto',
    addWatchlist: 'Da guardare',
    addToList: 'Aggiungi a una lista',
    lists: 'Liste',
    streamsOn: 'In streaming su {names}',
    justWatch: 'Dati: JustWatch',
    season: 'Stagione {n}',
    episodesFailed: 'Episodi non caricati',
    holdEpisode: 'Tieni premuto per altre opzioni',
    retry: 'Riprova',
    loadFailed: 'Titolo non caricato',
    missing: 'Titolo non disponibile',
    cast: 'Cast',
    sagaNote: '{n} film · {years}',
    sagaSize: '{n} film',
    director: 'Regia',
    similar: 'Titoli simili',
    airs: 'Esce il {date}',
    searching: 'Ricerca nelle tue fonti: {done} di {total} completate',
    count: '{done} di {total}',
    notHere: 'Non trovato',
    lastUsed: 'Ultima usata',
    playingNow: 'In riproduzione',
    possible: 'Forse un altro titolo',
    notPlayable: 'Non riproducibile',
    ready: 'In cache',
    waits: 'Da scaricare',
    seedersOne: '{n} seeder',
    seedersOther: '{n} seeder',
    cannotPlay: 'Il dispositivo non legge i file {format}',
    cannotPlayThis: 'Il dispositivo non legge questo video',
    showMore: { one: 'Mostra 1 altro', other: 'Mostra altri {n}' },
    none: 'Nessuna fonte ce l’ha',
    addSource: 'Aggiungi fonte',
    addTitle: 'Ancora nessuna fonte',
    errors: {
      auth: 'Dati di accesso errati',
      expired: 'Abbonamento scaduto',
      unreachable: 'Non risponde',
      'not-a-source': 'Link non valido',
      'blocked-here': 'Non raggiungibile da qui',
      'app-only': 'Non disponibile qui',
      'not-ready': 'Elenco non ancora pronto',
    },
    specials: 'Speciali',
    trailer: 'Trailer',
    closeTrailer: 'Chiudi il trailer',
    trailerFailed: 'Il trailer non parte',
  },
};
