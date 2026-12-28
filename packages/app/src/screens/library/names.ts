// What the Library's fixed rows and their pages are called, by shelf (Home's words, where Home shows them too). The
// user's lists have their own names.
import { useMemo } from 'react';
import { useStrings } from '../../i18n';
import { strings as homeStrings } from '../home/strings';
import { strings } from './strings';

export function useShelfNames(): Readonly<Record<string, string>> {
  const t = useStrings(strings);
  const h = useStrings(homeStrings);
  return useMemo(
    () => ({ continue: h.continueWatching, downloads: t.downloads, watchlist: t.watchlist, favourites: t.favourites }),
    [t, h],
  );
}
