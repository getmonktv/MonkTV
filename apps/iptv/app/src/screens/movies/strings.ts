// UI strings of the Movies screen and the shared poster grid (DESIGN §5.17). Both locales carry the same keys.
import { accessStrings } from '../access/strings';

export const strings = {
  it: {
    locked: accessStrings.it.locked,
    lockAgain: accessStrings.it.lockAgain,
    title: 'Film',
    all: 'Tutti',
    allCategories: 'Tutte le categorie',
    sortLabel: 'Ordina',
    sortProvider: 'Provider',
    sortAdded: 'Aggiunti di recente',
    sortName: 'Nome',
    sortRating: 'Valutazione',
    notPlayable: 'Formato non supportato',
    empty: 'Nessun titolo in questa categoria',
    noCatalog: 'Catalogo non ancora disponibile',
    items: 'titoli',
  },
  en: {
    locked: accessStrings.en.locked,
    lockAgain: accessStrings.en.lockAgain,
    title: 'Movies',
    all: 'All',
    allCategories: 'All categories',
    sortLabel: 'Sort',
    sortProvider: 'Provider',
    sortAdded: 'Recently added',
    sortName: 'Name',
    sortRating: 'Rating',
    notPlayable: 'Format not supported',
    empty: 'No titles in this category',
    noCatalog: 'Catalog not available yet',
    items: 'titles',
  },
} as const;

export type GridStrings = { readonly [K in keyof typeof strings.en]: string };
