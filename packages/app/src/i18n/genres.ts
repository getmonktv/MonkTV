// Cinemeta's genres (always English) in the app's language. TMDB names its genres in the catalog's language already,
// so they never match these keys and pass through.
import type { Dict, Lang } from './index';

const IT: Readonly<Record<string, string>> = {
  Action: 'Azione',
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
  Music: 'Musica',
  Musical: 'Musical',
  Mystery: 'Mistero',
  Romance: 'Romantico',
  'Sci-Fi': 'Fantascienza',
  Sport: 'Sport',
  Thriller: 'Thriller',
  War: 'Guerra',
  Western: 'Western',
  'Reality-TV': 'Reality',
  'Talk-Show': 'Talk show',
  'Game-Show': 'Quiz',
  News: 'Notizie',
  'Film-Noir': 'Noir',
};

/** Every language has its table: English keeps Cinemeta's names. */
const NAMES: Dict<Readonly<Record<string, string>>> = { en: {}, it: IT };

export function genreName(name: string, lang: Lang): string {
  return NAMES[lang][name] ?? name;
}
