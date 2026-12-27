import type { Dict } from '../../i18n';
import type { Kind, Sort } from './model';

export const strings: Dict<{
  trending: string;
  popular: string;
  newReleases: string;
  airing: string;
  rated: string;
  viewAll: string;
  /** Search's Type switch; Channels is its last option where a source has live channels. */
  kinds: Record<Kind | 'channels', string>;
  sort: string;
  sorts: Record<Sort, string>;
  genre: string;
  /** Genres: titles with every one, or with at least one. */
  all: string;
  some: string;
  rating: string;
  from: string;
  to: string;
  votes: string;
  /** A score range: {from} and {to}. */
  range: string;
  /** The chip with votes set: at least {n}. */
  votesOver: string;
  year: string;
  /** A decade: {n} is its first year. */
  decade: string;
  decadeLabel: string;
  exactYear: string;
  age: string;
  language: string;
  /** Its chip. */
  languageChip: string;
  languages: Record<string, string>;
  hideWatched: string;
  clear: string;
  any: string;
  /** At least {n} (votes). */
  atLeast: string;
  retry: string;
  loadMore: string;
  catalogFailed: string;
  noMatch: string;
  failed: string;
}> = {
  en: {
    trending: 'Trending',
    popular: 'Popular',
    newReleases: 'New releases',
    airing: 'On the air',
    rated: 'Top rated',
    viewAll: 'View all',
    kinds: { movie: 'Movies', series: 'Series', anime: 'Anime', channels: 'Channels' },
    sort: 'Sort',
    sorts: { popular: 'Popular', rated: 'Top rated', newest: 'Newest' },
    genre: 'Genre',
    all: 'With all of these',
    some: 'With any of these',
    rating: 'Rating',
    from: 'From',
    to: 'Up to',
    votes: 'Minimum votes',
    range: '{from}–{to}',
    votesOver: '{n}+ votes',
    year: 'Year',
    decade: '{n}s',
    decadeLabel: 'Decade',
    exactYear: 'Exact year',
    age: 'Age rating',
    language: 'Original language',
    languageChip: 'Language',
    languages: {
      ja: 'Japanese',
      ko: 'Korean',
      hi: 'Hindi',
      it: 'Italian',
      en: 'English',
      es: 'Spanish',
      fr: 'French',
    },
    hideWatched: 'Hide watched',
    clear: 'Clear filters',
    any: 'Any',
    atLeast: '{n}+',
    retry: 'Try again',
    loadMore: 'Load more',
    catalogFailed: 'Catalogue not loaded',
    noMatch: 'No titles',
    failed: 'Titles not loaded',
  },
  it: {
    trending: 'Di tendenza',
    popular: 'Popolari',
    newReleases: 'Nuove uscite',
    airing: 'In onda',
    rated: 'Più votati',
    viewAll: 'Vedi tutti',
    kinds: { movie: 'Film', series: 'Serie', anime: 'Anime', channels: 'Canali' },
    sort: 'Ordina',
    sorts: { popular: 'Popolari', rated: 'Più votati', newest: 'Più recenti' },
    genre: 'Genere',
    all: 'Con tutti questi',
    some: 'Con almeno uno',
    rating: 'Voto',
    from: 'Da',
    to: 'Fino a',
    votes: 'Voti minimi',
    range: '{from}–{to}',
    votesOver: '{n}+ voti',
    year: 'Anno',
    decade: 'Anni {n}',
    decadeLabel: 'Decennio',
    exactYear: 'Anno esatto',
    age: 'Fascia d’età',
    language: 'Lingua originale',
    languageChip: 'Lingua',
    languages: {
      ja: 'Giapponese',
      ko: 'Coreano',
      hi: 'Hindi',
      it: 'Italiano',
      en: 'Inglese',
      es: 'Spagnolo',
      fr: 'Francese',
    },
    hideWatched: 'Nascondi visti',
    clear: 'Azzera filtri',
    any: 'Qualsiasi',
    atLeast: '{n}+',
    retry: 'Riprova',
    loadMore: 'Carica altri',
    catalogFailed: 'Catalogo non caricato',
    noMatch: 'Nessun titolo',
    failed: 'Titoli non caricati',
  },
};
