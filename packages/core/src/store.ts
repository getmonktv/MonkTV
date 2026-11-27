import type { PlayerState } from './types';

export const emptyTracks = () => ({ video: [], audio: [], text: [] });

export function initialState(): PlayerState {
  return {
    status: 'idle', engine: null, source: null, currentTime: 0, duration: NaN, buffered: [], seekable: [],
    live: false, rate: 1, volume: 1, muted: false, tracks: emptyTracks(),
    selection: { video: 'auto', audio: null, text: null }, subtitleOffset: 0, error: null,
  };
}

/**
 * Immutable state store for useSyncExternalStore: getState() keeps its identity until a real change.
 * Load tokens let the player drop events from a superseded load.
 */
export class Store {
  private state: PlayerState = initialState();
  private listeners = new Set<() => void>();
  private token = 0;
  private lastTimeEmit = 0;
  constructor(private timeUpdateIntervalMs = 250, private now: () => number = () => Date.now()) {}

  getState = (): PlayerState => this.state;

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };

  /** Shallow-merges; no-op (identity kept) when every value is already equal. Returns true when changed. */
  set(patch: Partial<PlayerState>): boolean {
    let changed = false;
    for (const k of Object.keys(patch) as Array<keyof PlayerState>) {
      const a = this.state[k];
      const b = patch[k];
      if (!(Object.is(a, b))) { changed = true; break; }
    }
    if (!changed) return false;
    this.state = { ...this.state, ...patch };
    for (const l of Array.from(this.listeners)) l();
    return true;
  }

  /** Throttled currentTime update; returns true when it was applied. */
  setTime(currentTime: number, duration: number, force = false): boolean {
    const t = this.now();
    if (!force && t - this.lastTimeEmit < this.timeUpdateIntervalMs) return false;
    this.lastTimeEmit = t;
    return this.set({ currentTime, duration });
  }

  nextToken(): number { return ++this.token; }
  isCurrent(token: number): boolean { return token === this.token; }
  get currentToken(): number { return this.token; }
}
