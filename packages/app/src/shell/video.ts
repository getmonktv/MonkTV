// Where the one VideoSurface shows on a screen with video: the whole screen (a 'full' route: the player), or the box a
// 'box' route names (Live's preview). Layout px from the app's left and the screen's top (the shell adds the Cards
// layout's top bar above it). The surface never moves in the tree, only its
// style changes. `fit`: how the full-screen picture fills the screen (the player's Picture), until the app restarts;
// a box always shows the whole picture.
import { useLayoutEffect } from 'react';
import { createStore } from 'zustand/vanilla';
import type { Fit } from '@monktv/player/types';

export interface VideoBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const videoBox = createStore<{ box?: VideoBox; fit: Fit }>(() => ({ fit: 'contain' }));

/** While mounted, the video of a 'box' route shows in `box` (undefined: hidden). A layout effect: the new box lands in
 *  the same commit as the old one's cleanup, so the video never flashes full screen between two screens. */
export function useVideoBox(box: VideoBox | undefined): void {
  const key = box ? `${box.left},${box.top},${box.width},${box.height}` : '';
  useLayoutEffect(() => {
    if (!box) return undefined;
    const mine = box;
    videoBox.setState({ box: mine });
    return () => {
      if (videoBox.getState().box === mine) videoBox.setState({ box: undefined });
    };
    // The box by value: a new object with the same numbers changes nothing.
  }, [key]);
}
