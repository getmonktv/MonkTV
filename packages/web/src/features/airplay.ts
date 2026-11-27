// Q5 AirPlay: only where WebKit exposes the playback-target API (window.WebKitPlaybackTargetAvailabilityEvent).
type WebkitVideo = HTMLVideoElement & { webkitShowPlaybackTargetPicker?: () => void };

export function airplaySupported(): boolean {
  return typeof window !== 'undefined' && 'WebKitPlaybackTargetAvailabilityEvent' in window;
}

/** Calls back with availability changes; returns an unsubscribe. No-op where AirPlay is not supported. */
export function onAirplayAvailability(video: HTMLVideoElement, cb: (available: boolean) => void): () => void {
  if (!airplaySupported()) return () => undefined;
  const fn = (e: Event) => cb((e as Event & { availability?: string }).availability === 'available');
  video.addEventListener('webkitplaybacktargetavailabilitychanged', fn);
  return () => video.removeEventListener('webkitplaybacktargetavailabilitychanged', fn);
}

export function showAirplayPicker(video: HTMLVideoElement): boolean {
  const w = video as WebkitVideo;
  if (!airplaySupported() || typeof w.webkitShowPlaybackTargetPicker !== 'function') return false;
  w.webkitShowPlaybackTargetPicker();
  return true;
}

interface HlsLike {
  config: { preferManagedMediaSource?: boolean };
  on(event: string, cb: () => void): void;
  attachMedia(media: HTMLMediaElement): void;
  startLoad(): void;
}

/**
 * AirPlay with hls.js on ManagedMediaSource, as documented in hls.js docs/API.md: on MEDIA_ATTACHED append the HLS URL
 * as an alternate <source> and set disableRemotePlayback = false; Safari then detaches hls.js (MEDIA_DETACHED) while
 * the remote target plays; back on the local device call attachMedia() and startLoad() again.
 * Use: createPlayer({ ..., engineConfig: { hlsjsSetup: hlsjsAirplay } }). No-op where AirPlay or MMS is absent.
 */
export function hlsjsAirplay(hlsIn: unknown, videoIn: unknown, url: string): (() => void) | void {
  const hls = hlsIn as HlsLike;
  const v = videoIn as HTMLVideoElement & { webkitCurrentPlaybackTargetIsWireless?: boolean };
  if (!airplaySupported() || !hls.config.preferManagedMediaSource) return;
  let detached = false;
  let alt: HTMLSourceElement | null = null;
  hls.on('hlsMediaAttached', () => {
    if (alt) return;
    alt = document.createElement('source');
    alt.type = 'application/x-mpegURL';
    alt.src = url;
    v.appendChild(alt);
    v.disableRemotePlayback = false;
  });
  hls.on('hlsMediaDetached', () => { detached = true; });
  const onTarget = () => {
    if (detached && !v.webkitCurrentPlaybackTargetIsWireless) {
      detached = false;
      hls.attachMedia(v);
      hls.startLoad();
    }
  };
  v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onTarget);
  return () => { v.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onTarget); alt?.remove(); };
}
