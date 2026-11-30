// '#native-engine' of the Android builds: Media3 through react-native-video.
import { caps } from '@tuo/player-core/caps/android';
import { MEDIA3, type NativePlayerOptions } from '@tuo/player-native';
import { streamConnections } from '../modules/stream-connections';

export { NativeVideoSurface } from '@tuo/player-native/surface';
export const engine: Pick<NativePlayerOptions, 'caps' | 'runtime' | 'connections'> = { caps, runtime: MEDIA3, connections: streamConnections };
