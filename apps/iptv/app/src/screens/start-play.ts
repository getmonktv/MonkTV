// A press that starts playback and then shows it in Player or in the preview (Live, Guide, Home, Search, Detail): the
// newest press wins, and leaving the screen cancels the play that is still starting, so no stream opens behind another
// screen (DESIGN §5.11). In Live, CH± drops a press whose play() has not been called. Player does not use this: Back to
// preview keeps its stream.
import { useLayoutEffect, useMemo } from 'react';
import type { PlaybackController } from '../contracts';

export interface StartRequest {
  /** False once a newer press replaced this one, the screen was left or the request finished. Checked after every await,
   *  before notePlayed, history, play, layout and nav.push. */
  current(): boolean;
  /** playback.play(): until the request finishes, leaving the screen stops it. */
  play(req: Parameters<PlaybackController['play']>[0]): Promise<void>;
  /** For a screen that uses zap(), awaited before current() once play() was called: while a newer press still reads its
   *  row it waits, because CH± may drop that press and this play is then the one to show. */
  turn(): Promise<void>;
  /** The stream is handed over: called right before nav.push (a request also finishes when its work ends or fails). */
  finish(): void;
}
export type StartPlay = (work: (r: StartRequest) => Promise<void>) => Promise<void>;

export interface Starter {
  start: StartPlay;
  /** CH± on the screen: a newer action than a press that still reads its row. */
  zap(delta: 1 | -1): void;
  leave(): void;
}

export function createStarter(playback: PlaybackController): Starter {
  let newest: object | undefined;
  /** The press whose play() is still unfinished. When it was replaced, the newest press answers for it. */
  let opening: object | undefined;
  /** Wakes the replaced press that waits in turn(). */
  let wake: (() => void) | undefined;
  const update = (n: object | undefined, o: object | undefined): void => {
    newest = n;
    opening = o;
    const w = wake;
    wake = undefined;
    if (w) w();
  };
  return {
    async start(work) {
      const me = {};
      newest = me;
      const current = (): boolean => newest === me;
      const finish = (): void => { if (current()) update(undefined, undefined); };
      const turn = async (): Promise<void> => { while (opening === me && newest !== me) await new Promise<void>((r) => { wake = r; }); };
      try {
        await work({ current, play(req) { update(newest, me); return playback.play(req); }, turn, finish });
      } catch (e) {
        // Nobody will show an older play that is still opening.
        const orphan = current() && opening !== undefined && opening !== me;
        finish();
        if (orphan) void playback.stop();
        throw e;
      }
      finish();
    },
    zap(delta) {
      const p = playback.state();
      // With nothing to step from CH± does nothing and the press goes on. A close in progress keeps its last status, so
      // only a stream on screen or one this screen is opening counts.
      if (p.ref?.kind === 'live' && p.status !== 'idle' && (opening || p.layout !== 'hidden')) update(opening, opening);
      playback.zap(delta);
    },
    leave() {
      const stop = opening !== undefined;
      update(undefined, undefined);
      if (stop) void playback.stop();
    },
  };
}

/** The screen's starter; unmounting the screen leaves it (in the same commit, before a late row can still play). */
export function useStarter(playback: PlaybackController): Starter {
  const starter = useMemo(() => createStarter(playback), [playback]);
  useLayoutEffect(() => () => starter.leave(), [starter]);
  return starter;
}
export function useStartPlay(playback: PlaybackController): StartPlay { return useStarter(playback).start; }
