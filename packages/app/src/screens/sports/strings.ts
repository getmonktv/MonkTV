import type { Goal, Moment, Sport, SportEvent, StatId } from '@monktv/catalog';
import type { Dict } from '../../i18n';

export const strings: Dict<{
  title: string;
  all: string;
  sports: Record<Sport, string>;
  /** The followed teams' games, and the next game of those with none that day. */
  yours: string;
  next: string;
  final: string;
  /** Under a start after midnight, in a language with a 24-hour clock. */
  night: string;
  tbd: string;
  /** A row's half time, where there is room for a minute. */
  halftime: string;
  off: Record<NonNullable<SportEvent['off']>, string>;
  /** Under "Final" in a row: how it was won, and the two legs' goals. */
  how: Record<NonNullable<SportEvent['how']>, string>;
  aggRow: string;
  /** The same on the game's page. */
  wonOnPens: string;
  howLong: Record<NonNullable<SportEvent['how']>, string>;
  aggregate: string;
  /** After a scorer's minute; a red card's. */
  marks: Record<NonNullable<Goal['kind']> | 'red', string>;
  /** Tennis rounds, by ESPN's name (another shows as ESPN writes it). */
  rounds: Readonly<Record<string, string>>;
  /** A side's last results: won, drawn, lost. */
  form: Record<'W' | 'D' | 'L', string>;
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
  watchAgain: string;
  /** The channel of a game not on yet. */
  airsOn: string;
  findChannel: string;
  follow: string;
  unfollow: string;
  /** The one-time tip on a game's page: what a side's star does. */
  starHint: string;
  gone: string;
  lineups: string;
  noLineups: string;
  moments: string;
  stats: string;
  /** After a player's name in the timeline; a plain goal says who made the assist. */
  kinds: Record<Exclude<Moment['kind'], 'goal' | 'sub'>, string>;
  assist: string;
  inFor: string;
  statNames: Record<StatId, string>;
  table: string;
  /** Its heads: played, goal difference, points. */
  heads: [string, string, string];
  periods: string;
  sets: string;
  result: string;
  positions: string;
  fights: string;
  leaders: string;
  best: Record<'points' | 'rebounds' | 'assists', string>;
  matchFailed: string;
  empty: string;
  noFootball: string;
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
    yours: 'Your teams',
    next: 'Next',
    final: 'Final',
    night: '',
    tbd: 'Time not set',
    halftime: 'HT',
    off: { postponed: 'Postponed', canceled: 'Cancelled', suspended: 'Suspended', delayed: 'Delayed' },
    how: { aet: 'AET', pens: 'On pens', ot: 'Overtime', so: 'Shoot-out', ret: 'Retired', wo: 'Walkover' },
    aggRow: 'Agg. {a}–{b}',
    wonOnPens: '{team} win {a}–{b} on penalties',
    howLong: {
      aet: 'After extra time',
      pens: 'On penalties',
      ot: 'After overtime',
      so: 'After a shoot-out',
      ret: 'By retirement',
      wo: 'Walkover',
    },
    aggregate: 'Aggregate {a}–{b}',
    marks: { penalty: '(pen.)', 'own-goal': '(o.g.)', red: '(red)' },
    rounds: { 'Group Stage': 'Group', Quarterfinal: 'Quarter', Semifinal: 'Semi' },
    form: { W: 'W', D: 'D', L: 'L' },
    parts: {
      FP1: 'Practice 1',
      FP2: 'Practice 2',
      FP3: 'Practice 3',
      Qual: 'Qualifying',
      SS: 'Sprint qualifying',
      SR: 'Sprint',
      Race: 'Race',
    },
    leagues: {},
    more: '+{n}',
    hint: 'Hold a game for its details',
    hintTv: 'Hold OK on a game for its details',
    watchOn: 'Watch on {channel}',
    watchAgain: 'Watch again on {channel}',
    airsOn: 'On {channel}',
    findChannel: 'Find a channel',
    follow: 'Follow {team}',
    unfollow: 'Stop following {team}',
    starHint: 'Star a team and its games come first',
    gone: 'This game is no longer listed.',
    lineups: 'Line-ups',
    noLineups: 'The line-ups come out about an hour before kick-off.',
    moments: 'Timeline',
    stats: 'Stats',
    kinds: { penalty: 'penalty', 'own-goal': 'own goal', yellow: 'booked', red: 'sent off' },
    assist: 'assist {name}',
    inFor: 'for {name}',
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
    table: 'Table',
    heads: ['P', 'GD', 'Pts'],
    periods: 'By period',
    sets: 'Sets',
    result: 'Result',
    positions: 'Positions',
    fights: 'Fights',
    leaders: 'Top players',
    best: { points: 'Points', rebounds: 'Rebounds', assists: 'Assists' },
    matchFailed: 'The details of this game did not load.',
    empty: 'No games on this day.',
    noFootball: 'Football did not load.',
    failed: 'The results did not load. Check the connection and try again.',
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
    yours: 'Le tue squadre',
    next: 'Prossime',
    final: 'Finita',
    night: 'notte',
    tbd: 'Orario da definire',
    halftime: 'Int.',
    off: { postponed: 'Rinviata', canceled: 'Annullata', suspended: 'Sospesa', delayed: 'In ritardo' },
    how: { aet: 'D.t.s.', pens: 'Ai rigori', ot: 'Suppl.', so: 'Rigori', ret: 'Ritiro', wo: 'Walkover' },
    aggRow: 'Tot. {a}–{b}',
    wonOnPens: '{team} vince {a}–{b} ai rigori',
    howLong: {
      aet: 'Dopo i supplementari',
      pens: 'Ai rigori',
      ot: 'Dopo i supplementari',
      so: 'Dopo i rigori',
      ret: 'Per ritiro',
      wo: 'Walkover',
    },
    aggregate: 'Totale {a}–{b}',
    marks: { penalty: '(rig.)', 'own-goal': '(aut.)', red: '(esp.)' },
    rounds: {
      'Group Stage': 'Gironi',
      'Round 1': '1° turno',
      'Round 2': '2° turno',
      'Round 3': '3° turno',
      'Round 4': 'Ottavi',
      Quarterfinal: 'Quarti',
      Semifinal: 'Semifinale',
      Final: 'Finale',
    },
    form: { W: 'V', D: 'N', L: 'P' },
    parts: {
      FP1: 'Libere 1',
      FP2: 'Libere 2',
      FP3: 'Libere 3',
      Qual: 'Qualifiche',
      SS: 'Qualifiche sprint',
      SR: 'Sprint',
      Race: 'Gara',
    },
    leagues: {
      'soccer/uefa.champions_qual': 'Preliminari Champions League',
      'soccer/uefa.europa_qual': 'Preliminari Europa League',
      'soccer/uefa.europa.conf_qual': 'Preliminari Conference League',
      'soccer/uefa.super_cup': 'Supercoppa europea',
      'soccer/uefa.euro': 'Europei',
      'soccer/uefa.euroq': 'Qualificazioni Europei',
      'soccer/fifa.world': 'Mondiali',
      'soccer/fifa.worldq.uefa': 'Qualificazioni Mondiali',
      'soccer/fifa.cwc': 'Mondiale per club',
      'soccer/fifa.friendly': 'Amichevoli',
      'soccer/uefa.wchampions': 'Champions League femminile',
      'soccer/eng.fa': 'FA Cup',
      'soccer/esp.copa_del_rey': 'Coppa del Re',
      'soccer/esp.super_cup': 'Supercoppa di Spagna',
      'soccer/ger.dfb_pokal': 'Coppa di Germania',
      'soccer/fra.coupe_de_france': 'Coppa di Francia',
      'soccer/bel.1': 'Pro League belga',
      'soccer/sco.1': 'Premiership scozzese',
      'soccer/ksa.1': 'Saudi Pro League',
      'racing/f1': 'Formula 1',
      'rugby/180659': 'Sei Nazioni',
      'rugby/164205': 'Coppa del Mondo di rugby',
    },
    more: '+{n}',
    hint: 'Tieni premuta una partita per i dettagli',
    hintTv: 'Tieni premuto OK su una partita per i dettagli',
    watchOn: 'Guarda su {channel}',
    watchAgain: 'Rivedi su {channel}',
    airsOn: 'Su {channel}',
    findChannel: 'Cerca un canale',
    follow: 'Segui {team}',
    unfollow: 'Non seguire più {team}',
    starHint: 'Metti la stella a una squadra: le sue partite vengono prima',
    gone: 'Questa partita non è più in elenco.',
    lineups: 'Formazioni',
    noLineups: 'Le formazioni escono circa un’ora prima del calcio d’inizio.',
    moments: 'Cronaca',
    stats: 'Statistiche',
    kinds: { penalty: 'su rigore', 'own-goal': 'autogol', yellow: 'ammonizione', red: 'espulsione' },
    assist: 'assist {name}',
    inFor: 'per {name}',
    statNames: {
      possession: 'Possesso palla',
      shots: 'Tiri',
      onTarget: 'Tiri in porta',
      corners: 'Calci d’angolo',
      fouls: 'Falli',
      offsides: 'Fuorigioco',
      saves: 'Parate',
      yellow: 'Ammonizioni',
      red: 'Espulsioni',
    },
    table: 'Classifica',
    heads: ['G', 'DR', 'Pt'],
    periods: 'Per periodo',
    sets: 'Set',
    result: 'Classifica',
    positions: 'Posizioni',
    fights: 'Incontri',
    leaders: 'I migliori',
    best: { points: 'Punti', rebounds: 'Rimbalzi', assists: 'Assist' },
    matchFailed: 'I dettagli della partita non si sono caricati.',
    empty: 'Nessuna partita in questo giorno.',
    noFootball: 'Il calcio non si è caricato.',
    failed: 'I risultati non si sono caricati. Controlla la connessione e riprova.',
    retry: 'Riprova',
    credit: 'Risultati: ESPN',
  },
};
