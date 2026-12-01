// '#native-engine' of the iPhone build: mpv (modules/mpv-player). react-native-video is not in it (react-native.config.js).
import { caps } from '@monktv/player-core/caps/ios';
import { MPV, type NativePlayerOptions } from '@monktv/player-native';
import { createSurface } from '@monktv/player-native/create-surface';
import { MpvVideo, mpvConnections } from '../modules/mpv-player/MpvVideo';

// It has what createSurface() uses of react-native-video's component, not all of its props.
export const NativeVideoSurface = createSurface(MpvVideo as unknown as Parameters<typeof createSurface>[0]);
export const engine: Pick<NativePlayerOptions, 'caps' | 'runtime' | 'connections'> = { caps, runtime: MPV, connections: mpvConnections };
