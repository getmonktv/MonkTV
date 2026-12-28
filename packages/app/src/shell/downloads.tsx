// A download, wherever it shows (a title's page, its episodes, Sources, the Library): the words of its state, the menu
// of one, and what a title's page offers. The queue itself is play/downloads.ts.
import { useState, type ReactElement } from 'react';
import type { Episode, Title } from '@monktv/catalog';
import { episodeCode, formatNumber, formatSize, useLang, useStrings, type Dict, type Lang } from '../i18n';
import { downloads, useDownloadsState, useTitleDownloads, type Download, type DownloadStop } from '../play';
import { settings, stillToAir } from '../state';
import { Confirm, Line, MenuOverlay } from '../ui';

interface DownloadStrings {
  download: string;
  downloaded: string;
  /** {ep}: the episode's code. */
  episode: string;
  /** {n}: the season's number. */
  season: string;
  queued: string;
  waits: Record<'stream' | 'offline' | 'wifi', string>;
  paused: string;
  stopped: string;
  /** Before its size is known. */
  starting: string;
  /** {done}, {size} */
  of: string;
  why: Record<DownloadStop, string>;
  pause: string;
  resume: string;
  retry: string;
  mobile: string;
  info: string;
  remove: string;
  /** Every downloaded episode of the title. */
  removeSeries: string;
  /** {name} */
  removeSeriesTitle: string;
  delete: string;
}

export const downloadStrings: Dict<DownloadStrings> = {
  en: {
    download: 'Download',
    downloaded: 'Downloaded',
    episode: 'Download {ep}',
    season: 'Download season {n}',
    queued: 'Queued',
    waits: { stream: 'Waits while you watch', offline: 'Waits for a connection', wifi: 'Waits for Wi-Fi' },
    paused: 'Paused',
    stopped: 'Stopped',
    starting: 'Starting',
    of: '{done} of {size}',
    why: {
      refused: 'Refused by the provider',
      'not-found': 'File not found',
      'not-a-file': 'This source only streams it',
      network: 'No answer, will try again',
      'no-space': 'Not enough space',
      browser: 'The browser cannot download from this source',
      'no-source': 'No source found',
      'no-file': 'No file to download',
      'in-use': 'Account in use on another device',
    },
    pause: 'Pause',
    resume: 'Resume',
    retry: 'Try again',
    mobile: 'Use mobile data',
    info: 'More info',
    remove: 'Delete download',
    removeSeries: 'Delete all its episodes',
    removeSeriesTitle: 'Delete the downloads of {name}?',
    delete: 'Delete',
  },
  it: {
    download: 'Scarica',
    downloaded: 'Scaricato',
    episode: 'Scarica {ep}',
    season: 'Scarica la stagione {n}',
    queued: 'In coda',
    waits: { stream: 'Aspetta mentre guardi', offline: 'Aspetta la connessione', wifi: 'Aspetta il Wi-Fi' },
    paused: 'In pausa',
    stopped: 'Interrotto',
    starting: 'Si avvia',
    of: '{done} di {size}',
    why: {
      refused: 'Rifiutato dal provider',
      'not-found': 'File non trovato',
      'not-a-file': 'Questa fonte non dà un file',
      network: 'Nessuna risposta, riproverà',
      'no-space': 'Spazio insufficiente',
      browser: 'Il browser non può scaricare da questa fonte',
      'no-source': 'Nessuna fonte trovata',
      'no-file': 'Nessun file da scaricare',
      'in-use': 'Account in uso su un altro dispositivo',
    },
    pause: 'Metti in pausa',
    resume: 'Riprendi',
    retry: 'Riprova',
    mobile: 'Usa i dati mobili',
    info: 'Altre info',
    remove: 'Elimina download',
    removeSeries: 'Elimina tutti gli episodi',
    removeSeriesTitle: 'Eliminare i download di {name}?',
    delete: 'Elimina',
  },
};

/** 0..1, once its size is known. */
export const downloadFraction = (x: Download): number | undefined =>
  x.state !== 'done' && x.size && x.received ? Math.min(1, x.received / x.size) : undefined;

/** Its state in a word or two, for a button: "Download", "Queued", "42%", "Downloaded". */
export function downloadLabel(x: Download | undefined, t: DownloadStrings, lang: Lang): string {
  if (!x) return t.download;
  if (x.state === 'saving') {
    const f = downloadFraction(x);
    return f === undefined ? t.starting : `${formatNumber(Math.floor(f * 100), lang)}%`;
  }
  return x.state === 'done'
    ? t.downloaded
    : x.state === 'queued'
      ? t.queued
      : x.state === 'paused'
        ? t.paused
        : t.stopped;
}

/** Its state in a line, for a list: "1.2 GB", "340 MB of 1.2 GB", "Waits for Wi-Fi · 28%", why it stopped. */
export function useDownloadLine(x: Download): string {
  const lang = useLang();
  const t = useStrings(downloadStrings);
  const waits = useDownloadsState((s) => s.waits);
  if (x.state === 'done') return x.size ? formatSize(x.size, lang) : t.downloaded;
  if (x.state === 'failed') return t.why[x.why ?? 'network'];
  if (x.state === 'saving')
    return x.size
      ? t.of.replace('{done}', formatSize(x.received, lang)).replace('{size}', formatSize(x.size, lang))
      : t.starting;
  const word = x.state === 'paused' ? t.paused : waits ? t.waits[waits] : t.queued;
  const f = downloadFraction(x);
  return f ? `${word} · ${Math.floor(f * 100)}%` : word;
}

