// Public contract of @monktv/player: every platform entry exports a PlayerEntry (test/entries.ts checks each one),
// plus everything in this file.
import type { ComponentType } from 'react';

/** Container or protocol. Known before the URL exists (from the provider's data), so unplayable candidates are
 *  skipped without opening anything. */
export type Format = 'hls' | 'ts' | 'mp4' | 'mkv' | 'other';

/** A subtitle file next to the video (an add-on's, a Jellyfin server's). Fetched only once selected: it is not a
 *  stream. */
export interface Subtitle {
  url: string;
  /** The file's own name (a release, "English [CC]"); '' when the source gives none: the app names the language. */
  label: string;
  language?: string;
  format: 'srt' | 'vtt';
  /** Who gives it: the add-on's or the server's name, shown beside it. */
  from?: string;
  /** The release it was timed to, as the add-on names it (OpenSubtitles' file name, else its release name, without
   *  the extension): "Sintel.2010.1080p.BluRay.x264-EXAMPLE". */
  release?: string;
  /** Frames per second it was timed to, when the add-on says (OpenSubtitles' fpsMilli / 1000). */
  fps?: number;
  /** For the deaf and hard of hearing: its name says SDH, HI or CC. */
  sdh?: boolean;
  /** Made for the very file that plays: the add-on found it by the file's hash. */
  exact?: boolean;
  /** Set by the app: timed to the release that plays (the best fit of its language); listed first. */
  matches?: boolean;
}

export interface Stream {
  url: string;
  format: Format;
  live: boolean;
  /** The server limits no connections (YouTube): the one-connection rule is for providers that count them, so the
   *  device's player may read it its own way (AVPlayer's HLS on Apple, which opens a master's renditions itself). */
  unlimited?: boolean;
  /** Request headers. Browsers cannot send them: on web a stream that needs them fails as 'unsupported'. */
  headers?: Record<string, string>;
  /** Start position in seconds. */
  startAt?: number;
  /** Subtitle files next to the video, listed after its own text tracks (x0…xN). */
  subtitles?: Subtitle[];
  /** The codecs the catalog says the file has (a candidate's MediaInfo: 'HEVC', 'VP9'; 'EAC3', 'DTS-HD MA'), never
   *  fetched. iOS and Apple TV give what AVPlayer cannot decode to mpv. */
  codecs?: { video?: string; audio?: string };
}

/** A YouTube video's stream for this device's player (an add-on's YouTube row), or undefined when YouTube gives none.
 *  Only builds that can ask YouTube for a stream have one: the player's `youtube`. */
export type YouTubeStream = (id: string, signal: AbortSignal) => Promise<{ url: string; format: Format } | undefined>;

export type FailReason =
  /** The server refused: 401, 403, 429, 458, 509, an account-full answer, or a response that does not match the
   *  format (an "already connected" placeholder video, an HTML page, an empty 200), where the engine can tell; one that
   *  cannot (`<video>` alone, Fire TV's player, AVPlay without a codec) says 'unknown'. Never retried. */
  | 'refused'
  /** 404 or 410. The caller may try another candidate. */
  | 'not-found'
  /** This device cannot play it: container, codec, no MSE, mixed content, required headers on web. */
  | 'unsupported'
  /** The device's player could not open it and does not say why: a refusal, an unreachable server, a page instead of a
   *  video and a format it cannot read look alike (`<video>` and Fire TV's player before the first data, AVPlay's
   *  NOT_SUPPORTED without a codec), or bytes no demuxer reads (Media3's 3001–3003, mpv's unknown format). Never
   *  retried, as it may be a refusal. */
  | 'unknown'
  /** Unreachable, timed out, or dropped while the device stayed online. Not retried. */
  | 'network'
  /** The device is offline. */
  | 'offline'
  /** Another tab or window of this app holds the stream and did not release it. */
  | 'busy'
  /** A torrent: the user's TorrServer did not answer at its address. */
  | 'torrserver'
  /** A torrent nobody shares now: TorrServer answers but finds no peers. The caller may try another candidate. */
  | 'no-peers';

