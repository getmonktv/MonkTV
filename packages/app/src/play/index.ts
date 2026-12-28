// The app's play controller, wired to this build's player and sources. Screens call it; nothing else opens a stream.
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { useLatest } from '../nav/keys';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { Playback, PlaybackState, Subtitle } from '@monktv/player/types';
import { browser, controls, downloads as files, pip, playback as own, support } from '@monktv/player';
import { fetchSubtitle, languageKey } from '@monktv/player/types';
import { findAll, type TitleQuery } from '@monktv/sources';
import { platform } from '../platform';
import { useAfter } from '../ui/motion';
import {
  adultShown,
  getCatalog,
  onAdultShown,
  openGroups,
  profiles,
  savedPages,
  settings,
  sources,
  user,
} from '../state/app';
import { groupHidden, groupShut } from '../state/settings';
import { createPlayController, orderSubtitles, type PlayMessage, type PlayState } from './controller';
import { createDownloads, ofTitle, type Download, type DownloadsState } from './downloads';

export * from './controller';
export { cannotPlay, playStrings } from './strings';
export { downloadable, type Download, type DownloadStop, type DownloadsState, type Episodes } from './downloads';

/** The profile's subtitle languages in order of preference: the subtitle ones chosen, the audio ones, the device's,
 *  then English. */
export const subtitleLanguages = (s: {
  textLanguages: readonly string[] | 'off';
  audioLanguages: readonly string[];
}): string[] => (s.textLanguages === 'off' ? [] : s.textLanguages).concat(s.audioLanguages, [platform.locale, 'en']);

/** The add-ons' subtitles for a film or an episode, the user's languages first. */
const addonSubtitles = async (q: TitleQuery, signal: AbortSignal): Promise<Subtitle[]> => {
  const list = await sources.withAddons();
  const all = await Promise.all(
    list.map((s) =>
      (s.subtitles?.(q, signal) ?? Promise.resolve([])).then(
        (l) => l.map((x) => ({ ...x, from: s.entry.name })),
        () => [],
      ),
    ),
  );
  return orderSubtitles(all.flat(), subtitleLanguages(settings.getState()));
};

/** The films kept on the device; undefined where it cannot keep any (docs/platforms.md › Downloads). */
export const downloads =
  files &&
  createDownloads(
    {
      files,
      kv: platform.kv,
      pages: savedPages,
      user,
      profile: () => profiles.getState().current,
      catalog: getCatalog,
      support,
      sources: () => sources.enabled(),
      source: (id) => sources.get(id),
      findAll,
      subtitles: addonSubtitles,
      languages: () => subtitleLanguages(settings.getState()),
      readSubtitle: fetchSubtitle,
      pick: () => settings.getState(),
      checkInUse: () => settings.getState().checkInUse,
      blocked: () =>
        !platform.online
          ? 'offline'
          : platform.mobileData?.() && !settings.getState().downloadMobileData
            ? 'wifi'
            : undefined,
      mobileData: () => settings.getState().downloadMobileData,
      beforeStart: () => sources.stopSync(),
    },
    languageKey,
  );

export const player = createPlayController({
  playback: own,
  support,
  browser,
  sources: () => sources.enabled(),
  findAll,
  subtitles: addonSubtitles,
  user,
  saved: (key) => downloads?.saved(key),
  beforeOpen: async () => void (await Promise.all([sources.stopSync(), downloads?.hold()])),
  catalog: getCatalog,
  checkInUse: () => settings.getState().checkInUse,
  pick: () => settings.getState(),
});

// The channel watched before is not offered to another profile, nor once it no longer shows.
profiles.subscribe((s, was) => {
  if (s.current !== was.current) player.forget();
});
const forgetHidden = (): void =>
  player.forget((id, c) => {
    const groups = settings.getState().groups[id];
    return (
      (!!c.adult && !adultShown()) ||
      groupHidden(c.group, groups) ||
      groupShut(c.group, groups, openGroups.getState()[id])
    );
  });
onAdultShown(forgetHidden);
settings.subscribe((s, was) => {
  if (s.groups !== was.groups) forgetHidden();
});

export function usePlay<T>(selector: (s: PlayState) => T): T {
  return useStore(player, selector);
}

