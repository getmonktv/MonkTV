import type { Dict } from '../../i18n';

export const strings: Dict<{ empty: string; failed: string; lists: string }> = {
  en: {
    empty: 'This list is empty. Choose another one.',
    failed: 'This list did not load. Check the connection, then choose it again.',
    lists: 'Lists and genres',
  },
  it: {
    empty: 'Questo elenco è vuoto. Scegline un altro.',
    failed: 'Questo elenco non si è caricato. Controlla la connessione, poi sceglilo di nuovo.',
    lists: 'Elenchi e generi',
  },
};
