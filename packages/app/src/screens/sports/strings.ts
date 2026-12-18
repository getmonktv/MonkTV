import type { Sport } from '@monktv/catalog';
import type { Dict } from '../../i18n';

export const strings: Dict<{
  title: string;
  all: string;
  sports: Record<Sport, string>;
  live: string;
  later: string;
  ended: string;
  final: string;
  off: string;
  more: string;
  finding: string;
  empty: string;
  failed: string;
  retry: string;
  credit: string;
}> = {
  en: {
    title: 'Sport',
    all: 'All',
    sports: {
      soccer: 'Football',
      basketball: 'Basketball',
      football: 'American football',
      hockey: 'Hockey',
      baseball: 'Baseball',
      motor: 'Motorsport',
      mma: 'MMA',
      tennis: 'Tennis',
      golf: 'Golf',
      rugby: 'Rugby',
      cricket: 'Cricket',
    },
    live: 'Live now',
    later: 'Later',
    ended: 'Ended',
    final: 'Final',
    off: 'Postponed',
    more: '+{n}',
    finding: 'Looking for the games in your guides…',
    empty: 'No games today.',
    failed: 'The results did not load: ESPN, which gives them, does not answer. Check the connection and try again.',
    retry: 'Try again',
    credit: 'Results: ESPN',
  },
  it: {
    title: 'Sport',
    all: 'Tutti',
    sports: {
      soccer: 'Calcio',
      basketball: 'Basket',
      football: 'Football americano',
      hockey: 'Hockey',
      baseball: 'Baseball',
      motor: 'Motori',
      mma: 'MMA',
      tennis: 'Tennis',
      golf: 'Golf',
      rugby: 'Rugby',
      cricket: 'Cricket',
    },
    live: 'In diretta',
    later: 'Più tardi',
    ended: 'Finite',
    final: 'Finita',
    off: 'Rinviata',
    more: '+{n}',
    finding: 'Cerco le partite nelle tue guide…',
    empty: 'Nessuna partita oggi.',
    failed:
      'I risultati non si sono caricati: ESPN, che li fornisce, non risponde. Controlla la connessione e riprova.',
    retry: 'Riprova',
    credit: 'Risultati: ESPN',
  },
};