/** Why a browser, and only a browser, cannot play a stream that the apps can: an http stream in an https page, a
 *  server that does not let browsers read it (CORS; a browser cannot tell that from a server that does not answer), a
 *  container or codec the browser does not decode, request headers a browser cannot send. */
export type BrowserLimit = 'insecure' | 'cors' | 'format' | 'headers';

export interface PlayFailure {
  reason: FailReason;
  status?: number;
  /** Set by the web player only: what the browser cannot do (the app can). */
  browser?: BrowserLimit;
  /** English, specific. Never contains a URL or a credential. */
  detail: string;
  /** 'unsupported': the format the device could not decode, as its MIME type ('video/mpeg2', 'audio/ac4'), when the
   *  engine says. */
  codec?: string;
}

/** Thrown by a `resolve` function (or a source) to end an open with a specific reason. Anything else that is thrown
 *  ends the open as 'network'. */
export class StreamError extends Error implements PlayFailure {
  readonly reason: FailReason;
  readonly status?: number;
  readonly detail: string;
  readonly browser?: BrowserLimit;
  readonly codec?: string;
  constructor(reason: FailReason, detail: string, status?: number, browser?: BrowserLimit, codec?: string) {
    super(detail);
    this.name = 'StreamError';
    this.reason = reason;
    this.detail = detail;
    if (status !== undefined) this.status = status;
    if (browser) this.browser = browser;
    if (codec) this.codec = codec;
  }
}

export type OpenResult = { ok: true } | { ok: false; failure: PlayFailure } | { ok: false; superseded: true };

export type Status = 'idle' | 'opening' | 'playing' | 'paused' | 'buffering' | 'ended' | 'failed';

/** An audio or text track. Engines fill what they know; the app names the language and says the rest. */
export interface Track {
  id: string;
  /** Its own title ('' when none): the file's ("FORCED", "Commentary"), the stream's rendition, a release name. */
  label: string;
  language?: string;
  /** Text: shown only where the dialogue is in another language. */
  forced?: boolean;
  /** Text: for the deaf and hard of hearing (SDH, captions): sounds are written too. */
  sdh?: boolean;
  /** Audio: a commentary or an audio description. */
  commentary?: boolean;
  /** Audio: channels (2 stereo, 6 is 5.1, 8 is 7.1). */
  channels?: number;
  /** Audio: the codec as the engine names it ('eac3', 'mp4a.40.2', 'truehd'). */
  codec?: string;
  /** Audio: false when the engine says the device cannot decode it (Media3: no decoder, FFmpeg's included); absent when
   *  it does not say. Never chosen, by the preferences or a pick. */
  playable?: false;
  /** Text: a file next to the video (Stream.subtitles), and who gives it (Subtitle.from, '' when unknown). Absent on the
   *  video's own tracks. */
  from?: string;
  /** Text, a file next to the video: the release it was timed to (Subtitle.release). */
  release?: string;
  /** Text, a file next to the video: timed to the release that plays (Subtitle.matches). */
  matches?: boolean;
}

export type Size = { width: number; height: number };

