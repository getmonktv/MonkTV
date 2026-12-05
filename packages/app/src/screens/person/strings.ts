import type { Dict } from '../../i18n';

export const strings: Dict<{
  biography: string;
  knownFor: string;
  filmography: string;
  director: string;
  failed: string;
  retry: string;
}> = {
  en: {
    biography: 'Biography',
    knownFor: 'Known for',
    filmography: 'Filmography',
    director: 'Director',
    failed: 'This page did not load. Check the connection and try again.',
    retry: 'Try again',
  },
  it: {
    biography: 'Biografia',
    knownFor: 'Noto per',
    filmography: 'Filmografia',
    director: 'Regia',
    failed: 'Questa pagina non si è caricata. Controlla la connessione e riprova.',
    retry: 'Riprova',
  },
};