if (downloads) {
  const mine = downloads;
  // A download waits while anything streams, from the press that asks for it until its player closed.
  /** What is open is a file on the device: until its player closed, which the controller forgets first. */
  let kept = false;
  const turn = (): void => {
    const st = player.getState();
    const s = own.state().status;
    const closed = s === 'idle' || s === 'failed';
    if (st.playing) kept = st.playing.kind === 'title' && !!st.playing.saved;
    else if (st.working || closed) kept = false;
    const streams = !kept && (st.working || !closed);
    if (streams) void mine.hold();
    else mine.release();
  };
  player.subscribe(turn);
  own.subscribe(turn);
  platform.onNetwork(() => mine.connection());
  settings.subscribe((s, was) => {
    if (s.downloadMobileData !== was.downloadMobileData) mine.connection();
  });
  // A removed profile's files go with it.
  profiles.subscribe((s, was) => {
    if (s.list === was.list || !s.loaded) return;
    const gone = mine.getState().items.filter((x) => !s.list.some((p) => p.id === x.profile));
    if (gone.length) void mine.remove(gone.map((x) => x.id));
  });
}

const NONE: readonly Download[] = [];
const never = createStore<DownloadsState>(() => ({ items: NONE, loaded: true }));
/** A slice of the downloads' state (every profile's). */
export function useDownloadsState<T>(select: (s: DownloadsState) => T): T {
  return useStore(downloads ?? never, select);
}
/** The downloads of the profile in use, in the order they were asked for. */
export function useDownloads(): readonly Download[] {
  const items = useDownloadsState((s) => s.items);
  const profile = useStore(profiles, (s) => s.current);
  return useMemo(() => items.filter((x) => x.profile === profile), [items, profile]);
}
const find = (items: readonly Download[], key: string, profile: string): Download | undefined =>
  items.find((x) => x.key === key && x.profile === profile);
/** The download of a title or an episode (its titleKey) in the profile in use. */
export const downloadOf = (key: string): Download | undefined =>
  find(downloads?.getState().items ?? NONE, key, profiles.getState().current);
export function useDownload(key: string): Download | undefined {
  const profile = useStore(profiles, (s) => s.current);
  return useDownloadsState((s) => find(s.items, key, profile));
}
/** Whether something is on its way, or waits its turn, in the profile in use. */
export function useDownloading(): boolean {
  const profile = useStore(profiles, (s) => s.current);
  return useDownloadsState((s) =>
    s.items.some((x) => x.profile === profile && (x.state === 'saving' || x.state === 'queued')),
  );
}
/** Those of one title, its episodes in order. */
export function useTitleDownloads(titleId: string): readonly Download[] {
  const items = useDownloads();
  return useMemo(() => ofTitle(items, titleId), [items, titleId]);
}

/** The player's own state (status, position, tracks) and what changes how the open stream plays, for the player
 *  screen. Without open or lend: `player` alone opens a stream (oxlint's monktv/no-playback keeps it so). */
export const playback: Omit<Playback, 'open' | 'lend'> = own;
export { controls, pip };

/** The device stays awake while a stream opens or plays, wherever it shows (the player, Live's preview). */
let awake = false;
const wake = (): void => {
  const s = own.state().status;
  const on = player.getState().working || s === 'opening' || s === 'playing' || s === 'buffering';
  if (on === awake) return;
  awake = on;
  platform.keepAwake(on);
};
player.subscribe(wake);
own.subscribe(wake);
player.subscribe((s, was) => {
  if (s.working !== was.working) sources.setPlayWorking(s.working);
});

const subscribe = (cb: () => void): (() => void) => playback.subscribe(() => cb());

/** A slice of the player's state, without re-rendering on every time update: only when `same` says it changed. */
export function usePlayback<T>(select: (s: PlaybackState) => T, same: (a: T, b: T) => boolean = Object.is): T {
  const sel = useLatest(select);
  const eq = useLatest(same);
  const last = useRef<{ v: T } | undefined>(undefined);
  const get = useCallback((): T => {
    const v = sel.current(playback.state());
    if (last.current && eq.current(last.current.v, v)) return last.current.v;
    last.current = { v };
    return v;
  }, []);
  return useSyncExternalStore(subscribe, get, get);
}

const WAIT_MS = 3000;
/** True once `buffering` has lasted 3 s: the player and the preview then say they wait for the stream. */
export function useWaiting(buffering: boolean): boolean {
  return useAfter(buffering, WAIT_MS);
}

/** How a toast says why nothing played: nothing to play is no error (Still, the red Play); the rest is One eye open
 *  (docs/design.md › Moods and states). */
export const messageTone = (m: PlayMessage): 'still' | 'error' =>
  m === 'no-sources' || m === 'nothing-found' ? 'still' : 'error';
