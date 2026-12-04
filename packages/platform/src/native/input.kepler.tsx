// Where remote keys come from on Vega (Fire TV): React Native for Vega's TVEventHandler, whose names differ from
// react-native-tvos'. Metro picks this file on the 'kepler' platform only (apps/vega).
import { BackHandler, TVEventHandler } from 'react-native';
import type { RawRemoteEvent } from './remote';

/** Vega's names that differ from react-native-tvos' (remote.ts reads those). */
const NAMES: Readonly<Record<string, string>> = {
  playpause: 'playPause',
  skip_forward: 'fastForward',
  skip_backward: 'rewind',
  channel_up: 'channelUp',
  channel_down: 'channelDown',
  ...Object.fromEntries(Array.from({ length: 10 }, (_, n) => [`num_${n}`, String(n)])),
};

interface VegaEvent {
  eventType: string;
  eventKeyAction?: number;
}
interface VegaHandler {
  enable(component: unknown, callback: (component: unknown, e: VegaEvent) => void): void;
}

let handler: VegaHandler | undefined;
/** A held key repeats as more presses (action 0) every ~200 ms until its release (action 1). The first repeat is
 *  react-native-tvos' `long*` event, so remote.ts repeats arrows at its own rate, as on Android. */
export function listenRemote(send: (e: RawRemoteEvent) => void): void {
  let down: string | undefined;
  let long = false;
  handler = new (TVEventHandler as unknown as new () => VegaHandler)();
  handler.enable(undefined, (_c, e) => {
    // Back reaches BackHandler (ui.tsx).
    if (e.eventType === 'back') return;
    const name = NAMES[e.eventType] ?? e.eventType;
    if (e.eventKeyAction === 0 && down === name) {
      if (!long) send({ eventType: `long${name.charAt(0).toUpperCase()}${name.slice(1)}`, eventKeyAction: 0 });
      long = true;
      return;
    }
    down = e.eventKeyAction === 0 ? name : undefined;
    long = false;
    send({ eventType: name, eventKeyAction: e.eventKeyAction });
  });
}

export const exitApp: (() => void) | undefined = () => BackHandler.exitApp();

/** Vega sends keys to the app without a focused view. */
export function KeyCatcher(): null {
  return null;
}
