import type { Dict } from '../../i18n';

export const strings: Dict<{
  biography: string;
  knownFor: string;
  filmography: string;
  director: string;
  failed: string;
  retry: string;
  /** What a person known for TMDB's department is called: [as a rule, for a woman]. */
  departments: Record<string, [string, string]>;
  age: { one: string; other: string };
  /** The age a person who died reached. */
  agedAtDeath: { one: string; other: string };
}> = {
  en: {
    biography: 'Biography',
    knownFor: 'Known for',
    filmography: 'Filmography',
    director: 'Director',
    failed: 'Page not loaded',
    retry: 'Try again',
    departments: {
      Acting: ['Actor', 'Actor'],
      Directing: ['Director', 'Director'],
      Writing: ['Writer', 'Writer'],
      Production: ['Producer', 'Producer'],
      Sound: ['Composer', 'Composer'],
      Camera: ['Cinematographer', 'Cinematographer'],
      Editing: ['Editor', 'Editor'],
    },
    age: { one: '{n} year old', other: '{n} years old' },
    agedAtDeath: { one: 'aged {n}', other: 'aged {n}' },
  },
  it: {
    biography: 'Biografia',
    knownFor: 'Titoli più noti',
    filmography: 'Filmografia',
    director: 'Regia',
    failed: 'Pagina non caricata',
    retry: 'Riprova',
    departments: {
      Acting: ['Attore', 'Attrice'],
      Directing: ['Regista', 'Regista'],
      Writing: ['Sceneggiatore', 'Sceneggiatrice'],
      Production: ['Produttore', 'Produttrice'],
      Sound: ['Compositore', 'Compositrice'],
      Camera: ['Direttore della fotografia', 'Direttrice della fotografia'],
      Editing: ['Montatore', 'Montatrice'],
    },
    age: { one: '{n} anno', other: '{n} anni' },
    agedAtDeath: { one: '{n} anno', other: '{n} anni' },
  },
};
