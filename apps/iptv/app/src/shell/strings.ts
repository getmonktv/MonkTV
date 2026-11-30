// Shell strings (DESIGN §5.17): Italian and English. Screens own their own screens/<id>/strings.ts.
import type { ScreenId } from '../contracts';
export interface ShellStrings {
  updating: string; updatingDetail: string; degraded: string; storageMemory: string; storageQuota: string;
  tooLarge(kind: string, n: number, m: number): string; cors(host: string): string; mixed(host: string): string;
  accountInactive: string; signInAgain: string; syncFailed: string; exit: string; back: string; source: string; updateNow: string;
  sections: Record<ScreenId, string>;
}

const SECTIONS_EN: Record<ScreenId, string> = {
  home: 'Home', live: 'TV', guide: 'Guide', movies: 'Movies', series: 'Series', search: 'Search', settings: 'Settings',
  detail: 'Detail', title: 'Title', onboarding: 'Welcome', player: 'Player',
};
const SECTIONS_IT: Record<ScreenId, string> = {
  home: 'Home', live: 'TV', guide: 'Guida', movies: 'Film', series: 'Serie', search: 'Cerca', settings: 'Impostazioni',
  detail: 'Dettaglio', title: 'Titolo', onboarding: 'Benvenuto', player: 'Player',
};

export const SHELL_STRINGS: Record<'en' | 'it', ShellStrings> = {
  en: { back: 'Back',
    updating: 'Updating catalog',
    updatingDetail: 'This device runs the catalog on the main thread; the list is ready in a moment.',
    degraded: 'Limited mode: the provider API is not answering, the playlist is used instead (no ratings, plots or guide).',
    storageMemory: 'Storage is not available: the catalog is kept in memory and downloaded again on every start.',
    storageQuota: 'Storage is full: some cached data was removed.',
    tooLarge: (kind: string, n: number, m: number) => `Catalog too large for this device: ${n} of ${m} ${kind} shown.`,
    cors: (host: string) => `${host} does not allow this app to read it from a browser or TV. Ask your provider, or use the Android/iOS app.`,
    mixed: (host: string) => `${host} redirects to an insecure (http) address, which this page cannot open. Use the Android/iOS app.`,
    accountInactive: 'This account is not active.',
    signInAgain: 'The server ended this session. Add the source again in Settings to sign in.',
    syncFailed: 'Could not update the catalog.',
    exit: 'Press Back again to exit.',
    source: 'Source',
    updateNow: 'Lists are more than 3 days old. Update now?',
    sections: SECTIONS_EN,
  },
  it: { back: 'Indietro',
    updating: 'Aggiornamento del catalogo',
    updatingDetail: 'Su questo dispositivo il catalogo gira sul thread principale; la lista sarà pronta tra poco.',
    degraded: 'Modalità limitata: l’API del provider non risponde, si usa la playlist (niente voti, trame o guida).',
    storageMemory: 'Archiviazione non disponibile: il catalogo resta in memoria e viene riscaricato a ogni avvio.',
    storageQuota: 'Archiviazione piena: alcuni dati in cache sono stati rimossi.',
    tooLarge: (kind: string, n: number, m: number) => `Catalogo troppo grande per questo dispositivo: ${n} di ${m} ${kind} mostrati.`,
    cors: (host: string) => `${host} non permette a questa app di leggerlo da browser o TV. Chiedi al provider, oppure usa l’app Android/iOS.`,
    mixed: (host: string) => `${host} reindirizza a un indirizzo non sicuro (http) che questa pagina non può aprire. Usa l’app Android/iOS.`,
    accountInactive: 'Questo account non è attivo.',
    signInAgain: 'Il server ha chiuso la sessione. Aggiungi di nuovo la sorgente nelle Impostazioni per accedere.',
    syncFailed: 'Impossibile aggiornare il catalogo.',
    exit: 'Premi di nuovo Indietro per uscire.',
    source: 'Sorgente',
    updateNow: 'Le liste hanno più di 3 giorni. Aggiornare ora?',
    sections: SECTIONS_IT,
  },
};

export function localeOf(tag: string): 'it' | 'en' {
  return /^it\b/i.test(tag) ? 'it' : 'en';
}

/** Provider hosts are never shown: messages name them as HOST (§5.10, privacy). */
export const MASKED_HOST = 'HOST';
