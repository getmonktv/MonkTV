import type { NativeError } from './map-media3';
import type { NativeSource } from './source';
import type { NativeTrack, NativeVideoTrack, TrackChoice } from './tracks';

// The one native view of a player: at most one source is in the React tree, and the next one enters only after the
// previous one has left it. What react-native-video 6.19.3 does on Android (ReactExoplayerView.java, "REV"), and why
// the close is made this way:
// - A view never changes its source. Opening is asynchronous (REV:722-797, main thread → worker → main thread) and its
//   only guard is `viewHasDropped && runningSource == source`: a source replaced or cleared meanwhile is STILL opened.
//   So every source gets its own view, and a view is cleared only after onLoadStart (the source is set by then, REV:978-984).
// - Clearing: ref.setSource(undefined) → clearSrc() → player.stop() + clearMediaItems() (REV:2161-2172; the docs of
//   `source`: a null value "stops playback and clears out the previous content"). stop() makes the player release its
//   media source, which cancels the request, and onIdle reports it: the only answer JS can wait for.
// - Unmounting: onDropViewInstance → cleanUpResources() → player.release() (REV:405-410, 1310-1349). No event follows.
//   And React Native runs no mount work while the activity is paused (FabricUIManager.java:1286-1289), so in the
//   background an unmount alone would keep the stream open until the app is shown again. The ref command goes straight
//   to the UI thread (VideoManagerModule.kt:18-37, 82-87) and does not wait for that.
// - `paused` and the library's own onHostPause() (REV:388-398) only set playWhenReady: the request stays open.

/** The ref methods this package uses (react-native-video docs, "Methods"). */
export interface ViewHandle {
  seek(seconds: number): void;
  pause(): void;
  resume(): void;
  /** Without a source it clears the current one. */
  setSource(source?: undefined): void;
  getCurrentPosition(): Promise<number>;
}

/** The app's hold on the network of the native sources (an Android module on react-native-video's plugin API). With it a
 *  close does not depend on the events above: its requests are cancelled, and a source that opens late gets no network. */
export interface StreamConnections {
  /** Until close(), the newest source may use the network, once the requests of the one before it are cancelled. */
  allow(): void;
  /** Before it returns, every source is refused the network until allow(). Resolves once the requests are cancelled;
   *  false when that takes too long (the next source is still refused the network until they are). */
  close(): Promise<boolean>;
}

/** The props that differ between views or change while one is mounted; surface.ts has the fixed ones. */
export interface ViewProps {
  source: NativeSource;
  paused: boolean;
  muted: boolean;
  progressUpdateInterval: number;
  selectedAudioTrack?: TrackChoice;
  selectedTextTrack: TrackChoice;
}

/** The component's events, as data. 'lost' is ours: the view left the tree although nobody closed it. */
export type ViewEvent =
  | { type: 'loadStart' | 'ready' | 'end' | 'idle' | 'lost' }
  | { type: 'load'; duration?: number; currentTime?: number; size?: { width?: number; height?: number }; audio?: readonly NativeTrack[]; text?: readonly NativeTrack[]; video?: readonly NativeVideoTrack[] }
  | { type: 'playing' | 'buffer'; value: boolean }
  | { type: 'progress'; currentTime?: number; playableDuration?: number; seekableDuration?: number }
  | { type: 'seek'; currentTime?: number }
  | { type: 'audio' | 'text'; tracks: readonly NativeTrack[] }
  | { type: 'video'; tracks: readonly NativeVideoTrack[] }
  | { type: 'error'; error: NativeError | undefined };

/** One source in one native view. Its events only ever reach the session it was opened for. */
export class NativeView {
  /** The component's ref, while React has it mounted. */
  handle: ViewHandle | null = null;
  /** React mounted it at least once. */
  used = false;
  /** onLoadStart arrived: the native player has the source, and clearing it works. */
  started = false;
  failed = false;
  /** The native player is idle: stopped, or stopped by an error. */
  idle = false;
  cleared = false;
  /** It is no longer in the tree. */
  gone = false;
  closing: Promise<void> | undefined;
  private waiting = new Set<() => void>();

  constructor(readonly key: number, private listener: (e: ViewEvent) => void) {}

  event(e: ViewEvent): void {
    if (e.type === 'loadStart') { this.started = true; this.idle = false; }
    else if (e.type === 'error') this.failed = true;
    // Before onLoadStart the new player reports idle too, when playWhenReady is set on it.
    else if (e.type === 'idle') this.idle = this.started;
    else if ((e.type === 'buffer' || e.type === 'playing') && e.value) this.idle = false;
    this.listener(e); // the session it was opened for ignores it once it is over
    this.wake();
  }

  /** False when there is nothing to clear, or no way to. */
  clear(handle = this.handle): boolean {
    if (this.cleared) return true;
    if (!handle || !this.started) return false;
    this.cleared = true;
    if (!this.failed) this.idle = false; // only an error leaves it idle already: then no other onIdle follows
    try { handle.setSource(); } catch { this.cleared = false; } // the component is already detached
    return this.cleared;
  }

  lost(): void {
    this.gone = true;
    this.listener({ type: 'lost' });
    this.wake();
  }

