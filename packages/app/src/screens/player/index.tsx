// The player: a HUD over the one VideoSurface (the shell mounts it; this screen is transparent). It hides after a few
// seconds without a key or a touch, except while paused, opening, waiting, failed or with a panel open.
// - Titles: Left/Right seek (presses add up into one seek once the keys rest; a held key takes bigger steps). Paused, a
//   film or episode shows its synopsis and when it would end. Episodes and Sources panels: browsing opens nothing, a
//   pick goes through the normal play path (the old stream closes before the next opens).
// - Channels: Up/Down and CH± zap, digits pick by number ('0' alone: the previous channel), Left or Guide opens the
//   channel list and guide (Channels.tsx). Controls (model.ts liveButtons, toLive): Restart (the programme
//   on air through catch-up, else the channel again), previous channel, ±10 s inside what the stream holds, play/pause
//   (the remote's first focus; pausing keeps the one connection), next channel, Back to live. The remote's media keys
//   do the same with the HUD hidden.
// - Up Next (`offerNext`): an episode with a next one ends on a card: Play now, a 10 s countdown or OK plays it through
//   playNext; Back or Cancel leaves for the title page. Before the end nothing takes the screen: over its credits (or
//   NEAR_END_S before the end of one with no credits segment, when its length is the catalog's runtime) the episode
//   plays on with a Next episode button in Skip's place.
// - Skip segments (`findSegments`, by catalog ids only): a Skip button while one plays, alone (holding OK and Back) for
//   15 s at most with the HUD hidden; credits with a next episode: Next episode instead. Settings › Skip intros
//   automatically skips those once each per playback.
// - Touch builds: gestures on the picture (Gestures.tsx), and a lock that leaves only "Tap to unlock".
// Keys come here before norigin. Back: typed digits, then the HUD, then the screen: the stream stops, unless a channel
// goes back to a screen that shows video (Live and the Guide keep it in their preview).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useStore } from 'zustand';
import type { BrowserLimit } from '@monktv/player/types';
import { config } from '../../config';
import { doesFocusableExist, getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { findSegments, type Segment } from '@monktv/catalog';
import { channelLabel, type Candidate, type Programme, type Source } from '@monktv/sources';
import { episodeCode, formatSpan, formatTime, localTag, useLang, useStrings } from '../../i18n';
import type { Key, KeyEvent } from '@monktv/platform/types';
import { nav, shownStack, useKey, useLatest, type Params } from '../../nav';
import {
  cannotPlay,
  pip,
  player,
  usePlay,
  usePlayback,
  useWaiting,
  playback,
  playStrings,
  type NextEpisode,
  type PlayMessage,
  type Playing,
  type PlayState,
} from '../../play';
import type { Failure, PlayStrings } from '../../play/strings';
import { platform } from '../../platform';
import { routes } from '../../shell/routes';
import { openSettings } from '../../shell/sections';
import { useFrame, useMinute, type ScreenProps } from '../../shell/screen';
import { getCatalog, sources, titleKey, useSettings, useSources } from '../../state';
import { liveNow, nowSec, startLive, useLoadedGuide, useSourceGuide } from '../../live/data';
import { createNumberEntry, findByNumber, readRow } from '../../live/model';
import { strings as liveStrings } from '../../live/strings';
import { ChannelName, LogoPlate, NumberOverlay, usePictureQuality } from '../../live/parts';
import {
  tabular,
  font,
  Backdrop,
  Button,
  FocusGroup,
  IconButton,
  Img,
  Logo,
  MotionView,
  OnMedia,
  Pressable,
  Pulse,
  SyncLine,
  Text,
  Busy,
  Chip,
  Fade,
  media,
  Mark,
  motion,
  toast,
  pe,
  useAfter,
  useChrome,
  useTo,
  useUi,
  type IconName,
} from '../../ui';
import { SourcesSheet } from '../title/SourcesSheet';
import { Channels } from './Channels';
import { GestureGuide, Gestures } from './Gestures';
import { PipWindow } from './PipWindow';
import { useHintToast } from '../../shell/hints';
import {
  EndsAt,
  EpisodesSheet,
  HudIcon,
  LiveBadge,
  LiveLine,
  Position,
  SeekStrip,
  SkipPill,
  UP_NEXT_PLAY,
  UpNext,
  seekTarget,
} from './Hud';
import { AudioSheet, PlaybackSheet, SpeedSheet, SubtitlesSheet, TrackChips, usePanels, useTrackValues } from './Panels';
import {
  actionsFor,
  createSeeker,
  liveButtons,
  liveStep,
  restartable,
  segmentAt,
  skipTarget,
  sameSegment,
  withEnd,
  toLive,
  type FailAction,
} from './model';
import { strings, type PlayerStrings } from './strings';

/** The HUD hides after this long without a key or a touch: a remote's longer than a finger's. */
const HUD_MS = 5000;
const HUD_TOUCH_MS = 3400;
/** The bar alone (keys seeking with the HUD hidden) goes this long after the last press. */
const STRIP_MS = 2200;
/** The Unlock button stays this long. */
const UNLOCK_MS = 2500;
/** After a tap shows the HUD, its controls ignore touches this long. */
const REVEAL_TAP_MS = 350;
/** A release's chip that names its quality. */
const RESOLUTION = /^(4K|\d{3,4}p|SD)$/;
const BAR = 'player-bar';
const PLAYPAUSE = 'player-playpause';
/** A button's label with what it plays now: "Audio · Italiano 5.1". */
const said = (name: string, value: string | undefined): string => (value ? `${name} · ${value}` : name);
const AUDIO = 'player-audio';
const SUBTITLES = 'player-subtitles';
const SPEED = 'player-speed';
const SKIP = 'player-skip';
const NEXT = 'player-next';
/** The Skip button shows alone (the HUD hidden) this long, then only with the HUD. */
const SKIP_ALONE_MS = 15_000;
const NO_SEGMENTS: readonly Segment[] = [];
const EPISODES = 'player-episodes';
const SOURCES = 'player-sources';
const CHANNELS = 'player-channels';
const PLAYBACK = 'player-playback';
const PIP = 'player-pip';
const FULL = 'player-fullscreen';
const RESTART = 'player-restart';
const TO_LIVE = 'player-tolive';
const PREV_CH = 'player-prev-ch';
const NEXT_CH = 'player-next-ch';
const BACK_10 = 'player-back10';
const FWD_10 = 'player-fwd10';
type Panel = 'audio' | 'subtitles' | 'speed' | 'episodes' | 'sources' | 'playback';

/** The channel a typed number reaches: in the live list shown, then in the source of the channel playing (or that
 *  failed), then anywhere. */
const numberAt = (n: number) => {
  const p = player.getState().playing ?? player.getState().failure?.item;
  const { all, shown } = liveNow();
  return findByNumber(n, shown, all, p?.sourceId);
};

/** Focuses `key` as soon as it exists (a few frames at most). */
function focusSoon(key: string): void {
  let n = 0;
  const tick = (): void => {
    if (doesFocusableExist(key)) {
      void setFocus(key);
      return;
    }
    if (++n < 30) requestAnimationFrame(tick);
  };
  tick();
}

/** A flag that stays on `ms` after the last `flash()`; `end()` turns it off now. */
function useFlash(ms: number): [boolean, () => void, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const end = useCallback(() => {
    clearTimeout(timer.current);
    setOn(false);
  }, []);
  const flash = useCallback(() => {
    setOn(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(end, ms);
  }, [ms, end]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [on, flash, end];
}

/** The screen under the player's, if any. */
function below(): ReturnType<typeof shownStack>[number] | undefined {
  const stack = shownStack(nav.getState());
  return stack[stack.length - 2];
}

/** On air now and next on the playing channel, from its source's guide in the live data. `known`: the guide answered. */
function useProgramme(p: Playing | undefined): { now?: Programme; next?: Programme; known: boolean } {
  const channel = p && p.kind === 'channel' && !p.catchup ? p : undefined;
  const guide = useLoadedGuide(useSourceGuide(channel?.sourceId), channel?.channel.id);
  if (!channel || guide === undefined) return { known: false };
  const [now, next] = (guide && guide.nowNext(channel.channel.id, nowSec())) || [];
  return { now, next, known: true };
}

const fill = StyleSheet.absoluteFill;

/** Where the app is a window the user sizes (desktop, a page with a mouse): full screen is only ever theirs. */
const appWindow = platform.window;
const noWindow = (): (() => void) => () => undefined;
const useFull = (): boolean => useSyncExternalStore(appWindow?.onFull ?? noWindow, () => !!appWindow?.full);
/** Straight from the press or the key: a browser refuses it later. */
const toggleFull = (): void => appWindow?.setFull(!appWindow.full);
/** Two clicks this close on the picture are a double-click: full screen, as in every window's player. */
const DOUBLE_CLICK_MS = 400;

function failureText(
  t: PlayerStrings,
  pt: PlayStrings,
  message: string,
  title: boolean,
  browser?: BrowserLimit,
  codec?: string,
): Failure {
  if (browser)
    return appLink(browser) ? { title: t.browser[browser] } : { title: t.browser[browser], body: t.needsApp };
  const m = message as Exclude<PlayMessage, 'in-use'>;
  const text = (!title && pt.channelFailures[m]) || pt.failures[m] || pt.failures.network;
  const named = m === 'unsupported' ? cannotPlay(pt, codec) : undefined;
  return named ? { title: named } : text;
}

/** The MonkTV app for this device, where the browser cannot play what it can (web builds only). */
const appLink = (browser: BrowserLimit | undefined): string | undefined => (browser ? config.appLink?.() : undefined);

export default function Player(_props: ScreenProps<Params, undefined>): ReactElement {
  const frame = useFrame();
  const { gear } = useChrome();
  const { u } = frame;
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const lt = useStrings(liveStrings);
  const lang = useLang();
  const autoplay = useSettings((s) => s.autoplayNext);
  const autoSkip = useSettings((s) => s.autoSkip);

  // ── What plays ──
  const playing = usePlay((s) => s.playing);
  const working = usePlay((s) => s.working);
  const retrying = usePlay((s) => s.retry);
  const zapping = usePlay((s) => s.zapping);
  const playFailure = usePlay((s) => s.failure);
  // What played last (the controller also keeps what failed): the error screen opens it again on Try again.
  const last = useRef<Playing | undefined>(playing);
  if (playing) last.current = playing;
  else if (playFailure?.item) last.current = playFailure.item;
  const shown = playing ?? last.current;
  const status = usePlayback((s) => s.status);
  const seekable = usePlayback((s) => !s.live && s.duration > 0);
  /** Picture in picture: the picture floats (in the browser's window, or in this window turned small on a desktop). */
  const floating = usePlayback((s) => s.pip);
  const quality = usePictureQuality();
  const small = floating && typeof pip === 'object' ? pip : undefined;
  const full = useFull();
  const dropped = usePlayback((s) => (s.status === 'failed' ? s.failure : undefined));
  /** The user's own Cancel in the dialog that said the account is in use: the player closes, with nothing to add. */
  const cancelled = playFailure?.message === 'in-use';
  const failure: { message: string; browser?: BrowserLimit; codec?: string } | undefined =
    (cancelled ? undefined : playFailure) ??
    (!working && playing && dropped
      ? { message: player.message(dropped.reason), browser: dropped.browser, codec: dropped.codec }
      : undefined);
  const syncing = useSources((s) => s.syncing);
  const panels = usePanels();
  const values = useTrackValues();
  const isTitle = shown?.kind === 'title';
  const live = !!shown && shown.kind === 'channel' && !shown.catchup;
  /** A channel, live or one of its past programmes. */
  const channelItem = !!shown && shown.kind === 'channel';
  const catchupItem = !!shown && shown.kind === 'channel' && !!shown.catchup;
  const opened = status === 'playing' || status === 'paused' || status === 'buffering';
  // Pausing needs no length: a film whose length is unknown has no bar and no seeking, but pauses.
  const titlePauses = seekable || (isTitle && opened);
  const pausable = titlePauses || channelItem;
  // The live controls: what the open stream holds decides Back and Forward 10 s, how far behind live it
  // plays decides Back to live (always over a past programme). Bits, so the screen renders only when one changes.
  const liveBits = usePlayback((s) => {
    const b = liveButtons(s, catchupItem);
    return (b.back ? 1 : 0) | (b.forward ? 2 : 0) | (b.toLive ? 4 : 0);
  });
  const canBack = live && (liveBits & 1) > 0;
  const canForward = live && (liveBits & 2) > 0;
  const canToLive = channelItem && (liveBits & 4) > 0;
  // The live keys a remote could not guess, said once: the first live channel full screen on a TV, once it has played.
  // Asked from then on while a live channel shows, not while it plays: a stall, a pause or a zap would take the tip
  // away and bring it in again (its key's second starting over). The error screen or another kind of item ends it.
  const liveOn = u.tv && live && !failure;
  const [livePlayed, setLivePlayed] = useState(false);
  if (livePlayed ? !liveOn : liveOn && status === 'playing') setLivePlayed(!livePlayed);
  useHintToast('live-keys', t.liveKeysHint, liveOn && livePlayed);
  const previous = usePlay((s) => s.previous);
  const asked = usePlay((s) => s.asked);
  // Number entry needs the channels, the programme on air their guides.
  useEffect(() => {
    if (live) startLive();
  }, [live]);

  // ── Waiting: buffering for more than 3 s says so ──
  const waiting = useWaiting(status === 'buffering' && !working);

  // ── The next episode ──
  const [next, setNext] = useState<{ key: string; ep: NextEpisode | undefined } | undefined>();
  const [epInfo, setEpInfo] = useState<
    { key: string; name: string; overview?: string; runtime?: number } | undefined
  >();
  const userKey = playing?.userKey;
  useEffect(() => {
    const p = player.getState().playing;
    if (!p || p.kind !== 'title' || p.season === undefined || p.episode === undefined) return undefined;
    let alive = true;
    const key = p.userKey,
      season = p.season,
      episode = p.episode;
    void player.nextEpisode().then((ep) => {
      if (alive) setNext({ key, ep });
    });
    const ctl = new AbortController();
    getCatalog()
      .episodes(p.title.id, season, ctl.signal)
      .then(
        (eps) => {
          const e = eps.find((x) => x.episode === episode);
          if (alive && e) setEpInfo({ key, name: e.name, overview: e.overview, runtime: e.runtime });
        },
        () => undefined,
      );
    return () => {
      alive = false;
      ctl.abort();
    };
  }, [userKey]);
  // The title's logo (catalog details, metadata only) for the HUD and the opening screen.
  const titleId = shown && shown.kind === 'title' ? shown.title.id : asked?.title.id;
  const [logo, setLogo] = useState<{ id: string; uri: string } | undefined>();
  useEffect(() => {
    if (!titleId) return undefined;
    const ctl = new AbortController();
    getCatalog()
      .title(titleId, ctl.signal)
      .then(
        (d) => {
          if (d.logo) setLogo({ id: titleId, uri: d.logo });
        },
        () => undefined,
      );
    return () => ctl.abort();
  }, [titleId]);
  const logoUri = logo && logo.id === titleId ? logo.uri : undefined;
  const nextEp = next && shown && next.key === shown.userKey ? next.ep : undefined;
  const episode = !!shown && shown.kind === 'title' && shown.season !== undefined && shown.episode !== undefined;
  /** Whether the next episode is known (or there is none to look for). */
  const nextKnown = !episode || (!!next && next.key === shown.userKey);

  // ── Skip segments: looked up once per episode or film, by its IMDb or TMDB id (from the catalog when the title has
  //    none), season and episode; never the stream ──
  const [segments, setSegments] = useState<{ key: string; list: Segment[] } | undefined>();
  useEffect(() => {
    const p = player.getState().playing;
    if (!p || p.kind !== 'title') return undefined;
    const { title, userKey: key, season, episode: ep } = p;
    const series = title.type === 'series';
    if (series && (season === undefined || ep === undefined)) return undefined;
    const ctl = new AbortController();
    void findSegments(
      {
        type: title.type,
        // From the catalog when the title has none, only if a database will use it.
        imdb:
          title.imdb ||
          (() =>
            getCatalog()
              .title(title.id, ctl.signal)
              .then((d) => d.imdb)),
        ...(title.tmdb ? { tmdb: title.tmdb } : {}),
        ...(series ? { season, episode: ep } : {}),
      },
      ctl.signal,
    ).then((list) => {
      if (!ctl.signal.aborted && list.length) setSegments({ key, list });
    });
    return () => ctl.abort();
  }, [userKey]);
  // The end of an episode with a next one and no credits segment counts as credits (withEnd).
  const length = usePlayback((s) => (s.live ? 0 : Math.floor(s.duration)));
  const hasNext = !!nextEp;
  const runtime = epInfo && epInfo.key === shown?.userKey ? epInfo.runtime : undefined;
  const segmentList = useMemo(
    () =>
      working
        ? NO_SEGMENTS
        : withEnd(segments && segments.key === shown?.userKey ? segments.list : NO_SEGMENTS, length, hasNext, runtime),
    [working, segments, shown?.userKey, hasNext, length, runtime],
  );
  const seg = usePlayback(
    (s) => (segmentList.length && !s.live ? segmentAt(segmentList, s.position, s.duration) : undefined),
    sameSegment,
  );

  // ── Up Next ──
  /** The episode whose end opened the card: the card shows only while that episode stays ended (played again, from
   *  the previous one's Next or the Episodes panel, it starts with no card). */
  const [upNext, setUpNext] = useState<string | undefined>();
  const ended = status === 'ended' && !working;
  const card = ended && !!upNext && upNext === shown?.userKey && !!nextEp && !failure;
  /** Play now or Cancel: at most one of them per card (OK, a tap, Back and the countdown can race). */
  const decided = useRef(false);
  /** Opens the card for the episode that plays, at each of its ends. */
  const offerNext = useCallback(() => {
    const p = player.getState().playing;
    if (!p || p.kind !== 'title') return;
    decided.current = false;
    setUpNext(p.userKey);
  }, []);

  // ── Lock (touch): the HUD and the gestures go, a tap or Back shows "Tap to unlock" ──
  const [locked, setLocked] = useState(false);
  const isLocked = locked && !failure && !card;
  const [unlockShown, flashUnlock, hideUnlock] = useFlash(UNLOCK_MS);

  // ── HUD ──
  const [hud, setHud] = useState(true);
  const [sheet, setSheet] = useState<Panel | undefined>();
  /** The channel list over the picture, and where its focus starts. */
  const [channels, setChannels] = useState<'list' | 'pane' | undefined>();
  const channelsNow = useLatest(channels);
  const sticky = working || waiting || !!failure || !!sheet || status === 'paused' || status === 'opening';
  const stickyNow = useLatest(sticky);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hudMs = u.tv ? HUD_MS : HUD_TOUCH_MS;
  const arm = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      if (!stickyNow.current) setHud(false);
    }, hudMs);
  }, [hudMs]);
  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (sticky) setHud(true);
    else arm();
  }, [sticky, arm]);
  const defaultFocus = failure
    ? undefined
    : card
      ? UP_NEXT_PLAY
      : seekable
        ? BAR
        : pausable
          ? PLAYPAUSE
          : episode
            ? EPISODES
            : isTitle
              ? SOURCES
              : live
                ? CHANNELS
                : panels.audio
                  ? AUDIO
                  : panels.subtitles
                    ? SUBTITLES
                    : PLAYBACK;
  const defaultNow = useLatest(defaultFocus);
  /** Shows the HUD a while more; `focus`: also puts the remote on its usual control when it was hidden. */
  const show = useCallback(
    (focus = true) => {
      setHud((was) => {
        if (!was && focus && defaultNow.current) focusSoon(defaultNow.current);
        return true;
      });
      arm();
    },
    [arm],
  );
  // The usual control when it appears: the bar once the file is known, Play now on the Up Next card. Never out of the
  // sheet or the channel list.
  const sheetNow = useLatest(sheet);
  // Also when the full window comes back from the small one, which has none of these (the end: Play now).
  useEffect(() => {
    if (!small && defaultFocus && !sheetNow.current && !channelsNow.current) focusSoon(defaultFocus);
  }, [defaultFocus, !!small]);
  const openChannels = useCallback((at: 'list' | 'pane') => {
    setHud(false);
    setChannels(at);
  }, []);
  const closeChannels = useCallback(() => setChannels(undefined), []);
  const listChannels = useCallback(() => openChannels('list'), [openChannels]);
  /** The HUD's panels, one opener each: the same functions every render, so its icons do not render again. */
  const open = useMemo(
    () => ({
      episodes: () => setSheet('episodes'),
      sources: () => setSheet('sources'),
      audio: () => setSheet('audio'),
      subtitles: () => setSheet('subtitles'),
      speed: () => setSheet('speed'),
      playback: () => setSheet('playback'),
    }),
    [],
  );

  // ── Seeking: where a seek is going is in seekTarget, read by the parts that show it ──
  const seeker = useMemo(
    () => createSeeker({ seek: (s) => playback.seek(s), onTarget: (key) => seekTarget.setState({ key }) }),
    [],
  );
  useEffect(() => () => seeker.cancel(), [seeker]);
  // A finger or the mouse on the bar or the picture (touch, the small window); a drag cut off by the window changing
  // size or the screen going leaves nothing behind.
  const scrubbing = useStore(seekTarget, (s) => s.scrub !== undefined);
  useEffect(() => () => seekTarget.setState({ scrub: undefined }), [!!small]);
  useEffect(() => {
    seeker.cancel();
  }, [userKey, seeker]);
  const seekBy = (dir: 1 | -1, repeat: boolean): void => {
    const s = playback.state();
    seeker.press(dir, repeat, s.position, s.duration);
  };
  /** A seek of its own (the bar, a gesture, Skip): the remote's pending one is dropped first. */
  const seekTo = useCallback(
    (s: number) => {
      seeker.cancel();
      playback.seek(s);
    },
    [seeker],
  );
  // The bar alone: keys that seek while the HUD is hidden show only the bar, for STRIP_MS after the last one.
  const [strip, flashStrip, endStrip] = useFlash(STRIP_MS);
  const togglePause = useCallback(() => {
    const s = playback.state().status;
    if (s === 'paused') playback.resume();
    else if (s === 'playing' || s === 'buffering') playback.pause();
    show(false);
  }, [show]);
  /** Back (-1) or Forward (1) 10 s on a live channel: inside what the open stream holds, never a new request. */
  const liveSeek = useCallback(
    (dir: 1 | -1) => {
      const to = liveStep(playback.state(), dir);
      if (to !== undefined) seekTo(to);
      show(false);
    },
    [seekTo, show],
  );
  const liveBack = useCallback(() => liveSeek(-1), [liveSeek]);
  const liveForward = useCallback(() => liveSeek(1), [liveSeek]);
  /** Back to live: a seek when the open stream holds the edge; else (or from a past programme) the channel opens again,
   *  its stream closed first like every open. */
  const backToLive = useCallback(() => {
    show(false);
    // The button goes with what it did: the remote lands on play/pause.
    focusSoon(PLAYPAUSE);
    const p = player.getState().playing;
    if (!p || p.kind !== 'channel') return;
    if (!p.catchup) {
      const a = toLive(playback.state());
      if (a !== 'reopen') {
        seekTo(a.seek);
        playback.resume();
        return;
      }
    }
    void sources.get(p.sourceId).then((source) => {
      if (source) void player.playChannel(source, p.channel);
      else toast(t.sourceGone, 'error');
    });
  }, [seekTo, show, t]);

  // ── Leaving ──
  /** Back: a channel goes on playing in the preview of a screen with video (Live, the Guide), unless `stop`; everything
   *  else stops. */
  const quit = useCallback(
    (stop: boolean) => {
      seeker.cancel();
      const under = below();
      const p = player.getState().playing;
      const err = player.getState().failure;
      const keep =
        !stop && !!under && !!routes[under.screen].video && !!p && p.kind === 'channel' && !p.catchup && !err;
      player.clearFailure();
      if (!keep) void player.stop();
      if (under) nav.back();
      else nav.reset('home');
    },
    [seeker],
  );
  const leave = useCallback(() => quit(false), [quit]);
  useEffect(() => {
    if (cancelled) leave();
  }, [cancelled, leave]);

  /** Leaves for the show's title page: the one below, else one in the player's place. */
  const toTitle = useCallback(() => {
    const p = player.getState().playing ?? last.current;
    if (!p || p.kind !== 'title') {
      leave();
      return;
    }
    seeker.cancel();
    void player.stop();
    const under = below();
    if (under && under.screen === 'title' && under.params.id === p.title.id) nav.back();
    else nav.replace('title', { id: p.title.id });
  }, [leave, seeker]);

  // ── The end: the Up Next card when there is a next episode (once it is known), else the screen below ──
  useEffect(() => {
    if (!ended || !nextKnown) return;
    if (nextEp) {
      // The browser's window has no room for the card: the full page shows it. The desktop's small window stays and
      // offers the next episode itself (PipWindow).
      if (!small) void playback.pip(false);
      offerNext();
    } else leave();
  }, [ended, nextKnown]);
  const playUpNext = useCallback(() => {
    if (decided.current) return;
    decided.current = true;
    void player.playNext();
  }, []);
  const cancelUpNext = useCallback(() => {
    if (decided.current) return;
    decided.current = true;
    toTitle();
  }, [toTitle]);

  // ── Skip ──
  // Credits with a next episode: Next episode, while they play on (never a card before the end); without one, Skip
  // credits (once whether there is a next one is known).
  const toNext = !!seg && seg.kind === 'credits' && !!nextEp;
  /** Skipped or hidden with Back: no button until that segment plays again after leaving it. */
  const [skipOff, setSkipOff] = useState<Segment | undefined>();
  /** Shown alone for SKIP_ALONE_MS: from then on only with the HUD. */
  const [quiet, setQuiet] = useState<Segment | undefined>();
  useEffect(() => {
    if (!seg) {
      setSkipOff(undefined);
      setQuiet(undefined);
      return undefined;
    }
    const timer = setTimeout(() => setQuiet(seg), SKIP_ALONE_MS);
    return () => clearTimeout(timer);
  }, [seg]);
  const skip = useCallback(
    (s: Segment) => {
      setSkipOff(s);
      seekTo(skipTarget(s, playback.state().duration));
    },
    [seekTo],
  );
  const skippable = !!seg && seg !== skipOff && !failure && !card && !(seg.kind === 'credits' && !nextKnown);
  // Never in the small window (desktop): it shows its own Skip (PipWindow), for the pointer.
  const skipAlone = skippable && !hud && !isLocked && seg !== quiet && !small;
  useEffect(() => {
    if (skipAlone) focusSoon(SKIP);
  }, [skipAlone]);
  // Settings › Skip intros automatically: each one once per playback, only while it plays (not paused or opening).
  const autoSkipped = useRef(new Set<Segment>());
  useEffect(() => {
    if (!seg || seg.kind === 'credits' || !autoSkip || autoSkipped.current.has(seg)) return;
    if (status !== 'playing' && status !== 'buffering') return;
    autoSkipped.current.add(seg);
    skip(seg);
  }, [seg, autoSkip, status]);

  // ── Error actions ──
  // The title asked for (also when nothing was found), else what played, else the title page below.
  const failedTitle = playFailure?.request?.title ?? (shown?.kind === 'title' ? shown.title : undefined);
  const under = below();
  const titleBelow =
    under && under.screen === 'title' && typeof under.params.id === 'string' ? under.params.id : undefined;
  const otherId = failedTitle?.id ?? titleBelow;
  const actions: FailAction[] = failure
    ? actionsFor(failure.message, {
        other: !!otherId && (!!playFailure?.request || isTitle || !shown),
        retry: !!last.current || !!playFailure?.request,
        app: !!appLink(failure.browser),
      })
    : [];
  const retry = useCallback(() => {
    // Nothing opened for this title: it is searched for again. Else what failed opens again.
    const { request, item } = player.getState().failure ?? {};
    if (request && !item) {
      const { season, episode } = request;
      void player.playTitle(
        request.title,
        season !== undefined && episode !== undefined ? { season, episode } : undefined,
      );
      return;
    }
    const p = last.current;
    if (!p) return;
    void sources.get(p.sourceId).then((source) => {
      if (!source) {
        toast(t.sourceGone, 'error');
        return;
      }
      if (p.kind === 'channel') void player.playChannel(source, p.channel, { catchup: p.catchup });
      else
        void player.playCandidate(
          source,
          p.candidate,
          p.title,
          p.season !== undefined
            ? { season: p.season, ...(p.episode !== undefined ? { episode: p.episode } : {}) }
            : undefined,
        );
    });
  }, [t]);
  const other = useCallback(() => {
    if (!otherId) return;
    const p = player.getState().playing ?? last.current;
    const req = player.getState().failure?.request;
    const ep =
      req && req.season !== undefined && req.episode !== undefined
        ? { season: req.season, episode: req.episode }
        : p && p.kind === 'title' && p.season !== undefined && p.episode !== undefined
          ? { season: p.season, episode: p.episode }
          : {};
    void player.stop();
    // The title page opens its sources panel at once (for this episode): restore state in its nav entry.
    const under = below();
    if (titleBelow === otherId && under) {
      nav.save(under.key, { ...(under.state as object | undefined), sources: ep });
      nav.back();
    } else {
      nav.replace('title', { id: otherId });
      nav.save(nav.top().key, { sources: ep });
    }
  }, [otherId, titleBelow]);
  /** Leaves for Settings, or the form that adds a source. */
  const toSettings = useCallback(
    (page?: 'add') => {
      setSheet(undefined);
      void player.stop();
      openSettings(page && { page }, { gear });
    },
    [gear],
  );
  const addSource = useCallback(() => toSettings('add'), [toSettings]);
  const doAction = (a: FailAction): void => {
    if (a === 'app') {
      const url = appLink(failure?.browser);
      if (url) void Linking.openURL(url).catch(() => undefined);
    } else if (a === 'retry') retry();
    else if (a === 'other') other();
    else if (a === 'add') addSource();
    else if (a === 'settings') toSettings();
    else leave();
  };
  const firstAction = failure ? `player-${actions[0]}` : undefined;
  useEffect(() => {
    if (failure || card) {
      setSheet(undefined);
      setChannels(undefined);
    }
  }, [!!failure, card]);

  // ── Panels: another episode, another source (the normal play path; nothing opens while browsing) ──
  // They show what is asked for: while another episode opens, that one (its search is the one under way), not the
  // episode that played.
  const panelFor = isTitle ? (asked ?? (shown?.kind === 'title' ? shown : undefined)) : undefined;
  const targetEp =
    panelFor && panelFor.season !== undefined && panelFor.episode !== undefined
      ? { season: panelFor.season, episode: panelFor.episode }
      : undefined;
  const targetKey = panelFor ? titleKey(panelFor.title, panelFor.season, panelFor.episode) : undefined;
  const closePanel = useCallback(() => {
    setSheet(undefined);
    show(false);
  }, [show]);
  const pickEpisode = useCallback((ep: { season: number; episode: number }) => {
    setSheet(undefined);
    const { asked: a, playing: p } = player.getState();
    if (!a || (a.season === ep.season && a.episode === ep.episode)) return;
    const prefer =
      p && p.kind === 'title'
        ? { sourceId: p.sourceId, ...(p.candidate.group ? { group: p.candidate.group } : {}) }
        : undefined;
    void player.playTitle(a.title, ep, prefer);
  }, []);
  /** The next episode now (the button, the Next key): the normal path, as Up Next. */
  const playNextNow = useCallback(() => {
    setSheet(undefined);
    const p = player.getState().playing;
    if (p && p.kind === 'title' && p.episode !== undefined) void player.playNext();
  }, []);
  /** Skip's button: past the segment, or over credits with a next episode that episode. */
  const pressSkip = (s: Segment): void => {
    if (s.kind === 'credits' && nextEp) {
      setSheet(undefined);
      void player.playNext(true);
    } else skip(s);
  };
  /** The episode before this one in its season (the Previous key). */
  const playPrevious = useCallback(() => {
    const a = player.getState().asked;
    if (a && a.season !== undefined && a.episode !== undefined && a.episode > 1)
      pickEpisode({ season: a.season, episode: a.episode - 1 });
  }, [pickEpisode]);
  /** The episode asked for (what Previous goes back from, also while it opens) is not its season's first. */
  const hasPrevious = !!asked && asked.season !== undefined && asked.episode !== undefined && asked.episode > 1;
  const pickSource = useCallback((source: Source, candidate: Candidate) => {
    setSheet(undefined);
    const { asked: a, playing: p, working: w } = player.getState();
    if (!a) return;
    const ep = a.season !== undefined && a.episode !== undefined ? { season: a.season, episode: a.episode } : undefined;
    const same =
      !w &&
      p &&
      p.kind === 'title' &&
      p.userKey === titleKey(a.title, a.season, a.episode) &&
      p.sourceId === source.entry.id &&
      p.candidate.key === candidate.key;
    if (!same) void player.playCandidate(source, candidate, a.title, ep);
  }, []);
  const pinned = useMemo(
    () =>
      playing && playing.kind === 'title' && playing.userKey === targetKey
        ? { sourceId: playing.sourceId, key: playing.candidate.key }
        : undefined,
    [playing, targetKey],
  );
  useEffect(() => {
    if (firstAction) focusSoon(firstAction);
  }, [firstAction, failure?.message]);

  // ── Number entry (live): digits, then OK or 2 s of rest; '0' alone recalls the previous channel ──
  const findNumber = useCallback((n: number) => {
    const f = numberAt(n);
    return f && readRow(f);
  }, []);
  const numbers = useMemo(
    () =>
      createNumberEntry({
        commit: (n) => {
          const f = numberAt(n);
          if (!f) return false;
          void readRow(f).then((r) => {
            if (r) void player.playChannel(r.source, r.channel, { zap: f.zap() });
          });
          return true;
        },
        recall: () => player.recall(),
      }),
    [],
  );
  useEffect(() => () => numbers.dispose(), [numbers]);

  // ── Keys (before norigin) ──
  const onKey = (e: KeyEvent): boolean => {
    const k = e.key;
    const seekKey = k === 'left' || k === 'right' || k === 'ff' || k === 'rw';
    // The desktop's small window: Back (Esc) brings the full window back.
    if (small && k === 'back') {
      if (e.type === 'down' && !e.repeat) void playback.pip(false);
      return true;
    }
    if (e.type === 'up') {
      if (seekKey && seeker.target() !== undefined) {
        seeker.release();
        if (hud) show(false);
        else flashStrip();
        return true;
      }
      return false;
    }
    if (card) {
      // The card holds the remote: Back and Stop cancel it (to the title page), play plays, OK and the arrows move on
      // its buttons.
      if (k === 'back' || k === 'stop') {
        if (!e.repeat) cancelUpNext();
        return true;
      }
      if (k === 'play' || k === 'playpause' || k === 'next') {
        if (!e.repeat) playUpNext();
        return true;
      }
      return !(k === 'ok' || k === 'left' || k === 'right' || k === 'up' || k === 'down');
    }
    // Locked: every key (Back, OK, the arrows: a tablet's keyboard) only shows "Tap to unlock".
    if (isLocked) {
      if (!e.repeat) flashUnlock();
      return true;
    }
    // Skip alone holds OK (skips, or plays the next episode over credits) and Back (hides it); every other key goes on
    // as without it.
    // The bar alone: OK seeks now, Back drops the seek; the arrows go on below (Up and Down show the HUD).
    const stripOn = strip && !hud;
    if (stripOn && (k === 'ok' || k === 'back')) {
      if (!e.repeat) {
        if (k === 'ok') seeker.release();
        else seeker.cancel();
        endStrip();
      }
      return true;
    }
    if (skipAlone && seg && (k === 'ok' || k === 'back')) {
      if (!e.repeat) {
        if (k === 'ok') pressSkip(seg);
        else setSkipOff(seg);
      }
      return true;
    }
    if (k === 'back') {
      if (e.repeat) return true;
      if (numbers.clear()) return true;
      // Full screen goes first, as Esc does in every window.
      if (appWindow?.full) {
        appWindow.setFull(false);
        return true;
      }
      // The HUD goes first; while opening, waiting or failed, Back leaves at once.
      if (hud && !failure && !working && !waiting) {
        setHud(false);
        if (seg) setQuiet(seg); // Back clears the screen: Skip does not come back alone
        return true;
      }
      leave();
      return true;
    }
    if (k === 'stop') {
      if (!e.repeat) leave();
      return true;
    }
    const wasHidden = !hud;
    // Next and previous: the next or previous episode (the normal play path), another channel.
    if (k === 'next' || k === 'prev') {
      if (!e.repeat) {
        if (live) player.zap(k === 'next' ? 1 : -1);
        else if (k === 'next') playNextNow();
        else playPrevious();
      }
      show(false);
      return true;
    }
    if (k === 'full' && appWindow) {
      if (!e.repeat) toggleFull();
      return true;
    }
    if (k === 'info') {
      if (e.repeat) return true;
      if (hud && !sticky) setHud(false);
      else show();
      return true;
    }
    // Channels: digits pick one by number, Up/Down zap, also over the error screen; CH± goes to the shell, which zaps.
    if (live) {
      if (k.length === 1 && k >= '0' && k <= '9') {
        if (!e.repeat) numbers.digit(k);
        return true;
      }
      if (k === 'ok' && numbers.store.getState().digits) {
        if (!e.repeat) numbers.ok();
        return true;
      }
      if (k === 'up' || k === 'down') {
        player.zap(k === 'up' ? 1 : -1);
        show(false);
        return true;
      }
      if (k === 'chup' || k === 'chdown') {
        show(false);
        return false;
      }
    } else if (k === 'chup' || k === 'chdown') {
      return true; // a film does not zap
    }
    if (failure) return false; // the error screen's buttons move with norigin
    // Left (from the hidden HUD or its first button) opens the channel list, Guide the playing channel's guide.
    if (live && ((k === 'left' && (wasHidden || getCurrentFocusKey() === RESTART)) || k === 'guide')) {
      if (!e.repeat) openChannels(k === 'guide' ? 'pane' : 'list');
      return true;
    }
    // Right with the HUD hidden goes back to the channel watched before ('0' does the same).
    if (live && k === 'right' && wasHidden && player.getState().previous) {
      if (!e.repeat) player.recall();
      return true;
    }
    if (seekable) {
      // Hidden, the HUD stays hidden: only the bar shows while the keys seek.
      if (
        k === 'ff' ||
        k === 'rw' ||
        ((k === 'left' || k === 'right') && (wasHidden || getCurrentFocusKey() === BAR))
      ) {
        seekBy(k === 'right' || k === 'ff' ? 1 : -1, e.repeat);
        if (wasHidden) flashStrip();
        else show();
        return true;
      }
    }
    // OK with the HUD hidden pauses or plays a title, and shows it.
    if (titlePauses && k === 'ok' && wasHidden) {
      if (!e.repeat) togglePause();
      show();
      return true;
    }
    // The remote's media keys: Play/Pause on whatever pauses (a channel too, live or past), Rewind and Fast-forward 10 s
    // on a live channel inside what its stream holds.
    if (pausable && (k === 'playpause' || k === 'play' || k === 'pause')) {
      if (!e.repeat) {
        const s = playback.state().status;
        if (k === 'playpause' || (k === 'play' && s === 'paused') || (k === 'pause' && s !== 'paused')) togglePause();
      }
      show(false);
      return true;
    }
    if (live && (k === 'rw' || k === 'ff')) {
      if (!e.repeat) liveSeek(k === 'ff' ? 1 : -1);
      return true;
    }
    // The hidden HUD: the first key shows it and does nothing else.
    if (wasHidden) {
      endStrip();
      show();
      return true;
    }
    show(false);
    return false;
  };
  useKey(onKey);
  /** Keys the channel list leaves to the player: digits (and OK after them) pick a channel by number, CH± zaps. */
  const passToPlayer = useCallback(
    (e: KeyEvent): boolean =>
      e.key === 'chup' ||
      e.key === 'chdown' ||
      (e.key.length === 1 && e.key >= '0' && e.key <= '9') ||
      (e.key === 'ok' && !!numbers.store.getState().digits),
    [numbers],
  );

  // ── Phone and desktop: a tap on the picture shows or hides the HUD ──
  // The tap that shows the HUD only shows it: its controls take touches a moment later (else the same tap would land on
  // the play/pause button that has just appeared under the finger).
  const [guarded, guard] = useFlash(REVEAL_TAP_MS);
  const tap = useCallback(() => {
    if (card) return;
    if (isLocked) {
      flashUnlock();
      return;
    }
    if (hud && !stickyNow.current) {
      setHud(false);
      return;
    }
    if (!hud) guard();
    show(false);
  }, [card, hud, isLocked, show, flashUnlock, guard]);
  // A double-click toggles full screen; its two clicks also show and hide the HUD, which ends as it was.
  const lastClick = useRef(0);
  const click = useCallback(() => {
    const at = Date.now();
    const double = at - lastClick.current < DOUBLE_CLICK_MS;
    lastClick.current = double ? 0 : at;
    tap();
    if (double && !card && !isLocked) toggleFull();
  }, [tap, card, isLocked]);
  const lock = useCallback(() => {
    setLocked(true);
    setHud(false);
    flashUnlock();
  }, [flashUnlock]);
  const unlock = useCallback(() => {
    setLocked(false);
    hideUnlock();
    show(false);
  }, [show, hideUnlock]);

  // ── Device: full screen while here ──
  // Phones and touch screens' browsers; where the app is a window (appWindow) only the user turns it on. The desktop's
  // small window is not full screen; the full window comes back to it.
  useEffect(() => {
    platform.immersive(!small);
  }, [small]);
  useEffect(
    () => () => {
      void playback.pip(false); // a channel going back to Live plays on in its preview, in the full window
      platform.immersive(false);
      appWindow?.setFull(false);
    },
    [],
  );
  /** Floats the picture, or brings it back. Straight from the press: a browser refuses it later. */
  const togglePip = useCallback(() => {
    const on = !playback.state().pip;
    if (on) setHud(false);
    void playback.pip(on).then((now) => {
      if (!on || now === true) return;
      // The system's reason and its codes are for a bug report, never on the screen.
      if (now) console.warn('Picture in picture:', now.why, now.detail ?? '');
      toast(now && (now.why === 'unsupported' || now.why === 'backgroundMode') ? t.pipNone : t.pipFailed, 'error');
    });
  }, [t]);

  // ── Look ──
  // Wide screens (TV, desktop): the title at the top left (the logo or the name, the episode, the tags;
  // paused, the synopsis), the clock and when it ends at the top right; at the bottom a row of icons (the focused one
  // says what it is) over the bar. Phones: back, lock and Playback at the top, play/pause in the middle, the title, its
  // icons, the bar and what plays (audio, subtitles, speed: a tap opens them) at the bottom.
  const now = useMinute();
  const prog = useProgramme(shown);
  const touch = !u.tv;
  const g = u.gutter;
  // Landscape on a phone: nothing under the notch, the Dynamic Island or the rounded corners.
  const left = Math.max(g, frame.left),
    right = Math.max(g, frame.right);
  const top = frame.top + u.size(12, 48);
  const bottom = frame.bottom + u.size(16, 48);
  const name = zapping
    ? zapping.channel.name
    : shown
      ? shown.kind === 'title'
        ? shown.title.name
        : shown.channel.name
      : '';
  // The channel's logo, of the one a zap moves to (not the one that still plays) as its name and number.
  const channelLogo = zapping
    ? zapping.channel.logo
    : shown && shown.kind === 'channel'
      ? shown.channel.logo
      : undefined;
  const number = zapping
    ? zapping.channel.number
    : shown && shown.kind === 'channel'
      ? shown.channel.number
      : undefined;
  const ep = epInfo && shown && epInfo.key === shown.userKey ? epInfo : undefined;
  const sub =
    shown && shown.kind === 'title' && shown.season !== undefined && shown.episode !== undefined
      ? `${episodeCode(shown.season, shown.episode)}${ep && ep.name ? ` · ${ep.name}` : ''}`
      : undefined;
  const release = shown && shown.kind === 'title' ? shown.candidate : undefined;
  // A phone has no room for what does not change the picture or the sound: the container and the size.
  // The quality is the playing picture's own once known: what a release's name says may be missing or wrong.
  const tags = [...(quality ? [quality] : []), ...(release?.tags ?? []).filter((x) => !quality || !RESOLUTION.test(x))]
    .filter((x) => !u.stacked || (x !== release?.container && !/ [MG]B$/.test(x)))
    .slice(0, 4);
  const heading = zapping ? '' : name;
  const subline = sub ?? (shown && shown.kind === 'channel' ? prog?.now?.title : undefined);
  const artwork =
    shown && shown.kind === 'title'
      ? (shown.title.poster ?? shown.title.backdrop)
      : shown
        ? shown.channel.logo
        : undefined;
  // What the system's own controls show (lock screen, Control Center, a browser's media session) and their "next" and
  // "previous", while there are some.
  useEffect(() => {
    playback.setNowPlaying({
      ...(heading ? { title: heading } : {}),
      ...(subline ? { subtitle: subline } : {}),
      ...(artwork ? { artwork } : {}),
      ...(nextEp && !card ? { next: playNextNow } : {}),
      ...(hasPrevious && !card ? { previous: playPrevious } : {}),
    });
    return () => playback.setNowPlaying({});
  }, [heading, subline, artwork, nextEp, hasPrevious, card, playNextNow, playPrevious]);
  const busy = working || status === 'opening' || status === 'buffering';
  // The show's art while the next title opens, and behind the Up Next card at the end.
  const backdrop = (working || card) && shown && shown.kind === 'title' ? shown.title.backdrop : undefined;
  const visible = ((hud && !isLocked) || !!failure) && !channels;
  const stripOn = strip && !hud && seekable && !failure && !channels && !isLocked && !card;
  const fade = useTo({ opacity: visible ? 1 : 0 }, visible ? 150 : 200);
  // The subtitle lines move above the bottom controls while they show.
  const [controlsHeight, setControlsHeight] = useState(0);
  useEffect(() => {
    // On a phone on its side the controls reach the middle: over Play / Pause too.
    const middle = u.stacked && u.width > u.height ? u.height / 2 + 44 : 0;
    playback.setSubtitleRoom(visible && !failure ? Math.max(bottom + controlsHeight, middle) : 0);
  }, [visible, failure, bottom, controlsHeight, u]);
  useEffect(() => () => playback.setSubtitleRoom(0), []);
  const paused = status === 'paused';
  // Paused, a film or an episode tells what it is about (mounted only then: nothing runs while playing).
  const pausedInfo = isTitle && paused && visible && !failure && !working && !card;
  // When it ends: with the HUD on a wide screen, paused on a phone.
  const endsShown = isTitle && seekable && visible && !failure && !working && !card && (paused || !u.stacked);
  // Not on a phone on its side, where it would lie over the picture.
  const synopsis =
    pausedInfo && !(u.stacked && u.width > u.height) && shown && shown.kind === 'title'
      ? (ep?.overview || shown.title.overview || '').trim()
      : '';
  // Every box-none layer of the HUD follows this: react-native-web's box-none gives its children pointer events again, so
  // a hidden HUD must say none at each layer, or its invisible buttons take the taps.
  const through = visible && (!guarded || !!failure) ? pe.boxNone : pe.none;

  const nameLine =
    shown && shown.kind === 'channel' ? (
      <View style={{ flexDirection: 'row', alignItems: 'center' }} testID="player-name">
        {/* The channel's logo, known from its list: recognised from the sofa before its name is read. */}
        {channelLogo ? (
          <View style={{ marginRight: u.size(12, 24) }}>
            <LogoPlate uri={channelLogo} name={name} width={u.size(56, 112)} height={u.size(34, 68)} />
          </View>
        ) : null}
        {number !== undefined ? (
          <Text variant="title" style={{ marginRight: u.size(10, 24), color: media.bone }}>
            {String(number)}
          </Text>
        ) : null}
        <ChannelName name={name} variant="title" quality={zapping ? undefined : quality} />
      </View>
    ) : (
      <Text variant="title" numberOfLines={1} testID="player-name">
        {name}
      </Text>
    );
  const info =
    isTitle && tags.length && !failure ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }} testID="player-tags">
        {tags.map((t) => (
          <Chip
            key={t}
            label={localTag(t, lang)}
            tone="outline"
            style={{ marginTop: u.size(4, 12), marginRight: u.size(6, 12) }}
          />
        ))}
      </View>
    ) : null;

  // Wide: the title block, Paper on the scrim (red only for Play, pressed and live).
  const titleWide = (
    <View style={{ flexDirection: 'row', flex: 1 }}>
      <View style={{ flex: 1, maxWidth: u.px(paused ? 1240 : 1040) }}>
        {isTitle && logoUri ? (
          <Logo uri={logoUri} width={u.px(560)} height={u.px(120)} logoWidth={u.px(520)}>
            {nameLine}
          </Logo>
        ) : (
          nameLine
        )}
        {sub ? (
          <Text variant="heading" numberOfLines={1} style={{ marginTop: u.px(10) }} testID="player-episode">
            {sub}
          </Text>
        ) : null}
        {zapping ? (
          <Text variant="body" tone="ash" numberOfLines={1} style={{ marginTop: u.px(6) }}>
            {zapping.sourceName}
          </Text>
        ) : null}
        {info}
        {synopsis ? (
          <Text
            variant="body"
            tone="ash"
            numberOfLines={3}
            // Clear of a side panel.
            style={{ marginTop: u.px(18), maxWidth: u.px(1000) }}
            testID="player-synopsis"
          >
            {synopsis}
          </Text>
        ) : null}
      </View>
    </View>
  );

  const backButton =
    touch && !failure ? (
      <IconButton
        overVideo
        icon="back"
        label={t.back}
        focusKey="player-back"
        onPress={leave}
        size={u.stacked ? 40 : u.button}
      />
    ) : null;
  // Where the build can float the picture, once the stream plays.
  const canPip = !!pip && !failure && !working && opened;
  const fullButton: { icon: IconName; label: string } | undefined = appWindow
    ? full
      ? { icon: 'collapse', label: t.exitFullScreen }
      : { icon: 'expand', label: t.fullScreen }
    : undefined;
  const lockButton =
    gestures && touch && !failure ? (
      <IconButton overVideo icon="lock" label={t.lock} onPress={lock} size={40} testID="player-lock" />
    ) : null;

  const header = u.stacked ? (
    <View style={{ paddingTop: top, paddingLeft: left, paddingRight: right }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {backButton}
        {lockButton ? <View style={{ marginLeft: 12 }}>{lockButton}</View> : null}
        <View style={{ flex: 1 }} />
        {canPip ? (
          <View style={{ marginRight: 12 }}>
            <IconButton
              overVideo
              icon="pip"
              label={t.pip}
              on={floating}
              focusKey={PIP}
              testID={PIP}
              onPress={togglePip}
              size={40}
            />
          </View>
        ) : null}
        {fullButton ? (
          <View style={{ marginRight: 12 }}>
            <IconButton
              overVideo
              icon={fullButton.icon}
              label={fullButton.label}
              focusKey={FULL}
              testID={FULL}
              onPress={toggleFull}
              size={40}
            />
          </View>
        ) : null}
        {failure ? null : (
          <IconButton
            overVideo
            icon="settings"
            label={t.playback}
            focusKey={PLAYBACK}
            testID={PLAYBACK}
            onPress={open.playback}
            size={40}
          />
        )}
      </View>
      {synopsis || endsShown ? (
        <View style={{ marginTop: 10 }}>
          {endsShown ? <EndsAt variant="caption" /> : null}
          {synopsis ? (
            <Text variant="caption" tone="ash" numberOfLines={4} style={{ marginTop: 4 }} testID="player-synopsis">
              {synopsis}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  ) : (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingTop: top,
        paddingLeft: left,
        paddingRight: right,
      }}
    >
      {backButton ? <View style={{ marginRight: u.px(24) }}>{backButton}</View> : null}
      {titleWide}
      {lockButton ? <View style={{ marginLeft: u.px(24) }}>{lockButton}</View> : null}
      <View style={{ marginLeft: u.px(32), alignItems: 'flex-end' }}>
        <Text variant="title" style={[font('500'), tabular]}>
          {formatTime(now, lang)}
        </Text>
        {endsShown ? (
          <View style={{ marginTop: u.px(4) }}>
            <EndsAt variant="body" />
          </View>
        ) : null}
      </View>
    </View>
  );

  const programme = live ? (
    <View
      testID="player-programme"
      style={{ marginBottom: u.size(14, 28), maxWidth: u.stacked ? undefined : u.px(1100) }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <LiveBadge />
        {prog.now && !zapping ? (
          <Text variant="caption" tone="ash" style={[tabular, { marginLeft: u.size(8, 16) }]}>
            {formatSpan(prog.now.start, prog.now.end, lang)}
          </Text>
        ) : null}
      </View>
      {prog.now && !zapping ? (
        <Text variant={u.stacked ? 'heading' : 'title'} numberOfLines={1} style={{ marginTop: u.size(6, 14) }}>
          {prog.now.title}
        </Text>
      ) : (
        <Text variant="body" tone="ash" numberOfLines={1} style={{ marginTop: u.size(6, 14) }}>
          {prog.known && !zapping ? lt.noGuide : ' '}
        </Text>
      )}
      {prog.now && !zapping ? (
        <View style={{ marginTop: u.size(8, 14) }}>
          <LiveLine start={prog.now.start} end={prog.now.end} on={visible} />
        </View>
      ) : null}
      {prog.next && !zapping ? (
        <Text variant="caption" tone="ash" numberOfLines={1} style={[tabular, { marginTop: u.size(6, 12) }]}>
          {`${formatTime(prog.next.start, lang)}  `}
          <Text variant="caption">{prog.next.title}</Text>
        </Text>
      ) : null}
    </View>
  ) : shown && shown.kind === 'channel' && shown.catchup ? (
    <View style={{ marginBottom: u.size(12, 24) }}>
      <Text variant={u.stacked ? 'heading' : 'title'} numberOfLines={1}>
        {shown.catchup.title}
      </Text>
      <Text variant="caption" tone="ash" style={[tabular, { marginTop: u.size(4, 8) }]}>
        {formatSpan(shown.catchup.start, shown.catchup.end, lang)}
      </Text>
    </View>
  ) : null;

  const skipInRow = skippable && hud;
  const skipButton = seg ? (
    <SkipPill seg={seg} label={toNext ? t.next : t.skip[seg.kind]} focusKey={SKIP} onPress={() => pressSkip(seg)} />
  ) : null;
  const gapX = u.size(14, 18);
  // A phone's buttons end at the right edge, in line with the gear and the time left: their gap is before them.
  const spaced = u.stacked ? { marginLeft: gapX } : { marginRight: gapX };
  const icon = (
    key: string,
    name: IconName,
    label: string,
    onPress: () => void,
    on?: boolean,
    end?: boolean,
  ): ReactElement => (
    <View key={key} style={spaced}>
      <HudIcon icon={name} label={label} focusKey={key} testID={key} onPress={onPress} on={on} end={end} />
    </View>
  );
  /** A button that opens something: on a live channel these are against the right edge. */
  const opener = (key: string, name: IconName, label: string, onPress: () => void, on?: boolean): ReactElement =>
    icon(key, name, label, onPress, on, live);
  // ── Live controls: Restart, the previous channel, back 10 s, play/pause, forward 10 s, the next channel;
  //    Back to live; then the panels. Restart without catch-up opens the channel again. ──
  const sec = nowSec();
  const onAir = prog.now && prog.now.start <= sec && prog.now.end > sec ? prog.now : undefined;
  const canRestart = live && shown && shown.kind === 'channel' && restartable(shown.channel, onAir, sec);
  const restartFrom = useLatest(canRestart && onAir ? onAir : undefined);
  /** Restart: the programme on air from its start through catch-up; without catch-up (or a programme on
   *  air) it opens the channel again, closed first as every open (a stuck picture comes back). */
  const restart = useCallback(() => {
    show(false);
    const p = player.getState().playing;
    if (!p || p.kind !== 'channel') return;
    const from = restartFrom.current;
    void sources.get(p.sourceId).then((source) => {
      if (!source) toast(t.sourceGone, 'error');
      else if (from) void player.playChannel(source, p.channel, { catchup: from });
      else void player.playChannel(source, p.channel);
    });
  }, [show, t]);
  /** Says what it does: the programme from its start, or the channel opened again. */
  const restartButton = canRestart
    ? icon(RESTART, 'restart', t.restart, restart)
    : icon(RESTART, 'refresh', t.reload, restart);
  const zapBy = useCallback(
    (dir: 1 | -1) => {
      player.zap(dir);
      show(false);
    },
    [show],
  );
  const zapDown = useCallback(() => zapBy(-1), [zapBy]);
  const zapUp = useCallback(() => zapBy(1), [zapBy]);
  const scrub = useCallback(
    (s: number | undefined) => {
      seekTarget.setState({ scrub: s });
      show(false);
    },
    [show],
  );
  const barSeek = useCallback(
    (s: number) => {
      seekTo(s);
      show(false);
    },
    [seekTo, show],
  );
  const bar = seekable ? <Position focusKey={BAR} onPress={togglePause} onScrub={scrub} onSeek={barSeek} /> : null;
  /** A phone's ±10 s: the title's seek, or inside what a channel's stream holds. */
  const step = (dir: 1 | -1): void => {
    if (!seekable) return liveSeek(dir);
    seekBy(dir, false);
    show(false);
  };
  const stepBack = (seekable && !gestures) || canBack;
  const stepForward = (seekable && !gestures) || canForward;
  const playPauseIcon = (): ReactElement =>
    icon(PLAYPAUSE, paused ? 'play' : 'pause', paused ? t.play : t.pause, togglePause);
  const toLiveButton = canToLive ? (
    <View key={TO_LIVE} style={spaced}>
      <SkipPill icon="live" label={t.toLive} focusKey={TO_LIVE} onPress={backToLive} />
    </View>
  ) : null;
  const liveTransport = live
    ? [
        restartButton,
        <View key="gap" style={{ width: gapX * 2 }} />,
        icon(PREV_CH, 'previous', t.chDown, zapDown),
        canBack ? icon(BACK_10, 'rewind', t.rewind, liveBack) : null,
        playPauseIcon(),
        canForward ? icon(FWD_10, 'forward', t.forward, liveForward) : null,
        icon(NEXT_CH, 'next', t.chUp, zapUp),
        <View key="flex" style={{ flex: 1 }} />,
        toLiveButton,
      ]
    : catchupItem
      ? [seekable ? null : playPauseIcon(), toLiveButton]
      : null;
  // A touch tablet focuses no icon, so no label would say what plays: it has the phone's chips under the bar instead.
  // A laptop with a touch screen has a mouse and keys, which the chips do not take: the icons.
  const chipsUnder = touch && gestures && !platform.mouse;
  // A remote's OK plays and pauses on the bar, so a TV has the button only for a title without one.
  const titleButton = isTitle && pausable && (!u.tv || !seekable);
  // Each panel once.
  const panelIcons = [
    episode ? opener(EPISODES, 'episodes', t.episodes, open.episodes, sheet === 'episodes') : null,
    isTitle ? opener(SOURCES, 'sources', t.sources, open.sources, sheet === 'sources') : null,
    nextEp && !card ? opener(NEXT, 'next', t.next, playNextNow) : null,
    live ? opener(CHANNELS, 'list', t.channels, listChannels, channels === 'list') : null,
  ];
  const buttons = (
    <FocusGroup
      focusKey="player-buttons"
      // Room above for the focused icon's name.
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: u.px(56),
        marginBottom: u.px(18),
        minHeight: u.px(68),
      }}
    >
      {titleButton ? playPauseIcon() : null}
      {liveTransport}
      {/* What moves in time, a wider gap, then what opens something (live: the flex already parts them). */}
      {titleButton || catchupItem ? <View style={{ width: gapX }} /> : null}
      {panelIcons}
      {/* What plays, each its own panel; the gear has the rest. */}
      {/* Each label says what plays ("Audio · Italiano 5.1"); the button of the open panel stays marked. */}
      {!chipsUnder && panels.audio
        ? opener(AUDIO, 'sound', said(t.audio, values.audio), open.audio, sheet === 'audio')
        : null}
      {!chipsUnder && panels.subtitles
        ? opener(SUBTITLES, 'tracks', said(t.subtitles, values.subtitles), open.subtitles, sheet === 'subtitles')
        : null}
      {!chipsUnder && panels.speed
        ? opener(SPEED, 'speed', said(t.speed, values.speed), open.speed, sheet === 'speed')
        : null}
      {canPip ? opener(PIP, 'pip', t.pip, togglePip) : null}
      {fullButton ? opener(FULL, fullButton.icon, fullButton.label, toggleFull) : null}
      {opener(PLAYBACK, 'settings', t.playback, open.playback, sheet === 'playback')}
      {skipInRow ? (
        <>
          <View style={{ flex: 1 }} />
          {skipButton}
        </>
      ) : null}
    </FocusGroup>
  );

  // A step's button and its gap to play/pause: the empty side when only the other step is there.
  const noStep = <View style={{ width: 88 }} />;
  // Phones: play/pause in the middle (with ±10 s where no double tap does it); a scrub's preview takes its place.
  const transport =
    u.stacked && pausable && !failure && !working && !scrubbing ? (
      <View style={[fill, through, { alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }]}>
        {/* A channel's 10 s go inside what its stream holds; no gesture does them. */}
        {stepBack ? (
          <>
            <IconButton
              overVideo
              icon="rewind"
              label={t.rewind}
              focusKey="player-rewind"
              onPress={() => step(-1)}
              size={48}
            />
            <View style={{ width: 40 }} />
          </>
        ) : stepForward ? (
          noStep
        ) : null}
        <HudIcon
          big
          icon={paused ? 'play' : 'pause'}
          label={paused ? t.play : t.pause}
          focusKey={PLAYPAUSE}
          onPress={togglePause}
        />
        {stepForward ? (
          <>
            <View style={{ width: 40 }} />
            <IconButton
              overVideo
              icon="forward"
              label={t.forward}
              focusKey="player-forward"
              onPress={() => step(1)}
              size={48}
            />
          </>
        ) : stepBack ? (
          noStep
        ) : null}
      </View>
    ) : null;

  // Phones: the bottom block.
  const phoneBottom = (
    <>
      {toLiveButton ? <View style={{ alignItems: 'flex-end', marginBottom: 12 }}>{toLiveButton}</View> : null}
      {programme}
      {shown && shown.kind === 'title' && sub ? (
        <>
          <Text variant="label" tone="ash" numberOfLines={1} testID="player-name">
            {name}
          </Text>
          <Text variant="heading" numberOfLines={1} style={{ marginTop: 2 }} testID="player-episode">
            {sub}
          </Text>
        </>
      ) : (
        nameLine
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
        <View style={{ flex: 1, minWidth: 0 }}>{info}</View>
        <FocusGroup focusKey="player-buttons" style={{ flexDirection: 'row' }}>
          {live ? restartButton : null}
          {panelIcons}
        </FocusGroup>
      </View>
      {bar}
      <TrackChips onAudio={open.audio} onSubtitles={open.subtitles} onSpeed={open.speed} />
      {skipInRow ? <View style={{ alignItems: 'flex-end', marginTop: 10 }}>{skipButton}</View> : null}
    </>
  );

  // Touch, live: ↺ goes back to the previous channel; on phones where no swipe zaps, ⌃ ⌄ too (each opens once the
  // presses rest). Wide screens have them in the controls' row.
  const zapStep = { marginBottom: u.size(14, 24) };
  const sideZap = !gestures && u.stacked;
  const zapButtons =
    touch && live && !failure && (previous || sideZap) ? (
      <View style={[{ position: 'absolute', right, top: 0, bottom: 0, justifyContent: 'center' }, through]}>
        {sideZap ? (
          <View style={zapStep}>
            <IconButton overVideo icon="chevron-up" label={t.chUp} size={52} onPress={zapUp} testID="player-ch-up" />
          </View>
        ) : null}
        {previous ? (
          <View style={sideZap ? zapStep : null}>
            <IconButton
              overVideo
              icon="recall"
              label={t.previous.replace('{name}', channelLabel(previous.channel).name)}
              size={52}
              onPress={() => {
                player.recall();
                show(false);
              }}
              testID="player-previous"
            />
          </View>
        ) : null}
        {sideZap ? (
          <IconButton
            overVideo
            icon="chevron-down"
            label={t.chDown}
            size={52}
            onPress={zapDown}
            testID="player-ch-down"
          />
        ) : null}
      </View>
    ) : null;

  const failText = failure
    ? failureText(t, pt, failure.message, isTitle || !shown || !!playFailure?.request, failure.browser, failure.codec)
    : undefined;

  if (small)
    return (
      <OnMedia.Provider value={true}>
        <PipWindow
          frame={small}
          t={t}
          paused={paused}
          busy={busy}
          {...(failText ? { failure: failText.title } : {})}
          {...(seekable
            ? { back: () => seekBy(-1, false), forward: () => seekBy(1, false) }
            : {
                ...(canBack ? { back: liveBack } : {}),
                ...(canForward ? { forward: liveForward } : {}),
              })}
          {...(pausable ? { togglePause } : {})}
          name={isTitle ? name : channelLabel(name).name}
          {...(sub ? { sub } : {})}
          {...(nextEp && !card ? { next: playNextNow } : {})}
          {...(hasPrevious && !card ? { previous: playPrevious } : {})}
          {...(seekable ? { seek: seekTo } : {})}
          {...(card
            ? { end: { play: playUpNext, countdown: autoplay } }
            : skippable && seg
              ? { skip: { seg, label: toNext ? t.next : t.skip[seg.kind], press: () => pressSkip(seg) } }
              : {})}
          expand={() => void playback.pip(false)}
          stop={() => quit(true)}
        />
      </OnMedia.Provider>
    );

  // Everything here is over video: the media palette, in every theme (sheets render in the layer, in the page's).
  return (
    <OnMedia.Provider value={true}>
      <View style={{ flex: 1 }} testID="screen-player">
        {backdrop ? (
          <View style={[fill, pe.none]}>
            <Backdrop uri={backdrop} width={u.width} height={u.height} />
            <View style={[fill, { backgroundColor: media.scrim }]} />
          </View>
        ) : null}
        {failure ? <View style={[fill, { backgroundColor: media.ink }]} /> : null}
        {gestures && touch ? (
          <Gestures
            onTap={tap}
            onLevel={() => setHud(false)}
            active={!isLocked && !card && !failure && !working}
            seekable={seekable}
            pausable={titlePauses}
            live={live}
            onSeek={seekTo}
            onScrub={scrub}
            onPlayPause={togglePause}
            onZap={zapBy}
          />
        ) : (
          <Pressable
            style={fill}
            onPress={appWindow ? click : tap}
            accessibilityLabel={t.controls}
            testID="player-tap"
          />
        )}
        {failure ? null : (
          <Working
            working={working}
            buffering={status === 'buffering' || status === 'opening'}
            waiting={waiting}
            logo={logoUri}
            retry={retrying}
            playing={playing}
            t={t}
          />
        )}
        {card && nextEp && shown && shown.kind === 'title' ? (
          <View
            style={[
              fill,
              pe.boxNone,
              {
                justifyContent: 'flex-end',
                alignItems: u.width < u.height ? 'center' : 'flex-end',
                paddingLeft: left,
                paddingRight: right,
                paddingBottom: bottom,
              },
            ]}
          >
            <UpNext
              key={upNext}
              ep={nextEp}
              art={nextEp.still ?? shown.title.backdrop}
              countdown={autoplay}
              onPlay={playUpNext}
              onCancel={cancelUpNext}
            />
          </View>
        ) : (
          <MotionView testID="player-hud" style={[fill, through, fade as object]}>
            {failure ? null : (
              <View style={[fill, pe.none]}>
                {/* Taller while paused: the synopsis stays legible over a bright picture. */}
                <Fade edge="top" to="scrim" size={u.size(200, synopsis ? 560 : 380)} />
                <Fade edge="bottom" to="scrim" size={u.size(300, 560)} />
              </View>
            )}
            {failure ? null : header}
            {transport}
            {zapButtons}
            {failure && failText ? (
              <View
                style={[
                  fill,
                  {
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingTop: top,
                    paddingBottom: bottom,
                    paddingLeft: left,
                    paddingRight: right,
                  },
                ]}
                testID="player-error"
              >
                <View
                  style={[
                    {
                      width: u.stacked ? '100%' : u.px(1000),
                      padding: u.size(22, 56),
                      borderRadius: u.radius.panel,
                      backgroundColor: media.scrim,
                      borderWidth: 1,
                      borderColor: media.hairline,
                      alignItems: 'center',
                    },
                  ]}
                >
                  <View style={{ marginBottom: u.size(16, 28) }}>
                    <Mark mood="one-eye-open" size={u.size(64, 112)} ink={media.bone} />
                  </View>
                  <Text
                    variant="title"
                    style={{ marginBottom: u.size(8, 16), textAlign: 'center' }}
                    accessibilityRole="header"
                  >
                    {failText.title}
                  </Text>
                  {/* The player's detail is an English diagnostic: never shown. */}
                  {failText.body ? (
                    <Text variant="body" tone="ash" style={{ textAlign: 'center' }}>
                      {failText.body}
                    </Text>
                  ) : null}
                  {failure.message === 'not-ready' && syncing ? (
                    <View style={{ width: '100%', maxWidth: u.size(280, 560) }}>
                      <SyncLine id={syncing} fallback=" " testID="player-sync" />
                    </View>
                  ) : null}
                  <FocusGroup
                    focusKey="player-actions"
                    style={{
                      // The primary action (first, focused) on the right of the others on wide screens.
                      flexDirection: u.stacked ? 'column' : 'row-reverse',
                      alignItems: u.stacked ? 'stretch' : 'center',
                      alignSelf: u.stacked ? 'stretch' : 'center',
                      marginTop: u.size(22, 44),
                    }}
                  >
                    {actions.map((a, i) => (
                      <View key={a} style={u.stacked ? { marginBottom: 10 } : { marginHorizontal: u.px(10) }}>
                        <ActionButton t={t} action={a} primary={i === 0 && a !== 'back'} onPress={() => doAction(a)} />
                      </View>
                    ))}
                  </FocusGroup>
                </View>
              </View>
            ) : (
              <View
                style={[through, { position: 'absolute', left, right, bottom }]}
                onLayout={(e) => setControlsHeight(e.nativeEvent.layout.height)}
              >
                {u.stacked ? (
                  phoneBottom
                ) : (
                  <>
                    {programme}
                    {buttons}
                    {bar}
                    {chipsUnder ? (
                      <TrackChips onAudio={open.audio} onSubtitles={open.subtitles} onSpeed={open.speed} />
                    ) : null}
                  </>
                )}
              </View>
            )}
          </MotionView>
        )}
        {stripOn ? (
          <View style={[fill, pe.none, { justifyContent: 'flex-end' }]}>
            <Fade edge="bottom" to="scrim" size={u.size(140, 260)} />
            <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: bottom }}>
              <SeekStrip />
            </View>
          </View>
        ) : null}
        {skipAlone ? (
          <View
            style={[pe.boxNone, { position: 'absolute', right, bottom: bottom + (stripOn ? u.size(50, 90) : 0) }]}
            testID="player-skip-alone"
          >
            {skipButton}
          </View>
        ) : null}
        {isLocked && unlockShown ? (
          <View style={[fill, pe.boxNone, { alignItems: 'center', justifyContent: 'center' }]}>
            <Button icon="unlock" label={t.unlock} onPress={unlock} focusable={false} testID="player-unlock" />
          </View>
        ) : null}
        {channels && live ? (
          // A page over the picture: drawn in the page's palette, like sheets.
          <OnMedia.Provider value={false}>
            <Channels start={channels} onClose={closeChannels} pass={passToPlayer} />
          </OnMedia.Provider>
        ) : null}
        {gestures &&
        touch &&
        status === 'playing' &&
        !isLocked &&
        !card &&
        !failure &&
        !working &&
        !channels &&
        !sheet ? (
          <GestureGuide live={live} seekable={seekable} room={{ top, right, bottom, left }} />
        ) : null}
        <NumberOverlay entry={numbers} find={findNumber} top={top} right={right} />
        {sheet === 'audio' ? (
          <AudioSheet onClose={closePanel} onUse={() => show(false)} pass={live ? CH : NO_KEYS} />
        ) : sheet === 'subtitles' ? (
          <SubtitlesSheet onClose={closePanel} onUse={() => show(false)} pass={live ? CH : NO_KEYS} />
        ) : sheet === 'speed' ? (
          <SpeedSheet onClose={closePanel} onUse={() => show(false)} pass={live ? CH : NO_KEYS} />
        ) : sheet === 'episodes' && panelFor && targetEp ? (
          <EpisodesSheet title={panelFor.title} at={targetEp} onPick={pickEpisode} onClose={closePanel} />
        ) : sheet === 'sources' && panelFor ? (
          <SourcesSheet
            key={targetKey}
            title={panelFor.title}
            ep={targetEp}
            subtitle={
              targetEp && (targetKey === shown?.userKey && sub ? sub : episodeCode(targetEp.season, targetEp.episode))
            }
            playing={pinned}
            overVideo
            onClose={closePanel}
            onPick={pickSource}
            onAddSource={addSource}
          />
        ) : sheet === 'playback' ? (
          <PlaybackSheet
            title={isTitle}
            episode={!!targetEp}
            onClose={closePanel}
            onUse={() => show(false)}
            pass={live ? CH : NO_KEYS}
          />
        ) : null}
      </View>
    </OnMedia.Provider>
  );
}

const CH: readonly Key[] = ['chup', 'chdown'];
/** Touch builds only (static). */
const gestures = platform.useGestures;
const NO_KEYS: readonly Key[] = [];

/** A line that did not play stays up this long while the next one opens; then "Opening". */
const TRYING_MS = 3500;
/** Work shows only after this much: a quick open never flashes anything. */
const LATE_MS = 400;

/** What the player shows while it works (docs/design.md › Moods and states): opening, after 400 ms only the title's
 *  logo pulsing, or without one the monk Drawing over "Opening"; a candidate that did not play, the small monk with
 *  one eye open while his ring turns, over what opens now, for up to 3.5 s; buffering, the bare ring on its scrim disc
 *  and after 3 s "Waiting…". At the first frame the opening monk wakes (his Play stamps) as he fades. */
function Working({
  working,
  buffering,
  waiting,
  logo,
  retry,
  playing,
  t,
}: {
  working: boolean;
  buffering: boolean;
  waiting: boolean;
  logo: string | undefined;
  retry: PlayState['retry'];
  playing: Playing | undefined;
  t: PlayerStrings;
}): ReactElement | null {
  const u = useUi();
  const late = useAfter(working, LATE_MS);
  // The line about a source that did not play, until TRYING_MS after the next one started.
  const [tryingAt, setTryingAt] = useState<number | undefined>();
  useEffect(() => {
    if (!retry) return setTryingAt(undefined);
    setTryingAt(retry.at);
    const timer = setTimeout(() => setTryingAt(undefined), Math.max(0, retry.at + TRYING_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [retry?.at]);
  // The monk shown while opening wakes on the first frame and fades with the card.
  const drawn = working && late && !logo && tryingAt === undefined;
  const [waking, setWaking] = useState(false);
  const was = useRef(false);
  useEffect(() => {
    const woke = was.current && !working && !buffering;
    was.current = drawn;
    if (!woke) return undefined;
    setWaking(true);
    const timer = setTimeout(() => setWaking(false), motion.fadeMs);
    return () => clearTimeout(timer);
  }, [drawn, working, buffering]);
  const fade = useTo({ opacity: waking ? 0 : 1 }, waking ? motion.fadeMs : 0);
  const center = [fill, pe.none, { alignItems: 'center' as const, justifyContent: 'center' as const }];
  if (waking)
    return (
      <MotionView style={[center, fade as object]}>
        <Mark mood="awake" size={u.size(64, 112)} />
      </MotionView>
    );
  if (working && tryingAt !== undefined && retry && playing?.kind === 'title') {
    const tag = playing.candidate.tags?.[0];
    const next = tag ? `${playing.sourceName} · ${tag}` : playing.sourceName;
    return (
      <View style={[center, { paddingHorizontal: u.gutter }]} testID="player-trying">
        <Mark mood="trying-next" size={u.size(29, 48)} blink={retry.at} />
        <Text variant="body" style={{ marginTop: u.size(12, 24), textAlign: 'center' }}>
          {t.tryingNext.replace('{next}', next)}
        </Text>
      </View>
    );
  }
  if (working)
    return late ? (
      <View style={center}>
        {logo ? (
          <Pulse testID="player-opening-logo">
            <Img uri={logo} width={u.size(220, 520)} height={u.size(72, 160)} fit="contain" />
          </Pulse>
        ) : (
          <>
            <Mark mood="drawing" size={u.size(64, 112)} />
            <Text variant="body" style={{ marginTop: u.size(14, 28) }} testID="player-opening">
              {t.opening}
            </Text>
          </>
        )}
      </View>
    ) : null;
  if (!buffering) return null;
  return (
    <View style={center}>
      <Busy size={u.size(40, 72)} disc testID="player-buffering" />
      {waiting ? (
        <View style={{ marginTop: u.size(12, 24) }} testID="player-waiting">
          <Chip label={t.waiting} tone="note" />
        </View>
      ) : null}
    </View>
  );
}

function ActionButton({
  t,
  action,
  primary,
  onPress,
}: {
  t: PlayerStrings;
  action: FailAction;
  primary: boolean;
  onPress(): void;
}): ReactElement {
  const label = { app: t.useApp, retry: t.retry, other: t.other, add: t.add, settings: t.settings, back: t.back }[
    action
  ];
  return (
    <Button
      primary={primary}
      icon={action === 'back' ? 'back' : undefined}
      label={label}
      focusKey={`player-${action}`}
      testID={`player-${action}`}
      onPress={onPress}
    />
  );
}
