import Video from 'react-native-video';
import { createSurface } from './create-surface';

export const NativeVideoSurface = createSurface(Video);
export type { NativeVideoSurfaceProps } from './create-surface';
