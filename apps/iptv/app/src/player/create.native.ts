// The native build's player: one for the app, over react-native-video's surface (PlayerLayer.native.tsx, mounted once
// outside the screens). Reconnects belong to the PlaybackController, as on the web: the library's retries are off.
import { createNativePlayer } from '@monktv/player-native';
import { engine } from '#native-engine';
import type { PlayerLike } from './controller';

let player: ReturnType<typeof createNativePlayer> | undefined;

/** The surface and the controller get the same one, whoever asks first. It opens nothing by itself. */
export function nativePlayer(muted: boolean): ReturnType<typeof createNativePlayer> {
  return player ?? (player = createNativePlayer({ ...engine, muted, autoplay: true }));
}

export function createAppPlayer(o: { muted: boolean }): Promise<PlayerLike> { return Promise.resolve(nativePlayer(o.muted)); }
