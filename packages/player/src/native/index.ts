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
// No tab slot: one app instance per device.
export const playback: Playback = createPlayback(engine, platform);

/** Inlined by Metro: '1' in store builds (MONKTV_TRAILER_EMBED=1, apps/native/metro.config.js). */
declare const process: { env: { EXPO_PUBLIC_TRAILER_EMBED?: string } };

/** Phones and tablets: the trailer in the device's player (direct.ts), else a WebView with YouTube's player. Store
 *  builds have only the WebView: the production bundle drops the import below, so they carry no extraction. Evaluated
 *  on the first render only (it looks up native modules the TV builds do not link), and TVs never render it. */
const NativeTrailer = lazy(async () => {
  const [{ default: WebViewTrailer }, direct] = await Promise.all([
    import('./trailer'),
    process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' ? undefined : import('./direct'),
  ]);
  const driver = direct?.directDriver;
  return { default: (p: TrailerProps) => createElement(WebViewTrailer, { ...p, direct: driver }) };
});
export function Trailer(p: TrailerProps) {
  return createElement(Suspense, { fallback: null }, createElement(NativeTrailer, p));
}
/** Off on TVs in v1: a WebView can take the remote's focus from the app. */
export const trailers: boolean = !platform.isTV && !platform.lowEnd;
