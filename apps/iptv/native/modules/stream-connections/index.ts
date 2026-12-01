// The network requests of react-native-video's sources (Kotlin: android/). Android only.
import { requireNativeModule } from 'expo';
import type { StreamConnections } from '@monktv/player-native';

const native = requireNativeModule<{ allow(): void; close(): void; closed(): Promise<boolean> }>('StreamConnections');

export const streamConnections: StreamConnections = {
  allow: () => native.allow(),
  // Closed before this returns, so an allow() after it is never undone; only the end of the requests is awaited.
  close: async () => { native.close(); return native.closed(); },
};
