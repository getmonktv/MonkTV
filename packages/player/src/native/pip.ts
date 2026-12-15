// Picture in picture on phones and tablets, over the native module that owns it: iOS's MpvPlayer (AVKit's window fed
// with mpv's frames), Android's PictureInPicture (the activity's window). Both answer the same calls and events.
import type { EnginePip, EngineSystem, SystemCommand, SystemNow } from '../gate';
import type { PipRefusal } from '../types';

export interface PipModule {
  /** Whether the picture floats now (also a window the system opened by itself). Synchronous. */
  floating(): boolean;
  /** Floats the picture or brings the app back; resolves whether it floats now, or why the system refused (iOS). */
  setPip(on: boolean): Promise<boolean | PipRefusal>;
  update(now: SystemNow): void;
  addListener(event: 'pip', listener: (e: { on: boolean; restored?: boolean }) => void): { remove(): void };
  addListener(event: 'command', listener: (e: { kind: string; by?: number }) => void): { remove(): void };
}

/** The module's commands: 'play', 'pause', 'next', 'previous', 'skip' by `by` seconds, 'seek' to `by` seconds (the
 *  system's bar). Anything else is ignored. */
export function command(e: { kind: string; by?: number }): SystemCommand | undefined {
  if (e.kind === 'play' || e.kind === 'pause' || e.kind === 'next' || e.kind === 'previous') return e.kind;
  if (typeof e.by !== 'number' || !isFinite(e.by)) return undefined;
  if (e.kind === 'skip' && e.by !== 0) return { skip: e.by };
  if (e.kind === 'seek' && e.by >= 0) return { to: e.by };
  return undefined;
}

export function nativePip(m: PipModule): EnginePip {
  return {
    set: (on) => m.setPip(on).catch(() => m.floating()),
    floating: () => m.floating(),
    watch(handler) {
      m.addListener('pip', (e) => handler(e.on, !!e.restored));
    },
  };
}

/** The system's own controls from two functions: one that shows what plays, one that hears the presses. */
export function systemControls(
  update: (now: SystemNow) => void,
  listen: (press: (e: { kind: string; by?: number }) => void) => void,
): EngineSystem {
  return {
    update,
    command: (handler) =>
      listen((e) => {
        const c = command(e);
        if (c) handler(c);
      }),
  };
}

/** Through the player's native module: Now Playing on Apple devices, the media session on Android. */
export const nativeSystem = (m: PipModule): EngineSystem =>
  systemControls(
    (now) => m.update(now),
    (press) => m.addListener('command', press),
  );
