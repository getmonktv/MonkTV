// iPhone and iPad: libmpv (native/mpv-player) behind the shared mpv driver (../mpv.ts). A progressive file is read with
// one HTTP request at a time, and the module closes the stream itself when the app goes to the background (JavaScript
// is suspended first), unless the picture floats in AVKit's window (the module's own picture in picture, pip.ts).
import { requireNativeModule, requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import { mpvVideo, type MpvProps } from '../mpv';
import { nativePip, type PipModule } from './pip';

export const video = {
  ...mpvVideo(requireNativeView('MpvPlayer') as ComponentType<MpvProps>),
  pip: nativePip(requireNativeModule<PipModule>('MpvPlayer')),
};