export interface PlaybackState {
  status: Status;
  /** Seconds. */
  position: number;
  /** Seconds; 0 when unknown or live, and for the rest of a stream whose length moved while it played (a guess). */
  duration: number;
  live: boolean;
  audio: Track[];
  text: Track[];
  audioId?: string;
  textId?: string | null;
  /** The second subtitle line (Playback.selectText2); absent or null: none. */
  text2Id?: string | null;
  failure?: PlayFailure;
  /** The size in pixels of the picture now playing, as its decoder says it: the stream's real quality, never probed. A
   *  playlist of several qualities changes it as it plays. Absent until known, and for sound alone. */
  size?: Size;
  /** This stream's adjustments (`adjust`): every open starts from NO_ADJUSTMENTS. */
  adjustments: Adjustments;
  /** Live only (0 otherwise): seconds behind the live edge, from the wall clock against the picture's clock since the
   *  stream played: time paused, stalled or gone back. 0 again once it caught up. */
  behind: number;
  /** Live only: seconds the open stream can go back (`back`) and forward (`ahead`) from where it plays without a new
   *  request: what the engine holds (mpegts.js's buffer) or its playlist's window (HLS). 0 where it cannot. */
  back: number;
  ahead: number;
  /** Live only, while paused: the engine's buffer is full (LIVE_BUFFER_S ahead), so it stopped reading. The server holds
   *  the rest, or drops the paused stream (then it ends as 'network' when it plays on). */
  full: boolean;
  /** The picture floats in picture in picture (Playback.pip), whoever started it. Kept across opens: it ends when the
   *  window closes. */
  pip: boolean;
  /** What the open stream's engine can change, where a build has two engines and this one can change less than the
   *  build's `controls` (Apple: AVPlayer has no audio delay, mpv has). Absent: the build's. */
  controls?: Controls;
}

/** What an engine keeps ahead of a live stream's picture at most (web engines; mpv keeps 48 MiB, Media3 its default). Past
 *  it the stream is read no further until it plays on: the one connection stays open, nothing more is held. */
export const LIVE_BUFFER_S = 30;

/** Per stream, set by the user while it plays; never kept for the next open. */
export interface Adjustments {
  /** Playback rate, 0.5 to 2. Not for live streams or files of unknown length. */
  speed: number;
  /** Seconds the subtitles come later (negative: earlier). */
  textDelay: number;
  /** Seconds the sound comes later (negative: earlier). */
  audioDelay: number;
}
export const NO_ADJUSTMENTS: Adjustments = { speed: 1, textDelay: 0, audioDelay: 0 };

/** How text subtitles look: the user's, kept on the device by the app, applied to every stream. */
export interface SubtitleStyle {
  /** Percent of the engine's default size, 50 to 200. */
  size: number;
  /** Raised above the default place by this percent of the picture's height, 0 to 40. */
  position: number;
  color: 'white' | 'yellow' | 'cyan';
  /** An outline and shadow around the letters, a dark box behind them, or neither. */
  background: 'shadow' | 'box' | 'none';
}
export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = { size: 100, position: 0, color: 'white', background: 'shadow' };
/** The subtitle background's box, and its outline and shadow (React Native styles: every build draws with them). */
export const SUBTITLE_BOX = '#000000BF';
export const SUBTITLE_SHADOW = {
  textShadowColor: '#000000',
  textShadowRadius: 3,
  textShadowOffset: { width: 0, height: 0 },
};
export const SUBTITLE_RGB: Record<SubtitleStyle['color'], string> = {
  white: '#FFFFFF',
  yellow: '#FFE45C',
  cyan: '#7FE7FF',
};

/** What an engine can change while a stream plays. The picture's fit (VideoSurfaceProps.fit) works everywhere. The app
 *  shows a control only where it is true: nothing is faked. */
export interface Controls {
  speed: boolean;
  textDelay: boolean;
  audioDelay: boolean;
  /** A second subtitle line in another language (Playback.selectText2), just above the first: of any two tracks
   *  ('all'), or of two where at most one is the video's own (the app draws subtitle files itself there). Absent: none. */
  secondText?: 'all' | 'one-own';
}

/** Whether `second` can show as the second line beside `first` (Controls.secondText). A subtitle file has `from`. */
export function secondAllowed(c: Controls, first: Track | undefined, second: Track): boolean {
  if (!c.secondText || !first || second.id === first.id) return false; // a second line needs a first
  return c.secondText === 'all' || first.from !== undefined || second.from !== undefined;
}

