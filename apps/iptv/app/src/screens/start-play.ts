// What a screen that starts playback passes to playback.play(): a signal that aborts when the screen is left, in the same
// commit. It cancels the play that this screen has started and not shown yet, so no stream opens behind another screen
// (DESIGN §5.11). Which action is the newest is the controller's alone. Player does not pass it: Back to the preview pane
// keeps its stream.
import { useLayoutEffect, useMemo } from 'react';

export function useLeave(): AbortSignal {
  const left = useMemo(() => new AbortController(), []);
  useLayoutEffect(() => () => left.abort(), [left]);
  return left.signal;
}
