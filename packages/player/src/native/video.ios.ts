// iPhone, iPad and Apple TV: the device's own player, AVPlayer (native/mpv-player's AvPlayerView), for MP4 files;
// libmpv (its MpvPlayerView) for the rest. Both views speak the same props and events, driven by the shared mpv driver
// (../mpv.ts). Each reads a file with one HTTP request at a time (mpv's HLS: one segment at a time), opens nothing
// before every source of either view closed, and closes its stream itself when the app goes to the background
// (JavaScript is suspended first), unless the picture floats in AVKit's window (pip.ts).
import { requireNativeModule, requireNativeView } from 'expo';
import { type ComponentType, createElement, useState } from 'react';
import { mpvVideo, type MpvProps, Video } from '../mpv';
import type { Controls, Stream } from '../types';
import type { VideoProps } from './engine';
import { nativePip, nativeSystem, type PipModule } from './pip';

const Mpv = requireNativeView('MpvPlayer') as ComponentType<MpvProps>;
const Av = requireNativeView('MpvPlayer', 'AvPlayerView') as ComponentType<MpvProps>;
const module = requireNativeModule<PipModule & { av1?: boolean }>('MpvPlayer');

/** Video codecs AVPlayer does not decode (the candidate's MediaInfo names). */
const MPV_VIDEO = /^(VP9|MPEG2|MPEG4|XVID|DIVX|VC1|WMV)/i;
/** Audio codecs AVPlayer does not decode. */
const MPV_AUDIO = /^(DTS|TRUEHD|PCM|LPCM|MP2)/i;

/** Which engine plays a stream, from what is known before opening (no request): AVPlayer for an MP4 file, whose every
 *  byte goes through the view's own loader; mpv for the rest. HLS too: AVFoundation fetches its segments itself, so
 *  their end after a close could not be confirmed, and it would read every rendition of a master playlist. MPEG-TS
 *  (AVPlayer cannot play an endless one), MKV and codecs AVPlayer does not decode go to mpv as well. */
export function engineFor(s: Stream, av1 = !!module.av1): 'av' | 'mpv' {
  if (s.format !== 'mp4') return 'mpv';
  const v = s.codecs?.video ?? '';
  if (MPV_VIDEO.test(v) || (/^AV1/i.test(v) && !av1)) return 'mpv';
  return MPV_AUDIO.test(s.codecs?.audio ?? '') ? 'mpv' : 'av';
}

/** One view per source, as everywhere: AVPlayer's, or mpv's. If AVPlayer cannot read the media (before its first
 *  picture), its view closes the source, confirms it and says so; then mpv's view plays the same stream within the same
 *  open (the gate still waits for 'ready'). */
function AppleVideo(p: VideoProps) {
  const [kind, setKind] = useState(() => engineFor(p.stream));
  return createElement(Video, {
    ...p,
    key: kind,
    MpvView: kind === 'av' ? Av : Mpv,
    fallback: () => setKind('mpv'),
    ...(kind === 'av' ? { controls: AV_CONTROLS, files: 'app' as const } : {}),
  });
}

const mpv = mpvVideo(Mpv);

/** AVPlayer has no audio delay (AVFoundation offers no offset for the sound alone): its streams show none, mpv's do
 *  (the build's controls, mpv's). It shows one own track; subtitle files are read by the app (mpv.ts `files`), so a
 *  second line pairs one own track with files, as on Android. The subtitle delay moves the files only. */
const AV_CONTROLS: Controls = { ...mpv.controls, audioDelay: false, secondText: 'one-own' };

export const video = { ...mpv, Video: AppleVideo, pip: nativePip(module), system: nativeSystem(module) };
