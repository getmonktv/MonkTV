// FakePlaybackController: records every call and keeps a PlaybackState, no player, no media, no network (DESIGN §5.18).
import { emptyTracks, makeError, type PlaybackReasonCode } from '@monktv/player-core';
import type { PlaybackController, PlaybackState, PlayTarget, ReadTarget, Rect, RowView } from '../contracts';
import { itemKeyOf } from '../data/item-key';

export type FakePlaybackCall =
  | { method: 'play'; args: [PlayTarget] }
  | { method: 'zap'; args: [1 | -1] }
  | { method: 'stop'; args: [] }
  | { method: 'layout'; args: [PlaybackState['layout'], Rect | undefined] }
  | { method: 'canPlay'; args: [RowView] }
  | { method: 'togglePause'; args: [] }
  | { method: 'seekBy'; args: [number] }
  | { method: 'seekTo'; args: [number] }
  | { method: 'retry'; args: [{ force?: boolean } | undefined] }
  | { method: 'selectAudio'; args: [string] }
  | { method: 'selectText'; args: [string | null] };

export interface FakePlaybackOptions {
  /** Verdict per row (default: mkv/avi containers → 'unknown', everything else 'yes'). */
  canPlay?: (row: RowView) => 'yes' | 'no' | 'unknown';
  /** When set, play() ends in status 'error' with this code instead of 'playing'. */
  failWith?: PlaybackReasonCode;
}

const MKV = 4, AVI = 5; // Ext.mkv / Ext.avi

export class FakePlaybackController implements PlaybackController {
  readonly calls: FakePlaybackCall[] = [];
  private st: PlaybackState = {
    status: 'idle', layout: 'hidden', live: false, currentTime: 0, duration: NaN,
    tracks: emptyTracks(), selection: { video: 'auto', audio: null, text: null }, error: null,
  };
  private subs = new Set<(s: PlaybackState) => void>();
  private verdicts = 0;
  /** While set, play() stays in 'loading' until it resolves (the account check and the load of the real controller). */
  holdPlay: Promise<void> | undefined;
  constructor(private readonly o: FakePlaybackOptions = {}) {}

  /** Calls of one method, in order. */
  callsOf<M extends FakePlaybackCall['method']>(m: M): Extract<FakePlaybackCall, { method: M }>[] {
    return this.calls.filter((c): c is Extract<FakePlaybackCall, { method: M }> => c.method === m);
  }
  /** Merges a partial state and notifies subscribers (tests: tracks, errors, progress). */
  setState(patch: Partial<PlaybackState>): void {
    this.st = { ...this.st, ...patch };
    for (const cb of this.subs) cb(this.st);
  }

  /** The real controller's rules for presses: the newest one wins, and `owner` answers for a stream nobody shows yet. */
  private pending: object | undefined;
  private owner: object | undefined;
  async play(what: PlayTarget | ReadTarget, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return false;
    const me = this.pending = {};
    if (this.owner) this.owner = me;
    const drop = (): void => { if (this.owner === me) void this.stop(); else if (this.pending === me) this.pending = undefined; };
    signal?.addEventListener('abort', drop);
    try {
      const req = typeof what === 'function' ? await what(() => this.pending === me).catch(() => undefined) : what;
      if (this.pending !== me) return false;
      if (!req) { drop(); return false; }
      this.pending = undefined;
      this.owner = signal && me;
      const { ref, status, catchup } = this.st;
      const same = ref?.kind === 'live' && !catchup && !req.catchup && itemKeyOf(ref) === itemKeyOf(req.ref) && status !== 'idle' && status !== 'error' && status !== 'ended';
      if (!same) await this.begin(req);
      return !signal || this.owner === me;
    } finally {
      if (this.owner === me) this.owner = undefined;
      signal?.removeEventListener('abort', drop);
    }
  }
  /** Only plays that start are recorded. */
  private begin(req: PlayTarget): Promise<void> {
    this.calls.push({ method: 'play', args: [req] });
    const live = req.ref.kind === 'live' && !req.catchup;
    this.setState({ status: 'loading', ref: req.ref, row: req.row, live, error: null, currentTime: 0,
      catchup: req.catchup });
    const n = this.calls.length;
    const settle = (): void => {
      // A newer play or stop replaced this one while it was held.
      if (this.calls.slice(n).some((c) => c.method === 'play' || c.method === 'stop')) return;
      if (this.o.failWith) this.setState({ status: 'error', error: makeError(this.o.failWith) });
      else this.setState({ status: 'playing', duration: live ? Infinity : 3600 });
    };
    if (this.holdPlay) return this.holdPlay.then(settle);
    settle();
    return Promise.resolve();
  }
  /** Only recorded, as retry(): tests set the state that follows. */
  zap(delta: 1 | -1): boolean {
    this.calls.push({ method: 'zap', args: [delta] });
    if (this.st.ref?.kind !== 'live' || (this.pending && this.owner === this.pending)) return false;
    this.pending = undefined;
    return true;
  }
  retry(o?: { force?: boolean }): Promise<void> { this.pending = undefined; this.calls.push({ method: 'retry', args: [o] }); return Promise.resolve(); }
  selectAudio(id: string): void {
    this.calls.push({ method: 'selectAudio', args: [id] });
    this.setState({ selection: { ...this.st.selection, audio: id } });
  }
  selectText(id: string | null): void {
    this.calls.push({ method: 'selectText', args: [id] });
    this.setState({ selection: { ...this.st.selection, text: id } });
  }
  togglePause(): void {
    this.calls.push({ method: 'togglePause', args: [] });
    this.setState({ status: this.st.status === 'paused' ? 'playing' : 'paused' });
  }
  seekBy(seconds: number): void {
    this.calls.push({ method: 'seekBy', args: [seconds] });
    this.setState({ currentTime: Math.max(0, this.st.currentTime + seconds) });
  }
  seekTo(seconds: number): void {
    this.calls.push({ method: 'seekTo', args: [seconds] });
    this.setState({ currentTime: seconds });
  }
  stop(o?: { keepPress?: boolean }): Promise<void> {
    this.owner = undefined;
    if (!o?.keepPress) this.pending = undefined;
    this.calls.push({ method: 'stop', args: [] });
    this.setState({ status: 'idle', layout: 'hidden', ref: undefined, error: null, currentTime: 0 });
    return Promise.resolve();
  }
  layout(mode: PlaybackState['layout'], rect?: Rect): void {
    this.calls.push({ method: 'layout', args: [mode, rect] });
    this.setState({ layout: mode });
  }
  state(): PlaybackState { return this.st; }
  on(cb: (s: PlaybackState) => void): () => void { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  /** New verdicts landed (tests): canPlay answers from `canPlay`, verdictRev() increments and subscribers are notified. */
  setVerdicts(canPlay: NonNullable<FakePlaybackOptions['canPlay']>): void {
    this.o.canPlay = canPlay;
    this.verdicts++;
    this.setState({});
  }
  verdictRev(): number { return this.verdicts; }
  canPlay(row: RowView): 'yes' | 'no' | 'unknown' {
    this.calls.push({ method: 'canPlay', args: [row] });
    if (this.o.canPlay) return this.o.canPlay(row);
    const c = row.containerExt ?? row.ext;
    return c === MKV || c === AVI ? 'unknown' : 'yes';
  }
}
