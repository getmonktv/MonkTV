// UI strings of the Series screen (DESIGN §5.17): the Movies ones (the shared grid) with the words Series has of its own.
import { strings as movieStrings } from '../../features/catalog/strings';

export const strings = {
  it: {
    ...movieStrings.it,
    title: 'Serie TV',
    all: 'Tutte',
    sortAdded: 'Aggiornate di recente',
    empty: 'Nessuna serie in questa categoria',
    items: 'serie',
  },
  en: {
    ...movieStrings.en,
    title: 'Series',
    all: 'All',
    sortAdded: 'Recently updated',
    empty: 'No series in this category',
    items: 'series',
  },
} as const;
