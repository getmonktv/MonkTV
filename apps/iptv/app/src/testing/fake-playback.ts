// FakePlaybackController: records every call and keeps a PlaybackState, no player, no media, no network (DESIGN §5.18).
import { emptyTracks, makeError, type PlaybackReasonCode } from '@tuo/player-core';
import type { PlaybackController, PlaybackState, Rect, RowView } from '../contracts';

export type FakePlaybackCall =
  | { method: 'play'; args: [Parameters<PlaybackController['play']>[0]] }
  | { method: 'zap'; args: [1 | -1] }
  | { method: 'stop'; args: [] }
  | { method: 'layout'; args: [PlaybackState['layout'], Rect | undefined] }
  | { method: 'canPlay'; args: [RowView] }
  | { method: 'togglePause'; args: [] }
  | { method: 'seekBy'; args: [number] }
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

  play(req: Parameters<PlaybackController['play']>[0]): Promise<void> {
    this.calls.push({ method: 'play', args: [req] });
    const live = req.ref.kind === 'live' && !req.catchup;
    this.setState({ status: 'loading', ref: req.ref, row: req.row, live, error: null, currentTime: 0,
      ...(req.catchup ? { catchup: req.catchup } : {}) });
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
  zap(delta: 1 | -1): void { this.calls.push({ method: 'zap', args: [delta] }); }
  /** Only recorded: tests set the state that follows. */
  retry(o?: { force?: boolean }): Promise<void> { this.calls.push({ method: 'retry', args: [o] }); return Promise.resolve(); }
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
  stop(): Promise<void> {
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
