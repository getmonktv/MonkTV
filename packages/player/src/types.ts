// Public contract of @monktv/player. Each platform entry exports exactly:
//   export const playback: Playback                       one instance per app, engines load on the first open
//   export const VideoSurface: ComponentType<VideoSurfaceProps>
//   export function support(format: Format): Support
// plus everything in this file.

/** Container or protocol. Known before the URL exists (from the provider's data), so unplayable candidates are
 *  skipped without opening anything. */
export type Format = 'hls' | 'ts' | 'mp4' | 'mkv' | 'other';

/** A subtitle file next to the video (an add-on's, a Jellyfin server's). Fetched only once selected: it is not a
 *  stream. */
export interface Subtitle {
  url: string;
  /** '' when the source gives none: the app names the language. */
  label: string;
  language?: string;
  format: 'srt' | 'vtt';
}

export interface Stream {
  url: string;
  format: Format;
  live: boolean;
  /** Request headers. Browsers cannot send them: on web a stream that needs them fails as 'unsupported'. */
  headers?: Record<string, string>;
  /** Start position in seconds. */
  startAt?: number;
  /** Listed with the video's own text tracks (web and iOS; Android lists only the video's own). */
  subtitles?: Subtitle[];
}

export type FailReason =
  /** The server refused: 401, 403, 429, 458, 509, an account-full answer, or a response that does not match the
   *  format (an "already connected" placeholder video, an HTML page, an empty 200). Never retried. */
  | 'refused'
  /** 404 or 410. The caller may try another candidate. */
  | 'not-found'
  /** This device cannot play it: container, codec, no MSE, mixed content, required headers on web. */
  | 'unsupported'
  /** Unreachable, timed out, or dropped while the device stayed online. Not retried. */
  | 'network'
  /** The device is offline. */
  | 'offline'
  /** Another tab or window of this app holds the stream and did not release it. */
  | 'busy';

export interface PlayFailure {
  reason: FailReason;
  status?: number;
  /** English, specific. Never contains a URL or a credential. */
  detail: string;
}

/** Thrown by a `resolve` function (or a source) to end an open with a specific reason. Anything else that is thrown
 *  ends the open as 'network'. */
export class StreamError extends Error implements PlayFailure {
  readonly reason: FailReason;
  readonly status?: number;
  readonly detail: string;
  constructor(reason: FailReason, detail: string, status?: number) {
    super(detail);
    this.name = 'StreamError';
    this.reason = reason;
    this.detail = detail;
    if (status !== undefined) this.status = status;
  }
}

export type OpenResult = { ok: true } | { ok: false; failure: PlayFailure } | { ok: false; superseded: true };

export type Status = 'idle' | 'opening' | 'playing' | 'paused' | 'buffering' | 'ended' | 'failed';

export interface Track {
  id: string;
  label: string;
  language?: string;
}

export interface PlaybackState {
  status: Status;
  /** Seconds. */
  position: number;
  /** Seconds; 0 when unknown or live. */
  duration: number;
  live: boolean;
  audio: Track[];
  text: Track[];
  audioId?: string;
  textId?: string | null;
  failure?: PlayFailure;
}

/** BCP 47 languages in order of preference. Applied when the first tracks appear, never after a manual choice. */
export interface Preferences {
  audio: string[];
  text: string[] | 'off';
}

/**
 * Rules every implementation keeps:
 * - Never more than one stream. open(): cancel a pending open, close the current stream and wait for the engine's
 *   confirmed close, take the device slot, call `resolve`, open. The newest call wins; an older one resolves
 *   `{ ok: false, superseded: true }` and never opens. close() also supersedes a pending open.
 * - `{ ok: true }` only after the first media response matched `format`. Otherwise 'refused'.
 * - Engines never retry, reconnect or switch engine on their own. The exception is the browser's <video>, which
 *   re-requests a progressive file after a drop (sequentially, and it cannot be told not to); a refusal of that request
 *   reads as 'network'. No probing, no preloading.
 * - A live drop (also 20 s of buffering) while the device stayed online ends as 'network'. Only after a real offline →
 *   online change does the player reopen once, through the same open() path (so `resolve` runs again).
 * - Hidden or backgrounded: the player closes the stream itself (natively where JS is suspended first) and becomes
 *   'idle'. An open while hidden waits until visible.
 * - Seeks are coalesced (only the newest target is kept). Where an engine's own seek would overlap requests, a seek is
 *   a close plus a reopen at the new position.
 * - Across tabs and windows the newest open wins: it asks the holder to close and waits for its confirmation. The tab
 *   that lost its stream gets 'busy'; the new tab gets 'busy' only if the holder never confirms.
 */
export interface Playback {
  open(resolve: (signal: AbortSignal) => Promise<Stream>): Promise<OpenResult>;
  close(): Promise<void>;
  pause(): void;
  resume(): void;
  /** Absolute position in seconds. */
  seek(seconds: number): void;
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  setPreferences(preferences: Preferences): void;
  state(): PlaybackState;
  subscribe(listener: (state: PlaybackState) => void): () => void;
}

/** Static answer for this device. Never touches the network. */
export type Support = 'yes' | 'maybe' | 'no';

/** Mount exactly one, at the app root, for the app's lifetime; never move or unmount it. open() waits until it is
 *  mounted. To hide it, make it 1×1 with opacity 0, never 0×0. */
export interface VideoSurfaceProps {
  style?: unknown;
  fit?: 'contain' | 'cover';
}
