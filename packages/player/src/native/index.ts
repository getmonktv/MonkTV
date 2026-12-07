import { platform } from '@monktv/platform';
import { requireNativeModule } from 'expo';
import { createElement, lazy, Suspense } from 'react';
import { createPlayback } from '../gate';
import type { Pip, Playback, TrailerProps } from '../types';
import { createNativeEngine } from './engine';
import { video } from './video';
import { deviceVolume, type SystemVolumeModule } from './volume';

export * from '../types';

/** Inlined by Metro (apps/native/metro.config.ts): TRAILER_EMBED '1' in store builds (MONKTV_TRAILER_EMBED=1), TV
 *  '1' in TV builds (EXPO_TV=1). */
declare const process: { env: { EXPO_PUBLIC_TRAILER_EMBED?: string; EXPO_PUBLIC_TV?: string } };

// TV builds float nothing (tvOS and Android TV have their own rules; the owners leave them out).
const { engine, VideoSurface } = createNativeEngine(
  process.env.EXPO_PUBLIC_TV === '1' ? { ...video, pip: undefined } : video,
);
export { VideoSurface };
export const support = video.support;
export const controls = video.controls;
/** Phones and tablets: the device's own volume (the video stays at its full level under it). TV builds link no
 *  system-volume module (apps/native/app.config.ts) and have no slide to set it: the remote sets the TV's. */
const volume =
  process.env.EXPO_PUBLIC_TV === '1'
    ? engine.volume
    : deviceVolume(requireNativeModule<SystemVolumeModule>('SystemVolume'));
// No tab slot: one app instance per device.
export const playback: Playback = createPlayback({ ...engine, volume }, platform);
/** The trailer in the device's player (direct.ts: the stream from youtube.ts, no YouTube marks); when that has no
 *  stream, the art stays (docs/design.md: bare video or the still image; YouTube's player in a WebView drew its own
 *  pause button over the picture). Store builds have only the WebView (embed.ts); TV
 *  builds only the device's player (they link no WebView, and install on phones too, where `isTV` is false), so a
 *  store TV build has no trailers. A phone build on a TV never uses its WebView (it can take the remote's focus). The
 *  production bundle drops the imports a build has not (the switches stay inline: Metro folds them before it collects
 *  the imports). Evaluated on the first render only (it looks up native modules). */
const NativeTrailer =
  process.env.EXPO_PUBLIC_TV === '1' && process.env.EXPO_PUBLIC_TRAILER_EMBED === '1'
    ? undefined
    : lazy(async () => {
        const [{ default: Box }, direct, embed] = await Promise.all([
          import('./trailer'),
          process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' ? undefined : import('./direct'),
          process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' && process.env.EXPO_PUBLIC_TV !== '1' && !platform.isTV
            ? import('./embed')
            : undefined,
        ]);
        const driver = direct?.directDriver;
        return { default: (p: TrailerProps) => createElement(Box, { ...p, direct: driver, embed }) };
      });
export function Trailer(p: TrailerProps) {
  return NativeTrailer ? createElement(Suspense, { fallback: null }, createElement(NativeTrailer, p)) : null;
}
export const underPage: boolean = false;
/** Phones and tablets: the system's window (iOS: AVKit's, fed with mpv's frames; Android: the activity's), also by itself
 *  when the user leaves the app while a stream plays. Never on TVs. */
export const pip: Pip = engine.pip ? 'system' : false;
/** Not on slow devices; and not on a TV whose build can only use the WebView (a store phone build on a TV). */
export const trailers: boolean =
  !!NativeTrailer && !platform.lowEnd && !(process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' && platform.isTV);
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
