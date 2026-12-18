import type { Moment, Sport, SportEvent, StatId } from '@monktv/catalog';
import type { Dict } from '../../i18n';

export const strings: Dict<{
  title: string;
  all: string;
  sports: Record<Sport, string>;
  live: string;
  later: string;
  ended: string;
  final: string;
  off: Record<NonNullable<SportEvent['off']>, string>;
  /** A race weekend's sessions, by ESPN's abbreviation (another shows as ESPN writes it). */
  parts: Readonly<Record<string, string>>;
  /** Competitions' names where the language has its own, by id. */
  leagues: Readonly<Record<string, string>>;
  more: string;
  /** The one-time tip on the page: what a held OK (a held finger) does. */
  hint: string;
  hintTv: string;
  /** The match page. */
  watchOn: string;
  findChannel: string;
  lineups: string;
  noLineups: string;
  moments: string;
  stats: string;
  kinds: Record<Moment['kind'], string>;
  inFor: string;
  statNames: Record<StatId, string>;
  matchFailed: string;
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
    off: { postponed: 'Postponed', canceled: 'Canceled', suspended: 'Suspended', delayed: 'Delayed' },
    parts: { FP1: 'Practice 1', FP2: 'Practice 2', FP3: 'Practice 3', Qual: 'Qualifying', Race: 'Race' },
    leagues: {},
    more: '+{n}',
    hint: 'Hold a game for its line-ups, what happened and the numbers.',
    hintTv: 'Hold OK on a game for its line-ups, what happened and the numbers.',
    watchOn: 'Watch on {channel}',
    findChannel: 'Find a channel',
    lineups: 'Line-ups',
    noLineups: 'The line-ups come out about an hour before kick-off.',
    moments: 'What happened',
    stats: 'Numbers',
    kinds: {
      goal: 'Goal',
      penalty: 'Penalty',
      'own-goal': 'Own goal',
      yellow: 'Yellow card',
      red: 'Red card',
      sub: 'Substitution',
    },
    inFor: 'on for {name}',
    statNames: {
      possession: 'Possession',
      shots: 'Shots',
      onTarget: 'On target',
      corners: 'Corners',
      fouls: 'Fouls',
      offsides: 'Offsides',
      saves: 'Saves',
      yellow: 'Yellow cards',
      red: 'Red cards',
    },
    matchFailed: 'The details of this game did not load.',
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
    off: { postponed: 'Rinviata', canceled: 'Annullata', suspended: 'Sospesa', delayed: 'In ritardo' },
    parts: { FP1: 'Libere 1', FP2: 'Libere 2', FP3: 'Libere 3', Qual: 'Qualifiche', Race: 'Gara' },
    leagues: {
      'soccer/uefa.super_cup': 'Supercoppa UEFA',
      'soccer/uefa.euro': 'Europei',
      'soccer/fifa.world': 'Mondiali',
      'soccer/fifa.worldq.uefa': 'Qualificazioni Mondiali',
      'soccer/fifa.cwc': 'Mondiale per club',
      'soccer/fifa.friendly': 'Amichevoli',
      'soccer/uefa.wchampions': 'Champions League femminile',
      'soccer/eng.fa': 'FA Cup',
      'soccer/esp.copa_del_rey': 'Coppa del Re',
      'soccer/ger.dfb_pokal': 'Coppa di Germania',
      'soccer/bel.1': 'Pro League belga',
      'soccer/sco.1': 'Premiership scozzese',
      'soccer/ksa.1': 'Saudi Pro League',
      'racing/f1': 'Formula 1',
      'rugby/180659': 'Sei Nazioni',
      'rugby/164205': 'Coppa del Mondo di rugby',
    },
    more: '+{n}',
    hint: 'Tieni premuta una partita per formazioni, cronaca e statistiche.',
    hintTv: 'Tieni premuto OK su una partita per formazioni, cronaca e statistiche.',
    watchOn: 'Guarda su {channel}',
    findChannel: 'Cerca un canale',
    lineups: 'Formazioni',
    noLineups: "Le formazioni escono circa un'ora prima del calcio d'inizio.",
    moments: 'Cronaca',
    stats: 'Statistiche',
    kinds: {
      goal: 'Gol',
      penalty: 'Rigore',
      'own-goal': 'Autogol',
      yellow: 'Ammonizione',
      red: 'Espulsione',
      sub: 'Sostituzione',
    },
    inFor: 'entra per {name}',
    statNames: {
      possession: 'Possesso palla',
      shots: 'Tiri',
      onTarget: 'Tiri in porta',
      corners: "Calci d'angolo",
      fouls: 'Falli',
      offsides: 'Fuorigioco',
      saves: 'Parate',
      yellow: 'Ammonizioni',
      red: 'Espulsioni',
    },
    matchFailed: 'I dettagli della partita non si sono caricati.',
    empty: 'Nessuna partita oggi.',
    failed:
      'I risultati non si sono caricati: ESPN, che li fornisce, non risponde. Controlla la connessione e riprova.',
    retry: 'Riprova',
    credit: 'Risultati: ESPN',
  },
};
