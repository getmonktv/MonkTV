// A press that starts playback and then shows it in Player or in the preview (Live, Guide, Home, Search, Detail): the
// newest press wins, and leaving the screen cancels the play that is still starting, so no stream opens behind another
// screen (DESIGN §5.11). Player does not use it: Back to preview keeps its stream.
import { useLayoutEffect, useMemo } from 'react';
import type { PlaybackController } from '../contracts';

export interface StartRequest {
  /** False once a newer press replaced this one, the screen was left or the request finished. Checked after every await,
   *  before notePlayed, history, play, layout and nav.push. */
  current(): boolean;
  /** playback.play(): until the request finishes, leaving the screen stops it. */
  play(req: Parameters<PlaybackController['play']>[0]): Promise<void>;
  /** The stream is handed over: called right before nav.push (a request also finishes when its work ends or fails). */
  finish(): void;
}
export type StartPlay = (work: (r: StartRequest) => Promise<void>) => Promise<void>;

export function createStarter(playback: PlaybackController): { start: StartPlay; leave(): void } {
  let newest: object | undefined;
  /** The press whose play() is still unfinished. When it was replaced, the newest press answers for it. */
  let opening: object | undefined;
  return {
    async start(work) {
      const me = {};
      newest = me;
      const current = (): boolean => newest === me;
      const finish = (): void => { if (current()) newest = opening = undefined; };
      try {
        await work({ current, play(req) { opening = me; return playback.play(req); }, finish });
      } catch (e) {
        // Nobody will show an older play that is still opening.
        const orphan = current() && opening !== undefined && opening !== me;
        finish();
        if (orphan) void playback.stop();
        throw e;
      }
      finish();
    },
    leave() {
      const stop = opening !== undefined;
      newest = opening = undefined;
      if (stop) void playback.stop();
    },
  };
}

/** The screen's starter; unmounting the screen leaves it (in the same commit, before a late row can still play). */
export function useStartPlay(playback: PlaybackController): StartPlay {
  const starter = useMemo(() => createStarter(playback), [playback]);
  useLayoutEffect(() => () => starter.leave(), [starter]);
  return starter.start;
}
