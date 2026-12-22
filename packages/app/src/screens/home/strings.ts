import type { Dict } from '../../i18n';

export const strings: Dict<{
  play: string;
  resume: string;
  moreInfo: string;
  continueWatching: string;
  favouriteChannels: string;
  myList: string;
  services: string;
  live: string;
  catalogFailed: string;
  sourceGone: string;
  resumeEp: string;
  playEp: string;
  heroPage: string;
}> = {
  en: {
    play: 'Play',
    resume: 'Resume',
    moreInfo: 'More info',
    continueWatching: 'Continue watching',
    favouriteChannels: 'Favourite channels',
    myList: 'Watchlist',
    services: 'Streaming services',
    live: 'Live',
    catalogFailed: 'The catalogue did not load. Check the connection, then open Home again.',
    sourceGone: 'The source of this channel was removed. Add it again in Settings.',
    resumeEp: 'Resume · {ep}',
    playEp: 'Play · {ep}',
    heroPage: 'Title {n} of {total}',
  },
  it: {
    play: 'Riproduci',
    resume: 'Riprendi',
    moreInfo: 'Altre info',
    continueWatching: 'Continua a guardare',
    favouriteChannels: 'Canali preferiti',
    myList: 'Da guardare',
    services: 'Servizi di streaming',
    live: 'Diretta',
    catalogFailed: 'Il catalogo non si è caricato. Controlla la connessione, poi riapri la Home.',
    sourceGone: 'La fonte di questo canale è stata rimossa. Aggiungila di nuovo nelle Impostazioni.',
    resumeEp: 'Riprendi · {ep}',
    playEp: 'Riproduci · {ep}',
    heroPage: 'Titolo {n} di {total}',
  },
};
