// '#native-engine' of the Android builds: Media3 through react-native-video.
import { caps } from '@monktv/player-core/caps/android';
import { MEDIA3, type NativePlayerOptions } from '@monktv/player-native';
import { streamConnections } from '../modules/stream-connections';

export { NativeVideoSurface } from '@monktv/player-native/surface';
export const engine: Pick<NativePlayerOptions, 'caps' | 'runtime' | 'connections'> = { caps, runtime: MEDIA3, connections: streamConnections };
