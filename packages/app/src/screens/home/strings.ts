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
  retry: string;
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
    catalogFailed: 'Catalogue not loaded',
    retry: 'Try again',
    sourceGone: 'Source removed',
    resumeEp: 'Resume {ep}',
    playEp: 'Play {ep}',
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
    catalogFailed: 'Catalogo non caricato',
    retry: 'Riprova',
    sourceGone: 'Fonte rimossa',
    resumeEp: 'Riprendi {ep}',
    playEp: 'Riproduci {ep}',
    heroPage: 'Titolo {n} di {total}',
  },
};