/** What plays, for the system's own controls (Playback.setNowPlaying): its name, a second line (the episode), its
 *  picture, and the episodes around it. */
export interface NowPlaying {
  title?: string;
  subtitle?: string;
  /** An image URL (a poster or a still). */
  artwork?: string;
  next?(): void;
  previous?(): void;
}

/** A volume, 0–1. `'device'`: the phone's or tablet's media volume, the one its buttons set (iPhone, iPad, Android):
 *  the video plays at its full level under it, so the level shown is the device's. `'video'`: the video's own, under
 *  the system's, where an app cannot set the system's (browsers, TVs, desktop), kept across opens. */
export interface Volume {
  readonly kind: 'device' | 'video';
  /** Now. */
  get(): Promise<number>;
  /** Clamped to 0–1. The device's own volume indicator does not show for it. */
  set(level: number): void;
  /** Every change made elsewhere (the hardware buttons, Control Centre, the notification shade): `'device'` only.
   *  While a handler is subscribed iOS shows no volume indicator of its own, so the app draws the level. Returns the
   *  unsubscribe. */
  watch(handler: (level: number) => void): () => void;
}

/** Picture in picture: the picture plays on in a small window over other apps, from a button of the player.
 *  - 'system': the system's own window, with its own buttons. Browsers: play/pause, and 10 s back and forward over a
 *    title, from the Media Session; the page stays as it is. Phones and tablets (iPhone, iPad: AVKit's window over
 *    AVPlayer, or fed with mpv's frames; Android: the activity's own window): also by itself when the user leaves the
 *    app while a stream plays (not paused), with play/pause and skips over a title (AVKit's own interval over AVPlayer,
 *    else 10 s), and on Android the next episode.
 *    Entering it keeps the same stream; closing the window closes it; restoring brings back the full player.
 *  - PipWindow: the app's own window becomes that small window, always on top (desktop); the app draws its few
 *    controls in it.
 *  - false: not on this build (TVs, Node). */
export type Pip = 'system' | PipWindow | false;
/** Why the system did not float the picture (iPhone, iPad), for the user: 'unsupported' (the device has none),
 *  'backgroundMode' (the build lacks UIBackgroundModes audio), 'audioSession' (the sound cannot be made the app's own),
 *  'notShown' (the video is not on screen), 'noPicture' (the window's layer displayed no frame yet), 'notPossible'
 *  (everything is ready and the system still says no: another app's window, as FaceTime's), 'failed' (it said yes,
 *  then failed). `detail`: codes for a report, never a link. */
export interface PipRefusal {
  why: 'unsupported' | 'backgroundMode' | 'audioSession' | 'notShown' | 'noPicture' | 'notPossible' | 'failed';
  detail?: string;
}
/** The small window (desktop): it has no title bar, so the app moves and sizes it from its own controls. */
export interface PipWindow {
  /** The window follows the pointer while its button stays down: call it on that press. */
  move(): void;
  /** The window's bottom-right corner follows the pointer while its button stays down. */
  resize(): void;
}

/** BCP 47 languages in order of preference. Applied when the first tracks appear, never after a manual choice.
 *  `subtitles`: the look of text subtitles, applied at once and to every later stream. */
export interface Preferences {
  audio: string[];
  text: string[] | 'off';
  /** Shows the second language of `text` as a second line just above the first, where the engine can. */
  both?: boolean;
  subtitles?: SubtitleStyle;
}

