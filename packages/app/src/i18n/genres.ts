// The genres the catalogs name in English, in the app's language: all of Cinemeta's, and those of TMDB's series that
// its own Italian list leaves in English. The names already translated pass through.
import { dict, type Lang } from './dict';

/** Every language has its table: English keeps the catalogs' names. */
export const NAMES = dict<Readonly<Record<string, string>>>('genres', {});

export function genreName(name: string, lang: Lang): string {
  return NAMES[lang][name] ?? name;
}
