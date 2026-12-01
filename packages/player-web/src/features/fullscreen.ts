// Q5 fullscreen: Fullscreen API on the container, or WebKit's video-only fullscreen (iPhone). Feature-detected, no UA sniffing.
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitExitFullscreen?: () => void; webkitSupportsFullscreen?: boolean; webkitDisplayingFullscreen?: boolean };

export type FullscreenMode = 'element' | 'webkit-video' | 'none';

/** Which fullscreen path this runtime offers for `video` (or its container). */
export function fullscreenSupport(video: HTMLVideoElement, container: Element = video): FullscreenMode {
  if (typeof container.requestFullscreen === 'function' && document.fullscreenEnabled !== false) return 'element';
  if (typeof (video as WebkitVideo).webkitEnterFullscreen === 'function') return 'webkit-video';
  return 'none';
}

export function isFullscreen(video: HTMLVideoElement): boolean {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  // eslint-disable-next-line compat/compat -- feature-detected: falls back to the prefixed property (Chromium < 71, Safari < 16.4)
  const el = d.fullscreenElement !== undefined ? d.fullscreenElement : d.webkitFullscreenElement;
  return !!el || !!(video as WebkitVideo).webkitDisplayingFullscreen;
}

export async function enterFullscreen(video: HTMLVideoElement, container: Element = video): Promise<FullscreenMode> {
  const mode = fullscreenSupport(video, container);
  if (mode === 'element') await container.requestFullscreen();
  else if (mode === 'webkit-video') (video as WebkitVideo).webkitEnterFullscreen!();
  return mode;
}

export async function exitFullscreen(video: HTMLVideoElement): Promise<void> {
  // eslint-disable-next-line compat/compat -- feature-detected
  if (document.fullscreenElement && typeof document.exitFullscreen === 'function') await document.exitFullscreen();
  else (video as WebkitVideo).webkitExitFullscreen?.();
}