/**
 * Rules every implementation keeps:
 * - Never more than one stream. open(): cancel a pending open, close the current stream and wait for the engine's
 *   confirmed close, take the device slot, call `resolve`, open. The newest call wins; an older one resolves
 *   `{ ok: false, superseded: true }` and never opens. close() also supersedes a pending open.
 * - `{ ok: true }` only after the first media response matched `format`. Otherwise 'refused', or 'unknown' where the
 *   engine cannot tell a refusal from a stream it cannot read.
 * - Engines never retry a refusal, reconnect a live stream or switch engine on their own. No probing, no preloading.
 * - A title's file whose request breaks off halfway (servers limit how long one lasts, or close one that waits) goes on
 *   from the same byte on a new request, once the old one is closed: the picture does not stop while the buffer lasts. A
 *   request that gave less than 64 KB before it broke is not followed by another, and a refused one ends the playback.
 *   The browser's <video> does it by itself; a refusal there reads as 'network'.
 * - A progressive (non-live) stream sends only its first request to the URL it was given; every later request of the
 *   same playback (index, seek, resume) goes to the URL that request ended at after redirects: XC_VM / Xtream Codes
 *   panels count a connection for every redirect they hand out. If that target fails (401, 403, 404, 410, 5xx, no
 *   answer), the next request goes to the given URL once more for a fresh redirect: one chance per playback, and
 *   another after each drop it went on from; never in parallel. Live streams never reuse a redirect (it may carry a one-shot token). Native: the HTTP layer does it
 *   (iOS: AvLoader under AVPlayer, HttpSource under mpv; Android: StreamConnections). Android and AvLoader never send
 *   Authorization to another origin; HttpSource drops it on the requests to the target, but FFmpeg follows the first
 *   request's redirect itself, with every header, and reports a 410 like any 4xx it does not name (not stale there:
 *   the film ends). Chromium's <video> keeps the
 *   redirect of its resource by itself (measured in headless Chromium only, not on webOS); there a failing
 *   target ends the playback as 'network'.
 * - A trailer borrows the one video through lend(); it never plays beside a stream.
 * - A live drop (also 20 s of buffering) while the device stayed online ends as 'network'. Only after a real offline →
 *   online change does the player reopen once, as when the app shows again: through open()'s `reopen` when given (the
 *   app's own checks), else `resolve` again.
 * - Hidden or backgrounded: the player closes the stream itself (natively where JS is suspended first) and becomes
 *   'idle', unless the picture floats (`pip`): then it closes when the picture stops floating while still hidden (the
 *   user closed the small window, or a browser's "back to tab" before the page shows). Once the app shows, what played
 *   or was opening opens again: a title where it was, a live channel live, paused if it was paused, through open()'s
 *   `reopen` when given (the app's own checks), else `resolve` again. Nothing opens again when something else opened or
 *   closed meanwhile. An open while hidden waits until visible. close() ends picture in picture.
 * - Seeks are coalesced (only the newest target is kept). An engine whose own seeks would overlap requests is not
 *   offered that format (support() answers no).
 * - Across tabs and windows the newest open wins: it asks the holder to close and waits for its confirmation. The tab
 *   that lost its stream gets 'busy'; the new tab gets 'busy' only if the holder never confirms.
 */
