// A download, wherever it shows (a title's page, its episodes, Sources, the Library): the words of its state, the menu
// of one, and what a title's page offers. The queue itself is play/downloads.ts.
import { dict } from '../i18n/dict';
import { useCallback, useState, type ReactElement } from 'react';
import type { Episode, Title } from '@monktv/catalog';
import { episodeCode, formatNumber, formatSize, plural, useLang, useStrings, type Lang } from '../i18n';
import {
  downloads,
  useDownloadsState,
  useTitleDownloads,
  type Download,
  type DownloadStop,
  type DownloadsState,
} from '../play';
import { settings, stillToAir } from '../state';
import { Confirm, Line, MenuOverlay } from '../ui';

interface DownloadStrings {
  download: string;
  downloaded: string;
  /** {ep}: the episode's code. */
  episode: string;
  /** {n}: the season's number. */
  season: string;
  /** How many of a series are there. */
  episodes: { one: string; other: string };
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

export const downloadStrings = dict<DownloadStrings>('downloads', {
  download: 'Download',
  downloaded: 'Downloaded',
  episode: 'Download {ep}',
  season: 'Download season {n}',
  episodes: { one: '{n} episode', other: '{n} episodes' },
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
});

/** 0..1, once its size is known. */
export const downloadFraction = (x: Download): number | undefined =>
  x.state !== 'done' && x.size && x.received ? Math.min(1, x.received / x.size) : undefined;

/** Its state in a word or two, for a button: "Download", "Queued", "42%", "Downloaded". */
export function downloadLabel(
  x: Download | undefined,
  t: DownloadStrings,
  lang: Lang,
  f = x && downloadFraction(x),
): string {
  if (!x) return t.download;
  if (x.state === 'saving') {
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

/** Several as one (a series' episodes): the one that says what happens now, how many are whole, how far all of them are
 *  (0..1; none once they all are). */
export interface DownloadSum {
  items: readonly Download[];
  now: Download;
  done: number;
  count: number;
  /** What they take on the device. */
  bytes: number;
  progress?: number;
}
const BUSY: readonly Download['state'][] = ['saving', 'queued', 'paused', 'failed', 'done'];
export function sumDownloads(list: readonly Download[]): DownloadSum | undefined {
  const now = BUSY.map((s) => list.find((x) => x.state === s)).find((x) => !!x);
  if (!now) return undefined;
  const done = list.filter((x) => x.state === 'done').length;
  const sum: DownloadSum = {
    items: list,
    now,
    done,
    count: list.length,
    bytes: list.reduce((n, x) => n + x.received, 0),
  };
  if (done < list.length)
    sum.progress = list.reduce((n, x) => n + (x.state === 'done' ? 1 : (downloadFraction(x) ?? 0)), 0) / list.length;
  return sum;
}

/** Its state in a line, for a list: "1.2 GB", "340 MB of 1.2 GB", "Waits for Wi-Fi · 28%", why it stopped. */
export function useDownloadLine(): (x: Download) => string {
  const lang = useLang();
  const t = useStrings(downloadStrings);
  const waits = useDownloadsState((s) => s.waits);
  return useCallback((x) => downloadLine(x, t, lang, waits), [t, lang, waits]);
}
function downloadLine(x: Download, t: DownloadStrings, lang: Lang, waits: DownloadsState['waits']): string {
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

/** The state of a title's downloads in a line: "340 MB of 1.2 GB", an episode's after its code, "3 episodes · 4.1 GB"
 *  once all are whole. */
export function useSumLine(): (s: DownloadSum) => string {
  const lang = useLang();
  const t = useStrings(downloadStrings);
  const line = useDownloadLine();
  return useCallback(
    (s) =>
      s.now.episode === undefined
        ? line(s.now)
        : s.progress === undefined
          ? `${plural(s.count, lang, t.episodes)} · ${formatSize(s.bytes, lang)}`
          : `${episodeCode(s.now.season!, s.now.episode)} · ${line(s.now)}`,
    [line, lang, t],
  );
}

/** The menu of one download, or of several of a series as one. `onInfo`: its title's page (where that is not what shows). `onRemove` runs as it goes. */
export function DownloadMenu({
  id,
  items,
  onClose,
  onInfo,
  onRemove,
}: {
  id: string;
  items: readonly Download[];
  onClose(): void;
  onInfo?(): void;
  onRemove?(): void;
}): ReactElement {
  const t = useStrings(downloadStrings);
  const wifi = useDownloadsState((s) => s.waits === 'wifi');
  const item = items[0]!;
  const many = items.length > 1;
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
  const of = (...states: readonly Download['state'][]): readonly Download[] =>
    items.filter((x) => states.indexOf(x.state) >= 0);
  const queued = of('queued');
  // The queued ones first: pausing the one that downloads would start the next.
  const going = queued.concat(of('saving'));
  const stopped = of('paused', 'failed');
  const code = item.episode === undefined || many ? '' : `${episodeCode(item.season!, item.episode)} · `;
  return (
    <MenuOverlay
      title={code ? code + (item.name ?? item.title.name) : item.title.name}
      focusKey={`${id}-menu`}
      onClose={onClose}
      testID={`${id}-menu`}
    >
      {queued.length && wifi
        ? line('mobile', 'download', t.mobile, () => settings.update({ downloadMobileData: true }))
        : null}
      {going.length ? line('pause', 'pause', t.pause, () => going.forEach((x) => downloads?.pause(x.id))) : null}
      {stopped.length
        ? line('resume', 'download', of('paused').length ? t.resume : t.retry, () =>
            stopped.forEach((x) => downloads?.resume(x.id)),
          )
        : null}
      {onInfo ? line('info', 'info', t.info, onInfo) : null}
      {many
        ? null
        : line('remove', 'close', t.remove, () => {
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
