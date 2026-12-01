// Q5 Media Session: metadata + transport actions, only when 'mediaSession' in navigator.
import type { Player } from '@monktv/player-core';

export interface MediaSessionMeta { title?: string; artist?: string; album?: string; artwork?: Array<{ src: string; sizes?: string; type?: string }> }

export function mediaSessionSupported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

/** Binds play/pause/seek actions to the player and sets metadata. Returns an unbind function (no-op when unsupported). */
export function bindMediaSession(player: Player, meta: MediaSessionMeta = {}, seekStep = 10): () => void {
  if (!mediaSessionSupported()) return () => undefined;
  // eslint-disable-next-line compat/compat -- guarded by mediaSessionSupported() above
  const ms = navigator.mediaSession;
  if (typeof MediaMetadata === 'function') ms.metadata = new MediaMetadata(meta);
  const time = () => player.getState().currentTime;
  const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ['play', () => { void player.play(); }],
    ['pause', () => player.pause()],
    ['seekbackward', (d) => { void player.seek(Math.max(0, time() - (d.seekOffset ?? seekStep))); }],
    ['seekforward', (d) => { void player.seek(time() + (d.seekOffset ?? seekStep)); }],
    ['seekto', (d) => { if (d.seekTime !== undefined) void player.seek(d.seekTime); }],
    ['stop', () => { void player.stop(); }],
  ];
  const set: MediaSessionAction[] = [];
  for (const [a, h] of handlers) {
    try { ms.setActionHandler(a, h); set.push(a); } catch { /* action not supported by this browser */ }
  }
  const off = player.on('statusChange', ({ status }) => {
    ms.playbackState = status === 'playing' ? 'playing' : status === 'paused' ? 'paused' : 'none';
  });
  return () => {
    off();
    for (const a of set) { try { ms.setActionHandler(a, null); } catch { /* ignore */ } }
    ms.metadata = null;
  };
}
