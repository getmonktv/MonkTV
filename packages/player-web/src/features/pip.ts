// Q5 Picture-in-Picture: standard API, or WebKit presentation mode. Feature-detected, no UA sniffing.
type WebkitVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: 'picture-in-picture' | 'inline' | 'fullscreen') => void;
  webkitPresentationMode?: string;
};

export type PipMode = 'standard' | 'webkit' | 'none';

export function pipSupport(video: HTMLVideoElement): PipMode {
  if (typeof video.requestPictureInPicture === 'function' && (document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled !== false && !video.disablePictureInPicture) return 'standard';
  const w = video as WebkitVideo;
  if (typeof w.webkitSetPresentationMode === 'function' && (!w.webkitSupportsPresentationMode || w.webkitSupportsPresentationMode('picture-in-picture'))) return 'webkit';
  return 'none';
}

export function isPip(video: HTMLVideoElement): boolean {
  return (document as Document & { pictureInPictureElement?: Element | null }).pictureInPictureElement === video || (video as WebkitVideo).webkitPresentationMode === 'picture-in-picture';
}

export async function togglePip(video: HTMLVideoElement): Promise<PipMode> {
  const mode = pipSupport(video);
  const on = isPip(video);
  if (mode === 'standard') {
    if (on) await document.exitPictureInPicture(); else await video.requestPictureInPicture();
  } else if (mode === 'webkit') {
    (video as WebkitVideo).webkitSetPresentationMode!(on ? 'inline' : 'picture-in-picture');
  }
  return mode;
}
