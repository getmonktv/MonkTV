import type { Dict } from '../../i18n';

export const strings: Dict<{
  play: string;
  resume: string;
  moreInfo: string;
  continueWatching: string;
  favouriteChannels: string;
  live: string;
  episode: string;
  catalogFailed: string;
  sourceGone: string;
  resumeEp: string;
  minLeft: string;
  heroPage: string;
}> = {
  en: {
    play: 'Play',
    resume: 'Resume',
    moreInfo: 'More info',
    continueWatching: 'Continue watching',
    favouriteChannels: 'Favourite channels',
    live: 'Live',
    episode: 'S{s} E{e}',
    catalogFailed: 'The catalogue did not load. Check the connection, then open Home again.',
    sourceGone: 'The source of this channel was removed. Add it again in Settings.',
    resumeEp: 'Resume · {ep}',
    minLeft: '{n} min left',
    heroPage: 'Title {n} of {total}',
  },
  it: {
    play: 'Riproduci',
    resume: 'Riprendi',
    moreInfo: 'Altre info',
    continueWatching: 'Continua a guardare',
    favouriteChannels: 'Canali preferiti',
    live: 'Diretta',
    episode: 'S{s} E{e}',
    catalogFailed: 'Il catalogo non si è caricato. Controlla la connessione, poi riapri la Home.',
    sourceGone: 'La fonte di questo canale è stata rimossa. Aggiungila di nuovo in Opzioni.',
    resumeEp: 'Riprendi · {ep}',
    minLeft: 'ancora {n} min',
    heroPage: 'Titolo {n} di {total}',
  },
};
