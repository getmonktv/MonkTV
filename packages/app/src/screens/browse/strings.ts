import type { Dict } from '../../i18n';
import type { Kind, Sort } from './model';

export const strings: Dict<{
  trending: string;
  popular: string;
  newReleases: string;
  airing: string;
  rated: string;
  viewAll: string;
  filters: string;
  kinds: Record<Kind, string>;
  sort: string;
  sorts: Record<Sort, string>;
  genre: string;
  /** Genres: titles with every one, or with at least one. */
  all: string;
  some: string;
  genreHint: string;
  rating: string;
  from: string;
  to: string;
  votes: string;
  /** A score range: {from} and {to}. */
  range: string;
  ratingHint: string;
  year: string;
  /** A decade: {n} is its first year. */
  decade: string;
  decadeLabel: string;
  exactYear: string;
  yearHint: string;
  age: string;
  ageHint: string;
  language: string;
  languages: Record<string, string>;
  languageHint: string;
  hideWatched: string;
  clear: string;
  any: string;
  /** At least {n} (votes). */
  atLeast: string;
  panelHint: string;
  retry: string;
  loadMore: string;
  catalogFailed: string;
  empty: string;
  noMatch: string;
  failed: string;
  searchMovies: string;
  searchSeries: string;
  noMovies: string;
  noSeries: string;
  everywhere: string;
}> = {
  en: {
    trending: 'Trending',
    popular: 'Popular',
    newReleases: 'New releases',
    airing: 'Airing now',
    rated: 'Top rated',
    viewAll: 'View all',
    filters: 'Filters',
    kinds: { movie: 'Movies', series: 'Series', anime: 'Anime' },
    sort: 'Sort',
    sorts: { popular: 'Popular', rated: 'Top rated', newest: 'Newest' },
    genre: 'Genre',
    all: 'All of them',
    some: 'Any of them',
    genreHint: 'All of them: titles with every genre ticked. Any of them: with at least one.',
    rating: 'Rating',
    from: 'From',
    to: 'Up to',
    votes: 'Minimum votes',
    range: '{from} – {to}',
    ratingHint: 'A high vote floor hides new releases.',
    year: 'Year',
    decade: '{n}s',
    decadeLabel: 'Decade',
    exactYear: 'Exact year',
    yearHint: 'The decade filters on its own; the exact year narrows it.',
    age: 'Age rating',
    ageHint: 'Movies only: TMDB has no age ratings for series.',
    language: 'Language',
    languages: {
      ja: 'Japanese',
      ko: 'Korean',
      hi: 'Hindi',
      it: 'Italian',
      en: 'English',
      es: 'Spanish',
      fr: 'French',
    },
    languageHint: 'The language a title was made in, not the app’s.',
    hideWatched: 'Hide watched',
    clear: 'Clear filters',
    any: 'Any',
    atLeast: '{n}+',
    panelHint: 'The list changes as you choose.',
    retry: 'Could not load titles · Retry',
    loadMore: 'Load more',
    catalogFailed: 'The catalog did not answer. Check the connection, then open this page again.',
    empty: 'This list is empty.',
    noMatch: 'No titles match these filters. Change or clear them.',
    failed: 'This list did not load. Check the connection, then open it again.',
    searchMovies: 'Search movies',
    searchSeries: 'Search series',
    noMovies: 'No movies match “{q}”.',
    noSeries: 'No series match “{q}”.',
    everywhere: 'Search “{q}” everywhere',
  },
  it: {
    trending: 'Di tendenza',
    popular: 'Popolari',
    newReleases: 'Nuove uscite',
    airing: 'In onda ora',
    rated: 'I più votati',
    viewAll: 'Vedi tutti',
    filters: 'Filtri',
    kinds: { movie: 'Film', series: 'Serie', anime: 'Anime' },
    sort: 'Ordina',
    sorts: { popular: 'Popolari', rated: 'Più votati', newest: 'Più recenti' },
    genre: 'Genere',
    all: 'Tutti',
    some: 'Almeno uno',
    genreHint: 'Tutti: titoli con ogni genere scelto. Almeno uno: con uno di essi.',
    rating: 'Voto',
    from: 'Da',
    to: 'Fino a',
    votes: 'Voti minimi',
    range: '{from} – {to}',
    ratingHint: 'Molti voti minimi nascondono le nuove uscite.',
    year: 'Anno',
    decade: 'Anni {n}',
    decadeLabel: 'Decennio',
    exactYear: 'Anno esatto',
    yearHint: 'Il decennio basta da solo; l’anno esatto lo restringe.',
    age: 'Età',
    ageHint: 'Solo film: TMDB non ha divieti per le serie.',
    language: 'Lingua',
    languages: {
      ja: 'Giapponese',
      ko: 'Coreano',
      hi: 'Hindi',
      it: 'Italiano',
      en: 'Inglese',
      es: 'Spagnolo',
      fr: 'Francese',
    },
    languageHint: 'La lingua in cui è stato girato un titolo, non quella dell’app.',
    hideWatched: 'Nascondi visti',
    clear: 'Azzera filtri',
    any: 'Tutti',
    atLeast: '{n}+',
    panelHint: 'L’elenco cambia mentre scegli.',
    retry: 'Titoli non caricati · Riprova',
    loadMore: 'Carica altri',
    catalogFailed: 'Il catalogo non ha risposto. Controlla la connessione, poi riapri questa pagina.',
    empty: 'Questo elenco è vuoto.',
    noMatch: 'Nessun titolo con questi filtri. Cambiali o azzerali.',
    failed: 'Questo elenco non si è caricato. Controlla la connessione, poi riaprilo.',
    searchMovies: 'Cerca film',
    searchSeries: 'Cerca serie',
    noMovies: 'Nessun film corrisponde a «{q}».',
    noSeries: 'Nessuna serie corrisponde a «{q}».',
    everywhere: 'Cerca «{q}» ovunque',
  },
};
