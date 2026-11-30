// The native build's player: one for the app, over react-native-video's surface (PlayerLayer.native.tsx, mounted once
// outside the screens). Reconnects belong to the PlaybackController, as on the web: the library's retries are off.
import { caps } from '@tuo/player-core/caps/android';
import { createNativePlayer } from '@tuo/player-native';
import { streamConnections } from '#stream-connections';
import type { PlayerLike } from './controller';

let player: ReturnType<typeof createNativePlayer> | undefined;

/** The surface and the controller get the same one, whoever asks first. It opens nothing by itself. */
export function nativePlayer(muted: boolean): ReturnType<typeof createNativePlayer> {
  return player ?? (player = createNativePlayer({ caps, muted, autoplay: true, connections: streamConnections }));
}

export function createAppPlayer(o: { muted: boolean }): Promise<PlayerLike> { return Promise.resolve(nativePlayer(o.muted)); }
