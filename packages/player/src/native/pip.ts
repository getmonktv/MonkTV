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

/** The module's commands: 'play', 'pause', 'next', 'previous', 'skip' with `by` seconds. Anything else is ignored. */
export function command(e: { kind: string; by?: number }): SystemCommand | undefined {
  if (e.kind === 'play' || e.kind === 'pause' || e.kind === 'next' || e.kind === 'previous') return e.kind;
  if (e.kind === 'skip' && typeof e.by === 'number' && isFinite(e.by) && e.by !== 0) return { skip: e.by };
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

/** The system's own controls through the same module (iOS: Now Playing; Android: its media session and the floating
 *  window's buttons): what plays goes to it, its presses come back as commands. */
export function nativeSystem(m: Pick<PipModule, 'update' | 'addListener'>): EngineSystem {
  return {
    update: (now) => m.update(now),
    command(handler) {
      m.addListener('command', (e) => {
        const c = command(e);
        if (c) handler(c);
      });
    },
  };
}
