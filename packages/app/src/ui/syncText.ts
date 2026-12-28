// A sync's progress in words: "18% · Channels 120,345", "62% · Guide 45 MB".
import { dict } from '../i18n/dict';
import type { SyncList, SyncProgress } from '@monktv/sources';
import { formatNumber, units, type Lang } from '../i18n';

interface SyncWords {
  /** The list at work, while it downloads and while it is stored. */
  lists: Record<SyncList, string>;
  /** Before it says how far it is. */
  updating: string;
}

export const syncWords = dict<SyncWords>('sync', {
  lists: {
    account: 'Connecting',
    playlist: 'Playlist',
    live: 'Channels',
    movies: 'Movies',
    series: 'Series',
    guide: 'Guide',
  },
  updating: 'Updating…',
});

/** Bytes as the user reads them: "820 KB", "4.2 MB", "45 MB". */
function sizeText(bytes: number, lang: Lang): string {
  const mb = bytes / 1048576;
  if (mb < 1) return units[lang].kb.replace('{n}', formatNumber(Math.max(1, Math.round(bytes / 1024)), lang));
  return units[lang].mb.replace('{n}', formatNumber(mb, lang, mb < 10 ? 1 : 0));
}

/** The whole line: how far the sync is (floored: 100 % only once it is over), then the list at work with its count, or
 *  bytes for the guide and before the first item. The account, and the guide while it is stored, have no number that
 *  means anything to the user. */
export function syncText(p: SyncProgress, w: SyncWords, lang: Lang): string {
  let n = '';
  if (p.list === 'guide' ? !p.saving : p.list !== 'account') {
    if (p.count && p.list !== 'guide') n = ` ${formatNumber(p.count, lang)}`;
    else if (p.bytes && !p.saving) n = ` ${sizeText(p.bytes, lang)}`;
  }
  return `${Math.floor(p.ratio * 100)}% · ${w.lists[p.list]}${n}`;
}
