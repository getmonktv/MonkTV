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

/** Phones and tablets: a WebView with YouTube's player. Evaluated on its first render only (it looks up
 *  react-native-webview's native module, which the TV builds do not link), and TVs never render it. */
const WebViewTrailer = lazy(() => import('./trailer'));
export function Trailer(p: TrailerProps) {
  return createElement(Suspense, { fallback: null }, createElement(WebViewTrailer, p));
}
/** Off on TVs in v1: a WebView can take the remote's focus from the app. */
export const trailers: boolean = !platform.isTV && !platform.lowEnd;
