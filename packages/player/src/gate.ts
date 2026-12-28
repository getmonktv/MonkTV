// The one platform-neutral implementation of the Playback rules (see types.ts). Engines only open, close and report.
import type { Platform } from '@monktv/platform/types';
import { DEFAULT_SUBTITLE_STYLE, languageKey, NO_ADJUSTMENTS, secondAllowed, StreamError } from './types';
import { subtitleRoom } from './subtitles';
import type {
  Adjustments,
  Controls,
  NowPlaying,
  Format,
  OpenResult,
  Playback,
  PlaybackState,
  PipRefusal,
  PlayFailure,
  Preferences,
  Stream,
  SubtitleStyle,
  Track,
  Volume,
} from './types';

export type EngineEvent =
  /** A status of 'ended' is sent as the engine sees it: the gate turns a live stream's into a drop. */
  | {
      type: 'state';
      patch: Partial<
        Pick<
          PlaybackState,
          | 'status'
          | 'position'
          | 'duration'
          | 'audio'
          | 'text'
          | 'audioId'
          | 'textId'
          | 'back'
          | 'ahead'
          | 'full'
          | 'controls'
          | 'size'
        >
      >;
    }
  | { type: 'seeked' }
  /** Only after open() resolved: a drop, a decode error. */
  | { type: 'failed'; error: StreamError };

export interface Engine {
  /** Resolves after the first media response matched `stream.format`; rejects (a StreamError) otherwise. After `signal`
   *  aborts it opens nothing more. */
  open(stream: Stream, signal: AbortSignal, emit: (e: EngineEvent) => void): Promise<void>;
  /** Closes whatever is open or opening. Resolves true once the engine confirmed it, false if it could not. */
  close(): Promise<boolean>;
  /** Live streams too, only inside the `back` and `ahead` it reported: answered with 'seeked' like any seek. */
  seek(seconds: number): void;
  pause(): void;
  resume(): void;
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  /** The second subtitle line, where `controls.secondText`. */
  selectText2?(id: string | null): void;
  /** The level the player's slide sets (Playback.volume); undefined where none can be set. */
  readonly volume?: Volume;
  /** What it can change while a stream plays (the build's `controls`). */
  readonly controls: Controls;
  /** The open stream's adjustments, all of them (only those `controls` allows differ from NO_ADJUSTMENTS). A new
   *  stream starts from NO_ADJUSTMENTS by itself. */
  adjust(a: Adjustments): void;
  /** The look of text subtitles for this stream and every later one. */
  style(s: SubtitleStyle): void;
  /** Picture in picture, where the build has it (`pip`). */
  readonly pip?: EnginePip;
  readonly system?: EngineSystem;
}

/** The picture's small window over other apps. It belongs to the one video, not to an open: a new stream keeps it. */
export interface EnginePip {
  /** Floats the picture or brings it back. Called straight from the user's press (no await before it). Resolves
   *  whether it floats now, or why the system refused (phones). */
  set(on: boolean): Promise<boolean | PipRefusal>;
  /** Whether it floats now: read when the app is hidden (a browser may float it by itself, with no event first). */
  floating(): boolean;
  /** Every change, whoever made it (the user closing the window too, the system floating it by itself). Called once,
   *  by the gate. `restored`: it stopped because the user brought the app back from it (phones), which shows at once. */
  watch(handler: (on: boolean, restored?: boolean) => void): void;
}

const NO_SYSTEM: SystemNow = {
  auto: false,
  paused: false,
  seekable: false,
  next: false,
  previous: false,
  title: '',
  subtitle: '',
  artwork: '',
  position: 0,
  duration: 0,
  rate: 0,
};

/** A live stream's reachable window around `at`, from the part the player holds (`start` to `end`). */
export const liveWindow = (start: number, end: number, at: number) => ({
  back: Math.max(0, at - start),
  ahead: Math.max(0, end - at),
});

/** The system's own controls (Now Playing, the lock screen and the shade, media keys, a floating window's buttons). */
export interface EngineSystem {
  /** What plays and what can be done, sent on every change (the position again only when it jumps). */
  update(now: SystemNow): void;
  /** A press on one of the system's buttons. Called once, by the gate. */
  command(handler: (c: SystemCommand) => void): void;
}