  wake(): void { for (const w of Array.from(this.waiting)) w(); }

  /** True once `done()`; false after `ms`. Without `ms` it waits as long as it takes. */
  until(done: () => boolean, ms?: number): Promise<boolean> {
    if (done()) return Promise.resolve(true);
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const end = (v: boolean) => { this.waiting.delete(check); clearTimeout(timer); resolve(v); };
      const check = () => { if (done()) end(true); };
      if (ms !== undefined) timer = setTimeout(() => end(false), ms);
      this.waiting.add(check);
    });
  }
}

export interface Rendered { view: NativeView; props: ViewProps }

export class ViewHost {
  private current: Rendered | null = null;
  private owner: object | null = null;
  /** The surface that mounted the current view. */
  private mountedBy: object | null = null;
  private listeners = new Set<() => void>();
  private keys = 0;

  constructor(private releaseTimeoutMs: number, private warn: (message: string) => void, private connections?: StreamConnections) {}

  // ── for the surface ───────────────────────────────────────────────────────
  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  /** Only the surface that owns the host renders the view, and only once it is mounted: rendering alone (which React may
   *  throw away, and for which React Native may already create the native view) never opens a stream. */
  rendered(surface: object): Rendered | null { return this.owner === surface ? this.current : null; }

  claim(surface: object): () => void {
    if (this.owner) this.warn('a second NativeVideoSurface was mounted for this player: it shows nothing');
    else {
      // A new surface does not reopen what another one was showing. React's StrictMode runs the effects of the same one twice.
      if (this.current && this.mountedBy && this.mountedBy !== surface) this.lose(this.current.view);
      this.owner = surface;
      this.emit();
    }
    return () => { if (this.owner === surface) { this.owner = null; this.emit(); } };
  }

  /** The component of `view` is mounted; returns what to run when it leaves. */
  mounted(view: NativeView, handle: ViewHandle): () => void {
    view.handle = handle;
    view.used = true;
    this.mountedBy = this.owner;
    return () => {
      if (this.current?.view === view) {
        // Nobody took it out: the surface was unmounted, or hidden with its native view kept. The ref still works here.
        view.clear(handle);
        void Promise.resolve().then(() => { if (!view.handle || view.cleared) this.lose(view); }); // not StrictMode's second run
      } else view.gone = true;
      view.handle = null;
      view.wake();
    };
  }

  // ── for the player ────────────────────────────────────────────────────────
  /** The player closes the previous view first. */
  open(props: ViewProps, listener: (e: ViewEvent) => void): NativeView {
    if (this.current) throw new Error('the previous source is still open');
    const view = new NativeView(++this.keys, listener);
    this.mountedBy = null;
    this.current = { view, props };
    this.connections?.allow();
    this.emit();
    return view;
  }

  update(view: NativeView, props: Partial<Omit<ViewProps, 'source'>>): void {
    const c = this.current;
    if (!c || c.view !== view || view.closing) return; // a view being closed does not change any more
    if ((Object.keys(props) as Array<keyof typeof props>).every((k) => JSON.stringify(c.props[k]) === JSON.stringify(props[k]))) return;
    this.current = { view, props: { ...c.props, ...props } };
    this.emit();
  }

  /**
   * Resolves when the source is closed as far as JS can know: the native player reported idle after the source was
   * cleared, and the component left the React tree. What cannot be awaited: the end of the HTTP connection (Media3
   * closes it on its loader thread) and the native release() of the unmounted view (it has no event).
   */
  close(view: NativeView): Promise<void> { return view.closing ?? (view.closing = this.release(view)); }

  private async release(view: NativeView): Promise<void> {
    if (await this.cut(view)) { /* its requests are cancelled, and a late opening gets none: no event to wait for */ }
    else if (view.used && !view.gone) {
      // Not before onLoadStart (see above). A view that fails before it never opened its source.
      const settled = await view.until(() => view.started || view.failed || view.gone, this.releaseTimeoutMs);
      if (!settled) this.warn('the native player did not start: its view is unmounted');
      else if (view.clear() && !(await view.until(() => view.idle || view.gone, this.releaseTimeoutMs))) {
        this.warn('the native player did not report idle after its source was cleared: its view is unmounted');
      }
    }
    if (this.current?.view === view) { this.current = null; this.emit(); }
    // No time limit: the next source must never be in the same commit as this one, or both would be open natively.
    if (view.used) await view.until(() => view.gone);
  }

  /** Stops the player and cancels its requests. False when only the player's own events can tell that it is closed. */
  private async cut(view: NativeView): Promise<boolean> {
    if (!this.connections) return false;
    view.clear();
    try {
      if (await this.connections.close()) return true;
      this.warn('the requests of the closed source were not cancelled in time');
    } catch (e) { this.warn(`the requests of the closed source could not be cancelled: ${e instanceof Error ? e.message : String(e)}`); }
    return false;
  }

  private lose(view: NativeView): void {
    if (view.gone) return;
    this.connections?.close().catch(() => undefined);
    if (this.current?.view === view) this.current = null;
    view.lost();
    this.emit();
  }

  private emit(): void { for (const l of Array.from(this.listeners)) l(); }
}
