import { platform } from '@monktv/platform';
import { createElement, lazy, Suspense } from 'react';
import { createPlayback } from '../gate';
import type { Playback, TrailerProps } from '../types';
import { createNativeEngine } from './engine';
import { video } from './video';

export * from '../types';

const { engine, VideoSurface } = createNativeEngine(video);
export { VideoSurface };
export const support = video.support;
export const controls = video.controls;
// No tab slot: one app instance per device.
export const playback: Playback = createPlayback(engine, platform);

/** Inlined by Metro (apps/native/metro.config.js): TRAILER_EMBED '1' in store builds (MONKTV_TRAILER_EMBED=1), TV
 *  '1' in TV builds (EXPO_TV=1). */
declare const process: { env: { EXPO_PUBLIC_TRAILER_EMBED?: string; EXPO_PUBLIC_TV?: string } };
/** The trailer in the device's player (direct.ts: the stream from youtube.ts, no YouTube marks), and on phones and
 *  tablets YouTube's player in a WebView (embed.ts) when that has no stream. Store builds have only the WebView; TV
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
          process.env.EXPO_PUBLIC_TV === '1' || platform.isTV ? undefined : import('./embed'),
        ]);
        const driver = direct?.directDriver;
        return { default: (p: TrailerProps) => createElement(Box, { ...p, direct: driver, embed }) };
      });
export function Trailer(p: TrailerProps) {
  return NativeTrailer ? createElement(Suspense, { fallback: null }, createElement(NativeTrailer, p)) : null;
}
export const underPage: boolean = false;
/** Not on slow devices; and not on a TV whose build can only use the WebView (a store phone build on a TV). */
export const trailers: boolean =
  !!NativeTrailer && !platform.lowEnd && !(process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' && platform.isTV);
