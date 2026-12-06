// A sync's progress in words: "Channels 120,345 · 18%", "Saving channels 120,345 / 300,000 · 40%", "Guide 45 MB · 62%".
import type { SyncList, SyncProgress } from '@monktv/sources';
import { formatNumber, type Dict, type Lang } from '../i18n';

export interface SyncWords {
  /** The list at work while it downloads. */
  lists: Record<SyncList, string>;
  /** …and while it is stored. */
  saving: Record<SyncList, string>;
  mb: string;
  kb: string;
  /** Before it says how far it is. */
  updating: string;
}

export const syncWords: Dict<SyncWords> = {
  en: {
    lists: {
      account: 'Connecting',
      playlist: 'Playlist',
      live: 'Channels',
      movies: 'Films',
      series: 'Series',
      guide: 'Guide',
    },
    saving: {
      account: 'Connecting',
      playlist: 'Saving the playlist',
      live: 'Saving channels',
      movies: 'Saving films',
      series: 'Saving series',
      guide: 'Saving the guide',
    },
    mb: '{n} MB',
    kb: '{n} KB',
    updating: 'Updating…',
  },
  it: {
    lists: {
      account: 'Connessione',
      playlist: 'Playlist',
      live: 'Canali',
      movies: 'Film',
      series: 'Serie',
      guide: 'Guida',
    },
    saving: {
      account: 'Connessione',
      playlist: 'Salvataggio playlist',
      live: 'Salvataggio canali',
      movies: 'Salvataggio film',
      series: 'Salvataggio serie',
      guide: 'Salvataggio guida',
    },
    mb: '{n} MB',
    kb: '{n} KB',
    updating: 'Aggiornamento…',
  },
};

/** Bytes as the user reads them: "820 KB", "4.2 MB", "45 MB". */
export function sizeText(bytes: number, w: SyncWords, lang: Lang): string {
  const mb = bytes / 1048576;
  if (mb < 1) return w.kb.replace('{n}', formatNumber(Math.max(1, Math.round(bytes / 1024)), lang));
  return w.mb.replace('{n}', formatNumber(mb, lang, mb < 10 ? 1 : 0));
}

/** The whole line. Counts while a list downloads ("of total" when known), bytes for the guide or before the first
 *  item, nothing but the share while the guide is stored (its rows mean nothing to the user). The share is floored:
 *  100 % only once it is over. */
export function syncText(p: SyncProgress, w: SyncWords, lang: Lang): string {
  const parts = [p.saving ? w.saving[p.list] : w.lists[p.list]];
  const n = (x: number): string => formatNumber(x, lang);
  if (p.list === 'guide' && !p.saving) {
    if (p.bytes)
      parts.push(p.size ? `${sizeText(p.bytes, w, lang)} / ${sizeText(p.size, w, lang)}` : sizeText(p.bytes, w, lang));
  } else if (p.list !== 'guide' && p.list !== 'account') {
    if (p.count) parts.push(p.total ? `${n(p.count)} / ${n(p.total)}` : n(p.count));
    else if (p.bytes && !p.saving) parts.push(sizeText(p.bytes, w, lang));
  }
  return `${parts.join(' ')} · ${Math.floor(p.ratio * 100)}%`;
}
