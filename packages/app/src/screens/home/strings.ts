import type { MediaType } from '@monktv/catalog';
import type { Dict } from '../../i18n';

type Sort = 'popular' | 'rated' | 'newest';

export const strings: Dict<{
  play: string;
  resume: string;
  moreInfo: string;
  continueWatching: string;
  removeContinue: string;
  favouriteChannels: string;
  live: string;
  episode: string;
  catalogFailed: string;
  sourceGone: string;
  resumeEp: string;
  playEp: string;
  nextEpisode: string;
  minLeft: string;
  heroPage: string;
  startTitle: string;
  startBody: string;
  startAdd: string;
  startLater: string;
  /** A custom row's name when nothing narrows it. */
  rowName: Record<MediaType, Record<Sort, string>>;
}> = {
  en: {
    play: 'Play',
    resume: 'Resume',
    moreInfo: 'More info',
    continueWatching: 'Continue watching',
    removeContinue: 'Remove from Continue watching',
    favouriteChannels: 'Favourite channels',
    live: 'Live',
    episode: 'S{s} E{e}',
    catalogFailed: 'The catalogue did not load. Check the connection, then open Home again.',
    sourceGone: 'The source of this channel was removed. Add it again in Settings.',
    resumeEp: 'Resume · {ep}',
    playEp: 'Play · {ep}',
    nextEpisode: 'Next episode',
    minLeft: '{n} min left',
    heroPage: 'Title {n} of {total}',
    startTitle: 'Get started',
    startBody: 'Add a playlist, a panel, a server or an add-on to play what you see here.',
    startAdd: 'Add a source',
    startLater: 'Not now',
    rowName: {
      movie: { popular: 'Most popular movies', rated: 'Best rated movies', newest: 'Newest movies' },
      series: { popular: 'Most popular series', rated: 'Best rated series', newest: 'Newest series' },
    },
  },
  it: {
    play: 'Riproduci',
    resume: 'Riprendi',
    moreInfo: 'Altre info',
    continueWatching: 'Continua a guardare',
    removeContinue: 'Rimuovi da Continua a guardare',
    favouriteChannels: 'Canali preferiti',
    live: 'Diretta',
    episode: 'S{s} E{e}',
    catalogFailed: 'Il catalogo non si è caricato. Controlla la connessione, poi riapri la Home.',
    sourceGone: 'La fonte di questo canale è stata rimossa. Aggiungila di nuovo in Opzioni.',
    resumeEp: 'Riprendi · {ep}',
    playEp: 'Riproduci · {ep}',
    nextEpisode: 'Prossimo episodio',
    minLeft: 'ancora {n} min',
    heroPage: 'Titolo {n} di {total}',
    startTitle: 'Inizia',
    startBody: 'Aggiungi una playlist, un pannello, un server o un add-on per guardare quello che vedi qui.',
    startAdd: 'Aggiungi una fonte',
    startLater: 'Non ora',
    rowName: {
      movie: { popular: 'Film più popolari', rated: 'Film più votati', newest: 'Film più recenti' },
      series: { popular: 'Serie più popolari', rated: 'Serie più votate', newest: 'Serie più recenti' },
    },
  },
};
