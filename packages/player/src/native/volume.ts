// Phones and tablets: the device's media volume (native/system-volume: iOS through MPVolumeView's slider, Android
// AudioManager's STREAM_MUSIC, as ARVIO's player). Kept apart from the native module so tests can give it a fake one.
import type { Volume } from '../types';

/** What native/system-volume exports. Its 'change' events flow only while a listener is added. */
export interface SystemVolumeModule {
  /** 0–1. */
  get(): number;
  set(level: number): void;
  addListener(event: 'change', handler: (e: { level: number }) => void): { remove(): void };
}

export function deviceVolume(native: SystemVolumeModule): Volume {
  return {
    kind: 'device',
    get: () => Promise.resolve(native.get()),
    set: (level) => native.set(level),
    watch(handler) {
      const sub = native.addListener('change', (e) => handler(e.level));
      return () => sub.remove();
    },
  };
}
