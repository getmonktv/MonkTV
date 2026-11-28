// webOS keep-awake (DESIGN §5.13): no public web-app API is known to us; media playback is expected to inhibit the
// screensaver (device-gate check). The seam is still called on play/pause/stop/hide so a future API slots in here.
import type { KeepAwake } from './keepAwake.web';

export function createWebosKeepAwake(): KeepAwake {
  return { on: () => undefined, off: () => undefined };
}
