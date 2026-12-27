// The genres the catalogs name in English, in the app's language: all of Cinemeta's, and those of TMDB's series that
// its own Italian list leaves in English. The names already translated pass through.
import type { Dict, Lang } from './index';

const IT: Readonly<Record<string, string>> = {
  Action: 'Azione',
  'Action & Adventure': 'Azione e avventura',
  Adventure: 'Avventura',
  Animation: 'Animazione',
  Biography: 'Biografico',
  Comedy: 'Commedia',
  Crime: 'Crime',
  Documentary: 'Documentario',
  Drama: 'Dramma',
  Family: 'Famiglia',
  Fantasy: 'Fantasy',
  History: 'Storia',
  Horror: 'Horror',
  Kids: 'Bambini',
  Music: 'Musica',
  Musical: 'Musical',
  Mystery: 'Mistero',
  Romance: 'Romantico',
  'Sci-Fi': 'Fantascienza',
  'Sci-Fi & Fantasy': 'Fantascienza e fantasy',
  Sport: 'Sport',
  Thriller: 'Thriller',
  War: 'Guerra',
  'War & Politics': 'Guerra e politica',
  Western: 'Western',
  'Reality-TV': 'Reality',
  'Talk-Show': 'Talk show',
  'Game-Show': 'Quiz',
  News: 'Notizie',
  'Film-Noir': 'Noir',
};

/** Every language has its table: English keeps the catalogs' names. */
const NAMES: Dict<Readonly<Record<string, string>>> = { en: {}, it: IT };

export function genreName(name: string, lang: Lang): string {
  return NAMES[lang][name] ?? name;
}