export interface Playback {
  /** `reopen`: opens this stream again once the app shows after hiding closed it, or once back online after a live
   *  drop (`at`: where a title was, undefined for a live channel or before the first picture); it must call open() at
   *  once. Without it `resolve` runs again. `saved`: a file on the device (Downloads.url), which opens offline too. */
  open(
    resolve: (signal: AbortSignal) => Promise<Stream>,
    reopen?: (at: number | undefined) => void,
    saved?: boolean,
  ): Promise<OpenResult>;
  close(): Promise<void>;
  pause(): void;
  resume(): void;
  /** Absolute position in seconds. A live stream seeks only inside what it holds (`back` and `ahead` of where it plays):
   *  never a new request; elsewhere nothing happens. */
  seek(seconds: number): void;
  /** The volume the player's slide sets: the device's own on phones and tablets, the video's elsewhere. Undefined
   *  where nothing can be set: iOS browsers (WebKit's volume is read-only), Node. */
  readonly volume?: Volume;
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  /** The second subtitle line (`controls.secondText`, secondAllowed); null hides it. */
  selectText2(id: string | null): void;
  /** How much of the picture's bottom the app's controls cover now (layout units; 0 when they are hidden): the
   *  subtitle lines move above them, on every engine. */
  setSubtitleRoom(units: number): void;
  setPreferences(preferences: Preferences): void;
  /** Changes the open stream's adjustments (ignored while nothing plays, and where `controls` says the engine cannot;
   *  the speed only for files of known length); values are clamped. Nothing reopens: the engine changes how it plays
   *  what it already reads. */
  adjust(patch: Partial<Adjustments>): void;
  /** Floats the picture (on) or brings it back. Call it straight from the user's press: a browser refuses it after an
   *  await. Does nothing while nothing plays or where `pip` is false. Resolves true when the picture floats now, false
   *  when it does not, or why the system refused to float it (phones); `state().pip` follows every change. */
  pip(on: boolean): Promise<boolean | PipRefusal>;
  /** What the system's own controls show and do (the lock screen and Control Center on Apple devices, a browser's media
   *  session and picture-in-picture window, media keys): what plays, and the app's next and previous episode, each only
   *  while there is one. Nothing where the system has no such controls. */
  setNowPlaying(now: NowPlaying): void;
  state(): PlaybackState;
  subscribe(listener: (state: PlaybackState) => void): () => void;
  /**
   * Lends the device's one video to a trailer (YouTube's player or its stream: not a stream of a source, but never
   * played beside one). Resolves once nothing is open, opening or closing here and no other tab holds the slot;
   * undefined when something does (then the trailer does not play). While lent: open() first calls `stop` and waits for it,
   * then goes on as before; another tab's open does the same through the slot; a hidden app stops it. `stop` must end
   * the trailer's playback and requests before it resolves. The returned function gives the video back (idempotent).
   * close() leaves a trailer alone. A second lend stops the first guest.
   */
  lend(stop: () => Promise<void>): Promise<(() => void) | undefined>;
}

export type TrailerEnd = 'ended' | 'stopped' | 'failed';
export interface TrailerProps {
  /** YouTube ids, best first (TitleDetail.trailers). The next is tried when one is removed or blocked (YouTube's 100,
   *  101, 150). */
  ids: readonly string[];
  /** The box; the picture covers it (cropped). YouTube's player in a box under 200 wide fails at once (its minimum). */
  width: number;
  height: number;
  muted: boolean;
  /** App language, BCP 47: YouTube's own labels (`hl`). */
  language: string;
  /** 'playing' once the picture moves (the art below may go). Then exactly one end: 'ended' (it finished),
   *  'stopped' (a stream opened, the app was hidden, or unmounted), 'failed' (busy, refused, offline, too small,
   *  timeout). The app unmounts it on any end. */
  onState(state: 'playing' | TrailerEnd): void;
}

/** Static answer for this device. Never touches the network. */
export type Support = 'yes' | 'maybe' | 'no';

/** Mount exactly one, at the app root, for the app's lifetime; never move or unmount it. open() waits until it is
 *  mounted. To hide it, make it 1×1 with opacity 0, never 0×0. */
export interface VideoSurfaceProps {
  style?: unknown;
  /** contain: the whole picture (bars around it); cover: zoomed to fill the box, edges cut; fill: stretched to the box. */
  fit?: Fit;
  /** The app's background colour. Only a surface under the page (`underPage`) paints it, around the picture's box. */
  ink?: string;
}
export type Fit = 'contain' | 'cover' | 'fill';

/** A file to keep on the device. */
export interface DownloadJob {
  /** Letters and digits: its folder's name. The same id goes on from where it stopped. */
  id: string;
  url: string;
  headers?: Record<string, string>;
  /** The file's format, else 'other': some players read a file's extension. */
  format: Format;
  /** What the system shows while it is saved (Android's notification, iOS 26's Live Activity). */
  name: string;
  /** Over mobile data too; else it waits for Wi-Fi (phones and tablets). */
  mobileData: boolean;
}

