// Phones and tablets: the trailer without YouTube's player or its marks. youtube.ts finds the stream, the device's own
// player plays it (clip.ios.ts: AVPlayer through expo-video; clip.android.ts: Media3 through react-native-video). Loaded
// only through native/index.ts, never in store builds (EXPO_PUBLIC_TRAILER_EMBED) nor in TV builds (EXPO_PUBLIC_TV).
import { platform } from '@monktv/platform';
import type { ReactElement } from 'react';
import type { Driver, DriverEvent } from '../trailer';
import { clip, type Clip } from './clip';
import { forget, resolve } from './youtube';

/** A driver without `reveal` (the component's box fades in). `show` puts the player's view in the box, or none. */
export type DirectDriver = (
  on: (e: DriverEvent) => void,
  show: (view: ReactElement | null) => void,
) => Omit<Driver, 'reveal'>;

export const directDriver: DirectDriver = (on, show) => {
  let cur: Clip | undefined;
  /** The stream request of the newest load. */
  let ask: AbortController | undefined;
  let asking: Promise<unknown> = Promise.resolve();
  /** Everything dropped so far, gone. */
  let gone: Promise<unknown> = Promise.resolve();
  /** Bumped by every load and by destroy: an older load stops at its next step. */
  let gen = 0;
  let quiet = true;
  /** Cancels the request and closes the player; resolves once both are gone (and those dropped before). */
  const drop = (): Promise<unknown> => {
    ask?.abort();
    ask = undefined;
    const c = cur;
    cur = undefined;
    gone = Promise.all([gone, asking, c?.close()]);
    return gone;
  };
  async function load(id: string): Promise<void> {
    const me = ++gen;
    await drop(); // one player and one request at a time
    if (me !== gen) return;
    const ctl = new AbortController();
    ask = ctl;
    const got = await (asking = resolve(id, platform.fetch, ctl.signal));
    if (me !== gen) return; // destroyed or moved on meanwhile
    if ('error' in got) return on({ type: 'error', code: got.error });
    cur = clip(
      got,
      quiet,
      (e) => {
        if (me !== gen) return;
        if (e.type === 'error') forget(id);
        on(e);
      },
      show,
    );
  }
  return {
    load(id, muted) {
      quiet = muted;
      void load(id);
    },
    play: () => cur?.play(),
    next: (id) => void load(id),
    mute(m) {
      quiet = m;
      cur?.mute(m);
    },
    async destroy() {
      gen++;
      await drop();
    },
  };
};
