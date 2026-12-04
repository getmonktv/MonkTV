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
/** Phones and tablets: the trailer in the device's player (direct.ts), else a WebView with YouTube's player. Store
 *  builds have only the WebView, TV builds neither (they link no WebView and no trailer player, and install on phones
 *  too, where `isTV` is false): the production bundle drops the imports below. Evaluated on the first render only (it
 *  looks up native modules). */
const NativeTrailer =
  process.env.EXPO_PUBLIC_TV === '1'
    ? undefined
    : lazy(async () => {
        const [{ default: WebViewTrailer }, direct] = await Promise.all([
          import('./trailer'),
          process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' ? undefined : import('./direct'),
        ]);
        const driver = direct?.directDriver;
        return { default: (p: TrailerProps) => createElement(WebViewTrailer, { ...p, direct: driver }) };
      });
export function Trailer(p: TrailerProps) {
  return NativeTrailer ? createElement(Suspense, { fallback: null }, createElement(NativeTrailer, p)) : null;
}
/** Off on TVs in v1 (a WebView can take the remote's focus from the app), and in TV builds. */
export const underPage: boolean = false;
export const trailers: boolean = !!NativeTrailer && !platform.isTV && !platform.lowEnd;
