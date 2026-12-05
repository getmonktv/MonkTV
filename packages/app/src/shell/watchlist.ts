// The Watchlist (a title's `fav` in the user's data, synced with Trakt's watchlist and SIMKL's plan to watch): one
// toggle for every place that changes it, with the toast that says what happened.
import { useCallback } from 'react';
import type { Title } from '@monktv/catalog';
import { useStrings } from '../i18n';
import { user } from '../state';
import { toast } from '../ui/Toast';

const strings = {
  en: { added: 'Added to your Watchlist', removed: 'Removed from your Watchlist' },
  it: { added: 'Aggiunto alla lista Da guardare', removed: 'Tolto dalla lista Da guardare' },
};

/** Adds a title to the Watchlist or takes it off, and says which. */
export function useWatchlist(): (t: Title) => void {
  const s = useStrings(strings);
  return useCallback((t: Title) => toast(user.toggleFavourite(t.id, { title: t }) ? s.added : s.removed), [s]);
}