export interface SystemNow {
  /** A stream plays (not paused): leaving the app floats it. */
  auto: boolean;
  paused: boolean;
  /** A title of known length: the window's 10 s back and forward. */
  seekable: boolean;
  /** There is a next episode (Android's window has a button for it), or a previous one. */
  next: boolean;
  previous: boolean;
  /** What plays, for the lock screen and Control Center ('' when nothing does), and where: seconds, the length (0:
   *  live), the speed it moves at (0: paused). */
  title: string;
  subtitle: string;
  artwork: string;
  position: number;
  duration: number;
  rate: number;
}
/** The system's own buttons (the floating window's, the lock screen's, media keys): play, pause, the next and previous
 *  episode, a skip by these seconds (-10, 10), and the system's bar dragged to a time. The time is sent as it is: the
 *  system's own position moves on by itself between updates, so a skip worked out from it lands off. */
export type SystemCommand = 'play' | 'pause' | 'next' | 'previous' | { skip: number } | { to: number };

/** The stream slot shared by the tabs and windows of this app on this device. */
export interface Slot {
  /** Asks the holder to close and waits for its confirmation. False when it never confirms. */
  take(): Promise<boolean>;
  /** Nothing is open or opening here: a new tab need not ask this one. */
  release(): void;
  /** Another tab took the slot: close, then resolve (that confirms it). */
  onTaken(handler: () => Promise<void>): void;
  /** Takes the slot only if nobody holds it (a trailer never takes a stream from another tab). A stored holder that
   *  does not answer is gone and is replaced. False when no holder can be stored: nothing tells who plays. */
  borrow(): Promise<boolean>;
}

/** What the gate needs from the platform. `visible` is read when an open starts (events do not repeat it). */
export type PlatformEvents = Pick<Platform, 'onVisibility' | 'onNetwork' | 'online' | 'visible'>;

/** An engine that can change nothing while a stream plays. */
export const NO_CONTROLS: Controls = {
  speed: false,
  textDelay: false,
  audioDelay: false,
};

const SUPERSEDED: OpenResult = { ok: false, superseded: true };
const BUSY: PlayFailure = { reason: 'busy', detail: 'Another window of the app is playing and did not stop' };
const OFFLINE: PlayFailure = { reason: 'offline', detail: 'The device is offline' };

function toFailure(e: unknown): PlayFailure {
  if (e instanceof StreamError)
    return {
      reason: e.reason,
      detail: e.detail,
      ...(e.status === undefined ? {} : { status: e.status }),
      ...(e.browser ? { browser: e.browser } : {}),
      ...(e.codec ? { codec: e.codec } : {}),
    };
  // Anything else may carry a URL in its message: never copied.
  return { reason: 'network', detail: 'The stream could not be opened' };
}

export function httpError(status: number): StreamError {
  if (status === 404 || status === 410)
    return new StreamError('not-found', `HTTP ${status}: the stream does not exist`, status);
  if (status >= 400 && status < 500)
    return new StreamError(
      'refused',
      `HTTP ${status}: the server refused the stream (expired, forbidden or account full)`,
      status,
    );
  if (status === 509) return new StreamError('refused', 'HTTP 509: the account is over its limit', status);
  return new StreamError('network', `HTTP ${status}: the server failed`, status);
}

/** What the first answer to a link that does not say its format is (Format 'other': a .php, an .mpd, no extension),
 *  from its Content-Type and its first bytes. Android's FirstAnswer.kt and mpv's HttpSource read it the same way. */
export function answerKind(contentType: string | null, head: Uint8Array): 'hls' | 'dash' | 'ts' | 'flv' | 'media' {
  const ct = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (/mpegurl$/.test(ct)) return 'hls'; // application/vnd.apple.mpegurl, application/x-mpegurl, audio/mpegurl
  if (ct === 'application/dash+xml') return 'dash';
  let i = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0; // a UTF-8 byte order mark
  while (i < head.length && head[i]! <= 0x20) i++;
  const text = String.fromCharCode.apply(null, Array.from(head.subarray(i, i + 512)));
  if (text.indexOf('#EXTM3U') === 0) return 'hls';
  if (text[0] === '<' && text.indexOf('<MPD') >= 0) return 'dash';
  if (head[0] === 0x46 && head[1] === 0x4c && head[2] === 0x56) return 'flv'; // "FLV"
  if (!notMedia('ts', null, head)) return 'ts';
  return 'media';
}

