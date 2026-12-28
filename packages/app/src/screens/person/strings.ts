import { dict } from '../../i18n/dict';

export const strings = dict<{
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
}>('person', {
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
});