/** One download's menu. `onInfo`: its title's page (where that is not what shows). `onRemove` runs as it goes. */
export function DownloadMenu({
  id,
  item,
  onClose,
  onInfo,
  onRemove,
}: {
  id: string;
  item: Download;
  onClose(): void;
  onInfo?(): void;
  onRemove?(): void;
}): ReactElement {
  const t = useStrings(downloadStrings);
  const wifi = useDownloadsState((s) => s.waits === 'wifi');
  const series = useTitleDownloads(item.title.id);
  const [asking, setAsking] = useState(false);
  if (asking) return <RemoveSeries id={id} title={item.title} onClose={onClose} onRemove={onRemove} />;
  const line = (key: string, icon: 'pause' | 'download' | 'info' | 'close', label: string, run: () => void) => (
    <Line
      icon={icon}
      label={label}
      focusKey={`${id}-${key}`}
      testID={`${id}-${key}`}
      onPress={() => {
        onClose();
        run();
      }}
    />
  );
  const { state } = item;
  const code = item.episode === undefined ? '' : `${episodeCode(item.season!, item.episode)} · `;
  return (
    <MenuOverlay
      title={code + (item.episode === undefined ? item.title.name : (item.name ?? item.title.name))}
      focusKey={`${id}-menu`}
      onClose={onClose}
      testID={`${id}-menu`}
    >
      {state === 'queued' && wifi
        ? line('mobile', 'download', t.mobile, () => settings.update({ downloadMobileData: true }))
        : null}
      {state === 'saving' || state === 'queued'
        ? line('pause', 'pause', t.pause, () => downloads?.pause(item.id))
        : null}
      {state === 'paused' || state === 'failed'
        ? line('resume', 'download', state === 'paused' ? t.resume : t.retry, () => downloads?.resume(item.id))
        : null}
      {onInfo ? line('info', 'info', t.info, onInfo) : null}
      {line('remove', 'close', t.remove, () => {
        onRemove?.();
        void downloads?.remove([item.id]);
      })}
      {series.length > 1 ? <RemoveSeriesLine id={id} onPress={() => setAsking(true)} /> : null}
    </MenuOverlay>
  );
}

function RemoveSeriesLine({ id, onPress }: { id: string; onPress(): void }): ReactElement {
  const t = useStrings(downloadStrings);
  const key = `${id}-remove-series`;
  return <Line icon="close" label={t.removeSeries} focusKey={key} testID={key} onPress={onPress} />;
}

/** Asked before a series' downloads go. */
function RemoveSeries({
  id,
  title,
  onClose,
  onRemove,
}: {
  id: string;
  title: Title;
  onClose(): void;
  onRemove?(): void;
}): ReactElement {
  const t = useStrings(downloadStrings);
  const mine = useTitleDownloads(title.id);
  return (
    <Confirm
      id={`${id}-series`}
      title={t.removeSeriesTitle.replace('{name}', title.name)}
      confirm={t.delete}
      onConfirm={() => {
        onRemove?.();
        void downloads?.remove(mine.map((x) => x.id));
      }}
      onClose={onClose}
    />
  );
}

/** A series' Download: the episode Play plays, the season shown, and deleting what is there. */
export function SeriesDownloadMenu({
  id,
  title,
  next,
  season,
  onClose,
}: {
  id: string;
  title: Title;
  next: { season: number; episode: number; name?: string } | undefined;
  /** The season shown, once its episodes are known. */
  season: { number: number; episodes: readonly Episode[] } | undefined;
  onClose(): void;
}): ReactElement {
  const t = useStrings(downloadStrings);
  const mine = useTitleDownloads(title.id);
  const [asking, setAsking] = useState(false);
  const has = (s: number, e: number): boolean => mine.some((x) => x.season === s && x.episode === e);
  const out = (season?.episodes ?? []).filter((e) => !stillToAir(e.airDate));
  if (asking) return <RemoveSeries id={id} title={title} onClose={onClose} />;
  const line = (key: string, label: string, run: () => void) => (
    <Line
      icon="download"
      label={label}
      focusKey={`${id}-${key}`}
      testID={`${id}-${key}`}
      onPress={() => {
        onClose();
        run();
      }}
    />
  );
  return (
    <MenuOverlay title={title.name} focusKey={`${id}-menu`} onClose={onClose} testID={`${id}-menu`}>
      {next && !has(next.season, next.episode)
        ? line('next', t.episode.replace('{ep}', episodeCode(next.season, next.episode)), () =>
            downloads?.add(title, [next]),
          )
        : null}
      {season && out.some((e) => !has(e.season, e.episode))
        ? line('season', t.season.replace('{n}', String(season.number)), () =>
            downloads?.add(
              title,
              out.map((e) => ({ season: e.season, episode: e.episode, name: e.name })),
            ),
          )
        : null}
      {mine.length ? <RemoveSeriesLine id={id} onPress={() => setAsking(true)} /> : null}
    </MenuOverlay>
  );
}