/** Why a response is not media of `format` (an HTML page, a placeholder video, an empty answer), or undefined. */
export function notMedia(format: Format, contentType: string | null, head?: Uint8Array): string | undefined {
  const ct = (contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (/^(text\/html|application\/json|image\/)/.test(ct) || (ct.indexOf('text/') === 0 && format !== 'hls'))
    return `The server answered ${ct}, not a video`;
  if (format === 'ts' && /^video\/(mp4|webm|x-matroska)$/.test(ct))
    return 'The server answered with another video instead of the stream';
  if (!head) return undefined;
  if (head.length === 0) return 'The server answered with nothing';
  let i = 0;
  while (i < head.length && head[i]! <= 0x20) i++;
  if (head[i] === 0x3c || head[i] === 0x7b) return 'The server answered with a page, not a video'; // '<' or '{'
  if (format === 'ts' && head.length >= 188) {
    for (let k = 0; k < 188; k++)
      if (head[k] === 0x47 && (head.length < k + 189 || head[k + 188] === 0x47)) return undefined;
    return 'The answer is not an MPEG-TS stream';
  }
  return undefined;
}

/** The first track of the first language in `langs` that has one, listed order (the file's own, then the files next
 *  to it, best timed first); a forced one only when its language has no other. */
const pick = (tracks: Track[], langs: string[]) => {
  for (const l of langs) {
    const all = tracks.filter((x) => !!x.language && languageKey(x.language) === languageKey(l));
    const t = all.find((x) => !x.forced && !/\bforced\b/i.test(x.label)) ?? all[0];
    if (t) return t;
  }
  return undefined;
};

/** Settles with `p`, or rejects as soon as `signal` aborts: a superseded open never waits for a slow resolve. */
const until = <T>(p: Promise<T>, signal: AbortSignal) =>
  new Promise<T>((ok, ko) => {
    signal.addEventListener('abort', () => ko(new StreamError('network', 'Aborted')));
    p.then(ok, ko);
  });

/** How far a file's length may move while it plays and still be its length: the last frame past the declared end. */
const LENGTH_SLACK_S = 2;

const blank = (): PlaybackState => ({
  status: 'idle',
  position: 0,
  duration: 0,
  live: false,
  audio: [],
  text: [],
  adjustments: NO_ADJUSTMENTS,
  behind: 0,
  back: 0,
  ahead: 0,
  full: false,
  pip: false,
});

const clamp = (v: number | undefined, min: number, max: number, was: number): number =>
  typeof v === 'number' && isFinite(v) ? Math.round(Math.min(max, Math.max(min, v)) * 1000) / 1000 : was;

/** Only what the engine can do moves away from NO_ADJUSTMENTS. */
function adjusted(was: Adjustments, patch: Partial<Adjustments>, can: Controls, fixedSpeed: boolean): Adjustments {
  return {
    speed: can.speed && !fixedSpeed ? clamp(patch.speed, 0.5, 2, was.speed) : 1,
    textDelay: can.textDelay ? clamp(patch.textDelay, -30, 30, was.textDelay) : 0,
    audioDelay: can.audioDelay ? clamp(patch.audioDelay, -10, 10, was.audioDelay) : 0,
  };
}

const sameStyle = (a: SubtitleStyle, b: SubtitleStyle) =>
  a.size === b.size && a.position === b.position && a.color === b.color && a.background === b.background;

/** A live stream that buffers this long while shown has stopped: it ends as 'network', not retried. No engine catches
 *  data that arrives without playing, or a server that keeps the socket open and sends nothing. */
const STALL_MS = 20_000;

/** How far behind live a live stream plays: the wall time since `anchor` less the picture's time since then. Below 0
 *  it caught up (an engine chasing the edge, a jump forward): the anchor moves to now. */
export function behindLive(
  anchor: { wall: number; position: number },
  wall: number,
  position: number,
): { behind: number; anchor: { wall: number; position: number } } {
  const b = (wall - anchor.wall) / 1000 - (position - anchor.position);
  return b > 0 ? { behind: Math.round(b * 10) / 10, anchor } : { behind: 0, anchor: { wall, position } };
}

const clamped = (v: Volume): Volume => ({ ...v, set: (x) => v.set(Math.min(1, Math.max(0, x || 0))) });

/** The video's own volume (kind 'video'), kept across opens: `apply` sets it on the picture. */
export function videoVolume(apply: (level: number) => void): Volume & { readonly level: number } {
  let level = 1;
  return {
    kind: 'video',
    get level() {
      return level;
    },
    get: () => Promise.resolve(level),
    set(x) {
      level = x;
      apply(x);
    },
    watch: () => () => undefined,
  };
}

export function createPlayback(engine: Engine, platform: PlatformEvents, slot?: Slot): Playback {
  let state = blank();
  const listeners = new Set<(s: PlaybackState) => void>();
  /** What plays and the episodes around it (setNowPlaying). */
  let playing: NowPlaying = {};
  /** The last state sent to the system, and when. */
  let systemSent: SystemNow & { at: number } = { ...NO_SYSTEM, at: 0 };
  /** Tells the system (phones) whether leaving the app floats the picture and what the window's buttons do. */
  const systemNow = () => {
    const update = engine.system?.update;
    if (!update) return;
    const now: SystemNow = {
      auto: active && (state.status === 'playing' || state.status === 'buffering'),
      paused: state.status === 'paused',
      seekable: active && !state.live && state.duration > 0,
      next: !!playing.next,
      previous: !!playing.previous,
      title: active ? (playing.title ?? '') : '',
      subtitle: playing.subtitle ?? '',
      artwork: playing.artwork ?? '',
      position: state.position,
      duration: state.live ? 0 : state.duration,
      rate: state.status === 'playing' ? state.adjustments.speed : 0,
    };
    // The system moves the position on by itself at `rate`: it is sent again only when it jumps.
    const expected = systemSent.position + ((Date.now() - systemSent.at) / 1000) * systemSent.rate;
    const same = (Object.keys(now) as Array<keyof SystemNow>).every(
      (k) => k === 'position' || now[k] === systemSent[k],
    );
    if (same && Math.abs(now.position - expected) < 2) return;
    systemSent = { ...now, at: Date.now() };
    update(now);
  };
  /** Live: where the wall clock and the picture's clock were together. */
  let anchor: { wall: number; position: number } | undefined;
  const set = (patch: Partial<PlaybackState>, replace = false) => {
    state = replace ? { ...blank(), pip: state.pip, ...patch } : { ...state, ...patch };
    // From the first picture: what came before it (opening, the first buffering) is the stream's own delay.
    if (!anchor && active && state.live && state.status === 'playing')
      anchor = { wall: Date.now(), position: state.position };
    if (anchor && state.live) {
      const b = behindLive(anchor, Date.now(), state.position);
      anchor = b.anchor;
      state.behind = b.behind;
    }
    watch();
    systemNow();
    listeners.forEach((l) => l(state));
  };
  /** Live, paused or waiting: `behind` grows with no event from the engine, so it is read again each second. */
  let clock: ReturnType<typeof setInterval> | undefined;
  const ticking = () => {
    const on = active && state.live && (state.status === 'paused' || state.status === 'buffering');
    if (on && clock === undefined) clock = setInterval(() => set({}), 1000);
    else if (!on && clock !== undefined) {
      clearInterval(clock);
      clock = undefined;
    }
  };

  let gen = 0; // the newest call wins
  let lostGen = -1; // that open lost the device to another tab
  let pending: AbortController | undefined;
  let closing = Promise.resolve(true);
  let active = false; // the current open resolved and nothing ended it
  let stall: ReturnType<typeof setTimeout> | undefined;
  const unstall = () => {
    if (stall !== undefined) clearTimeout(stall);
    stall = undefined;
  };
  /** Armed while an open live stream buffers, disarmed by anything else. */
  const watch = () => {
    ticking();
    if (!(active && state.live && state.status === 'buffering')) return unstall();
    if (stall !== undefined) return;
    const my = gen;
    stall = setTimeout(() => {
      stall = undefined;
      if (my === gen && active && state.status === 'buffering')
        onEvent(my, {
          type: 'failed',
          error: new StreamError('network', 'The live stream stopped: 20 s without a picture'),
        });
    }, STALL_MS);
  };
  let engineStatus: PlaybackState['status'] | undefined;
  const shown = () => platform.visible;
  let waiters: Array<() => void> = [];
  let last: ((signal: AbortSignal) => Promise<Stream>) | undefined;
  /** The newest open is of a file on the device: the network has no part in it. */
  let onDevice = false;
  let lastReopen: ((at: number | undefined) => void) | undefined;
  /** The next open starts paused: what the app hid was paused. */
  let pauseNext = false;
  /** The newest open was asked to start paused: hidden while it opens, it still is. */
  let startsPaused = false;
  let reopenOnline = false; // a live stream dropped while offline: reopen once when back online
  let dropped = false; // a live stream dropped while online: an offline event right after it still counts
  let wentOffline = false;
  let early: ((failure: PlayFailure) => void) | undefined; // a failure between the engine's resolve and the gate's
  let prefs: Preferences = { audio: [], text: [] };
  let look: SubtitleStyle = DEFAULT_SUBTITLE_STYLE;
  engine.style(look);
  let manual = { audio: false, text: false };
  let applied = { audio: false, text: false };
  let seeking = false;
  let seekTo: number | undefined;
  /** This stream's length: the last its engine gave before the first picture, or the first after it. Undefined before
   *  one comes, NaN once it moved while playing: an estimate (mpv's for a TS file, how far a file with no length has
   *  been read, a playlist still growing) that would put the end, Next episode and watched where they are not. */
  let length: number | undefined;
  let played = false;

  /** The trailer the video is lent to (lend): its stop, which resolves once it has ended. */
  let guest: (() => Promise<void>) | undefined;
  /** The guest's stop in flight: every caller waits for the same one, so nothing opens while a trailer still plays. */
  let ending: Promise<void> | undefined;
  const endGuest = (): Promise<void> => {
    const g = guest;
    guest = undefined;
    if (g) {
      const p: Promise<void> = Promise.all([ending, g().catch(() => undefined)]).then(() => {
        if (ending === p) ending = undefined;
      });
      ending = p;
    }
    return ending ?? Promise.resolve();
  };
  /** Releases the tab slot once the engine confirmed its close and nothing else is open, opening, lent or stopping. */
  const idle = (closed: boolean) => {
    if (closed && !pending && !active && !guest && !ending) slot?.release();
  };
  const closeEngine = () =>
    (closing = closing
      .then(() => engine.close().catch(() => false))
      .then((ok) => {
        idle(ok);
        return ok;
      }));
  const supersede = () => {
    pending?.abort();
    pending = undefined;
    active = false;
    anchor = undefined;
    unstall();
    early = undefined;
    seeking = false;
    seekTo = undefined;
    reopenOnline = dropped = false;
    return ++gen;
  };
  const stale = (my: number): OpenResult => (lostGen === my ? { ok: false, failure: BUSY } : SUPERSEDED);
  const fail = (failure: PlayFailure, closed = true): OpenResult => {
    pending = undefined;
    idle(closed);
    set({ status: 'failed', failure });
    return { ok: false, failure };
  };

  const runSeek = () => {
    if (seekTo === undefined) return;
    const t = seekTo;
    seekTo = undefined;
    seeking = true;
    engine.seek(t);
  };

  const applyPreferences = () => {
    if (!applied.audio && state.audio.length) {
      applied.audio = true;
      // A track the device cannot decode would fail the stream: the next language, or the engine's own choice.
      const decodable = state.audio.filter((t) => t.playable !== false);
      const a = manual.audio ? undefined : pick(decodable, prefs.audio);
      if (a && a.id !== state.audioId) engine.selectAudio(a.id);
    }
    if (!applied.text && state.text.length) {
      applied.text = true;
      if (!manual.text) {
        const langs = prefs.text === 'off' ? [] : prefs.text;
        const first = pick(state.text, langs);
        engine.selectText(first?.id ?? null);
        // Both: the other language of the profile's two, as a second line.
        const rest = first ? langs.filter((l) => languageKey(l) !== languageKey(first.language ?? '')) : [];
        const can = state.controls ?? engine.controls;
        const fits = prefs.both && rest.length ? state.text.filter((x) => secondAllowed(can, first, x)) : [];
        const second = pick(fits, rest);
        if (second) second2(second.id);
      }
    }
  };

  const second2 = (id: string | null) => {
    if (!engine.selectText2 || (id ?? null) === (state.text2Id ?? null)) return;
    engine.selectText2(id);
    set({ text2Id: id });
  };

  /** A file's length as the gate reports it: 0 when unknown, and for good once it moved by more than LENGTH_SLACK_S
   *  while playing. */
  const lengthOf = (d: number): number => {
    if (Number.isNaN(length) || !(d > 0) || !isFinite(d)) return 0;
    if (!played || length === undefined) length = d;
    else if (Math.abs(d - length) > LENGTH_SLACK_S) {
      length = NaN;
      return 0;
    }
    return d;
  };

  const onEvent = (my: number, e: EngineEvent) => {
    if (my !== gen) return;
    if (e.type === 'seeked') {
      seeking = false;
      runSeek();
      return;
    }
    // A live stream has no end: one that ends has dropped.
    if (e.type === 'state' && e.patch.status === 'ended' && state.live)
      e = { type: 'failed', error: new StreamError('network', 'The live stream ended') };
    if (e.type === 'failed') {
      // A stream that already played names no browser limit: no app link is offered for it.
      const { browser: _, ...failure } = toFailure(e.error);
      if (!active) return early?.(failure);
      active = false;
      anchor = undefined;
      void closeEngine();
      const offline = !platform.online && !onDevice;
      reopenOnline = offline && state.live;
      dropped = !offline && state.live && failure.reason === 'network';
      set({ status: 'failed', failure: offline ? OFFLINE : failure });
      return;
    }
    const patch = { ...e.patch };
    if (patch.duration !== undefined && !state.live) patch.duration = lengthOf(patch.duration);
    if (patch.status) {
      if (patch.status === 'playing') played = true;
      engineStatus = patch.status;
      if (!active) delete patch.status; // 'opening' until open() resolves
    }
    if (seeking || seekTo !== undefined) {
      // Engines report the old position (and what they hold around it) until a seek lands.
      delete patch.position;
      delete patch.back;
      delete patch.ahead;
    }
    set(patch);
    if (patch.audio || patch.text) applyPreferences();
  };

  async function open(
    resolve: (signal: AbortSignal) => Promise<Stream>,
    reopen?: (at: number | undefined) => void,
    saved = false,
  ): Promise<OpenResult> {
    const my = supersede();
    const ac = (pending = new AbortController());
    last = resolve;
    onDevice = saved;
    lastReopen = reopen;
    const paused = (startsPaused = pauseNext);
    pauseNext = false;
    manual = { audio: false, text: false };
    applied = { audio: false, text: false };
    engineStatus = undefined;
    length = undefined;
    played = false;
    set({ status: 'opening' }, true);

    await endGuest(); // a trailer stops, and confirms it, before anything else
    if (my !== gen) return stale(my);
    const closed = await closeEngine();
    if (my !== gen) return stale(my);
    if (!closed)
      return fail(
        { reason: 'network', detail: 'The previous stream did not confirm that it closed, so nothing was opened' },
        false,
      );
    if (!shown()) {
      await new Promise<void>((r) => {
        waiters.push(r);
        ac.signal.addEventListener('abort', () => r());
      });
      if (my !== gen) return stale(my);
    }
    if (slot && !saved) {
      const ok = await slot.take();
      if (my !== gen) return stale(my);
      if (!ok) return fail(BUSY);
    }
    if (!platform.online && !saved) return fail(OFFLINE);

    let stream: Stream;
    try {
      stream = await until(resolve(ac.signal), ac.signal);
    } catch (e) {
      return my !== gen ? stale(my) : fail(toFailure(e));
    }
    if (my !== gen) return stale(my);
    set({ live: stream.live, ...(stream.startAt ? { position: stream.startAt } : {}) });
    try {
      // An engine may report a failure right after it resolved, before this continuation runs: it ends the open.
      await until(
        new Promise<void>((ok, ko) => {
          early = (f) => ko(new StreamError(f.reason, f.detail, f.status, f.browser, f.codec));
          engine.open(stream, ac.signal, (e) => onEvent(my, e)).then(ok, ko);
        }),
        ac.signal,
      );
    } catch (e) {
      if (my !== gen) return stale(my);
      const ok = await closeEngine();
      return my !== gen ? stale(my) : fail(toFailure(e), ok);
    }
    if (my !== gen) return stale(my);
    pending = early = undefined;
    active = true;
    set({ status: engineStatus && engineStatus !== 'idle' && engineStatus !== 'opening' ? engineStatus : 'buffering' });
    if (paused) engine.pause();
    return { ok: true };
  }

  /** Picture in picture as last asked or reported: a request still under way counts. */
  let wantPip = false;
  const land = () => {
    if (!wantPip && !state.pip) return;
    wantPip = false;
    void engine.pip?.set(false);
  };
  /** What played or was opening when the app was hidden, or when a picture-in-picture window took it with it while the
   *  app was hidden (the `gen` of that close, where a title was, whether it was paused): it opens again once the app
   *  shows, where it was. A browser's "back to tab" closes the window before the page shows, so it looks just like the
   *  user closing it. */
  let back: { gen: number; at?: number; paused: boolean } | undefined;
  /** Closes what plays or opens here (hidden), kept to open again when the app shows. */
  const hide = () => {
    const again = (active || !!pending) && !!last;
    const at = state.live || !(state.position > 0) ? undefined : state.position;
    const paused = active ? state.status === 'paused' : startsPaused;
    void close();
    back = again ? { gen, paused, ...(at === undefined ? {} : { at }) } : undefined;
  };

  async function close(): Promise<void> {
    land();
    supersede();
    set({}, true);
    await closeEngine();
  }
  const playingHere = () => state.status !== 'idle' || !!pending;

  platform.onVisibility((v) => {
    if (v) {
      const w = waiters;
      waiters = [];
      w.forEach((f) => f());
      const b = back;
      back = undefined;
      const again = last;
      if (b && b.gen === gen && again && !pending && !active) {
        pauseNext = b.paused;
        if (lastReopen) lastReopen(b.at);
        else void open(b.at === undefined ? again : (signal) => again(signal).then((s) => ({ ...s, startAt: b.at })));
      }
    } else {
      if (guest) void endGuest().then(() => closing.then(idle));
      // A floating picture is still seen: its stream closes when the window does (below).
      if (playingHere() && !engine.pip?.floating()) hide();
    }
  });

  engine.pip?.watch((on, restored) => {
    wantPip = on;
    if (on !== state.pip) set({ pip: on });
    // Hidden and no longer floating (it may have floated with no event first): closed as any hidden stream, and kept to
    // open again when the app shows. Not when the user brought the app back from the window: it shows at once, with the
    // same stream.
    if (!on && !restored && !platform.visible && playingHere()) hide();
  });

  const pause = () => {
    if (active) engine.pause();
  };
  const resume = () => {
    if (active) engine.resume();
  };
  engine.system?.command((c) => {
    if (c === 'play') resume();
    else if (c === 'pause') pause();
    else if (c === 'next') playing.next?.();
    else if (c === 'previous') playing.previous?.();
    else if (active && !state.live && state.duration > 0)
      playback.seek(Math.max(0, 'to' in c ? c.to : state.position + c.skip));
  });

  platform.onNetwork((online) => {
    if (!online) {
      wentOffline = true;
      if (dropped) {
        dropped = false;
        reopenOnline = true;
        set({ failure: OFFLINE });
      }
      return;
    }
    if (!wentOffline) return;
    wentOffline = false;
    if (reopenOnline && last) {
      reopenOnline = false;
      // As when the app shows again: through the caller's own reopen (its checks) when it gave one.
      if (lastReopen) lastReopen(undefined);
      else void open(last);
    }
  });

  slot?.onTaken(async () => {
    const had = state.status !== 'idle' && state.status !== 'failed';
    land();
    lostGen = gen;
    supersede();
    await endGuest();
    await closeEngine();
    if (had) set({ status: 'failed', failure: BUSY });
  });

  async function lend(stop: () => Promise<void>): Promise<(() => void) | undefined> {
    const my = gen;
    const busy = () => my !== gen || !!pending || active;
    const closed = await closing; // a close in flight is confirmed first
    if (busy() || !closed || !shown()) return undefined;
    if (slot && !(await slot.borrow())) return undefined;
    if (!busy()) await endGuest(); // a second trailer: the first one goes
    if (busy()) {
      idle(true); // an open owns the slot now; after a close nothing may hold it
      return undefined;
    }
    guest = stop;
    return () => {
      if (guest !== stop) return;
      guest = undefined;
      idle(true);
    };
  }

  const playback: Playback = {
    open,
    close,
    lend,
    pause,
    resume,
    seek(seconds) {
      if (!active || !(seconds >= 0)) return;
      let t: number;
      if (state.live) {
        // Only inside what the open stream holds: a seek past it would be a new request.
        if (!(state.back > 0 || state.ahead > 0)) return;
        t = Math.min(state.position + state.ahead, Math.max(state.position - state.back, seconds));
        const moved = t - state.position;
        if (Math.abs(moved) < 0.5) return;
        set({ position: t, back: state.back + moved, ahead: state.ahead - moved });
      } else {
        // Of unknown length: nothing to seek, and an engine would never confirm it.
        if (!(state.duration > 0)) return;
        t = Math.min(seconds, state.duration);
        set({ position: t });
      }
      seekTo = t;
      if (!seeking) runSeek();
    },
    volume: engine.volume && clamped(engine.volume),
    selectAudio(id) {
      // A track the device cannot decode would fail the stream: never handed to the engine.
      if (!active || state.audio.find((t) => t.id === id)?.playable === false) return;
      manual.audio = true;
      engine.selectAudio(id);
    },
    selectText(id) {
      if (!active) return;
      manual.text = true;
      // No first line, one track as both, or a pair the engine cannot show: no second line.
      const two = state.text.find((x) => x.id === state.text2Id);
      const one = state.text.find((x) => x.id === id);
      if (two && !secondAllowed(state.controls ?? engine.controls, one, two)) second2(null);
      engine.selectText(id);
    },
    selectText2(id) {
      if (!active) return;
      const t = id === null ? undefined : state.text.find((x) => x.id === id);
      const first = state.text.find((x) => x.id === state.textId);
      if (id !== null && !(t && secondAllowed(state.controls ?? engine.controls, first, t))) return;
      manual.text = true;
      if (id !== null && id === state.text2Id) engine.selectText2?.(id); // again: a file that failed is fetched again
      else second2(id);
    },
    setSubtitleRoom: (units) => subtitleRoom.set(Math.max(0, Math.round(units))),
    setPreferences(p) {
      prefs = p;
      const s = p.subtitles ?? DEFAULT_SUBTITLE_STYLE;
      if (!sameStyle(s, look)) engine.style((look = s));
    },
    adjust(patch) {
      if (!active) return;
      const a = adjusted(
        state.adjustments,
        patch,
        state.controls ?? engine.controls,
        state.live || !(state.duration > 0),
      ); // speed: files of known length
      const was = state.adjustments;
      if (a.speed === was.speed && a.textDelay === was.textDelay && a.audioDelay === was.audioDelay) return;
      set({ adjustments: a });
      engine.adjust(a);
    },
    pip(on) {
      const p = engine.pip;
      if (!p || (on && !active) || on === wantPip) return Promise.resolve(state.pip);
      wantPip = on;
      return p.set(on).then((now) => {
        if (wantPip === on) wantPip = now === true; // refused: the next press asks again
        return now;
      });
    },
    // The system's controls show it (engine.system); a browser's media session wraps this (web/browser.ts).
    setNowPlaying(n) {
      playing = n;
      systemNow();
    },
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return playback;
}
