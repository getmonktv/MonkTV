// Native keep-awake: expo-keep-awake with the app's own tag.
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

export interface KeepAwake { on(): void; off(): void }
const TAG = 'tuo-playback';
export function keepAwakeFor(_target?: unknown): KeepAwake {
  return {
    on: () => { void activateKeepAwakeAsync(TAG).catch(() => undefined); },
    off: () => { void deactivateKeepAwake(TAG).catch(() => undefined); },
  };
}