/** Why a file was not saved: the server refused it, it is not there, the answer is not a file (a page, a playlist),
 *  the network, no room on the device, or a browser that may not read it (`FailReason` 'unsupported' there). */
export type DownloadFailure = 'refused' | 'not-found' | 'not-a-file' | 'network' | 'no-space' | 'browser';

export type DownloadEvent = { id: string } & (
  | { type: 'progress'; received: number; total?: number }
  | { type: 'done'; size: number }
  | { type: 'failed'; reason: DownloadFailure }
);

/** Files kept on the device, one saved at a time. It is a stream to the provider: the app stops it before any other
 *  opens, and starts it only while none does. Where the system can, it goes on while the app is closed. */
export interface Downloads {
  /** Starts it, or goes on from what was saved. The one that runs is stopped first. Then its events come. */
  start(job: DownloadJob): Promise<void>;
  /** Stops the one that runs, keeping what it saved; no event follows. True once its connection is closed. */
  stop(): Promise<boolean>;
  /** What is on the device now: one that runs (the system went on without the app), a part, or a whole file. */
  files(): Promise<Array<{ id: string; state: 'running' | 'part' | 'done'; size: number }>>;
  remove(ids: readonly string[]): Promise<void>;
  /** The whole file, as a stream's `url`. */
  url(id: string): Promise<string>;
  /** Bytes the app may still write; undefined when the device does not say. */
  free(): Promise<number | undefined>;
  watch(handler: (e: DownloadEvent) => void): () => void;
  /** How many files are still to save, the one that runs included, and the first one's title: the system is asked to let
   *  the app run until none is left, though it is not on screen (iOS 26). */
  left?(files: number, name: string): void;
}

/** What each platform entry exports, besides this file. */
export interface PlayerEntry {
  /** One instance per app; engines load on the first open. */
  playback: Playback;
  VideoSurface: ComponentType<VideoSurfaceProps>;
  support(format: Format): Support;
  /** A YouTube trailer's bare picture in a box (see TrailerProps): on phones and TV builds its stream in the device's
   *  player (not in store builds), else YouTube's embedded player with its chrome outside the box. */
  Trailer: ComponentType<TrailerProps>;
  /** Whether this device shows trailers at all: false on low-end devices, Tizen, webOS, desktop, Vega and Node. Static. */
  trailers: boolean;
  /** What this build's engine can change while a stream plays. Static. */
  controls: Controls;
  /** A page in a browser (web, VIDAA): what it cannot play, the apps can. Static. */
  browser: boolean;
  /** The picture is drawn under the page (desktop: mpv under the web view; Samsung: AVPlay's video plane): the app
   *  paints no background of its own and the VideoSurface paints `ink` around the picture's box. Static. */
  underPage: boolean;
  /** How this build floats the picture over other apps (picture in picture, see Pip). Static. */
  pip: Pip;
  /** Undefined where the device cannot keep a film (docs/platforms.md › Downloads) and in store builds. Static. */
  downloads: Downloads | undefined;
}

export { countryName, languageEndonym, languageKey, languageName, languageTag, loadLanguageNames } from './language';
export { fetchSubtitle, savedText } from './subtitles';

/** What an HTML media track's `kind` says: captions are for the deaf and hard of hearing; a commentary or a described
 *  audio is not the film's own sound. */
function kindOf(t: { kind?: string }): Pick<Track, 'sdh' | 'commentary'> {
  if (t.kind === 'captions') return { sdh: true };
  if (t.kind === 'commentary' || t.kind === 'descriptions' || t.kind === 'main-desc') return { commentary: true };
  return {};
}

/** An HTML media track (AudioTrack, TextTrack, Vega's) as a Track, numbered by its index in its list. */
export const mediaTrack = (t: { label: string; language: string; kind?: string }, i: number): Track => ({
  id: String(i),
  label: t.label || '',
  ...(t.language ? { language: t.language } : {}),
  ...kindOf(t),
});
