import { platform } from '@monktv/platform';
import { requireNativeModule } from 'expo';
import { createElement, lazy, Suspense } from 'react';
import { createPlayback } from '../gate';
import type { Downloads, Pip, Playback, TrailerProps, YouTubeStream } from '../types';
import { createNativeEngine } from './engine';
import { video } from './video';
export { licences } from './video';
import { deviceVolume, type SystemVolumeModule } from './volume';

export * from '../types';

/** Inlined by Metro (apps/native/metro.config.ts): TRAILER_EMBED '1' in store builds (MONKTV_TRAILER_EMBED=1), TV
 *  '1' in TV builds (EXPO_TV=1). */
declare const process: { env: { EXPO_PUBLIC_TRAILER_EMBED?: string; EXPO_PUBLIC_TV?: string; EXPO_OS?: string } };

// TV builds float nothing (tvOS and Android TV keep picture in picture to their own apps).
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
/** The trailer in the device's player (direct.ts: youtube.ts's stream, no YouTube marks over the picture), else the
 *  art stays. Store builds have only the WebView (embed.ts), never used on a TV; TV builds only the device's player, so
 *  a store TV build has none. Metro folds the switches before it collects the imports, so a build carries only its
 *  own. Evaluated on the first render (it looks up native modules). */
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
/** An add-on's YouTube video, through the trailers' stream request (youtube.ts); store builds leave that out. */
export const youtube: YouTubeStream | undefined =
  process.env.EXPO_PUBLIC_TRAILER_EMBED === '1'
    ? undefined
    : async (id, signal) => {
        const got = await (await import('./youtube')).resolve(id, platform.fetch, signal);
        return 'url' in got ? { url: got.url, format: got.hls ? 'hls' : 'mp4' } : undefined;
      };
/** Not on Apple TV, which keeps no file for an app, nor in store builds (docs/store.md): neither carries the module's
 *  JavaScript. */
export const downloads: Downloads | undefined =
  process.env.EXPO_PUBLIC_TRAILER_EMBED === '1' || (process.env.EXPO_PUBLIC_TV === '1' && process.env.EXPO_OS === 'ios')
    ? undefined
    : (require('./downloads') as typeof import('./downloads')).nativeDownloads;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
