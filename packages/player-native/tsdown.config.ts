import { lib } from '../../tsdown.base.ts';
// '.' imports neither React nor react-native-video (it runs in Node). './create-surface' has React only, for a build with
// its own video component (iPhone); './surface' is the one over react-native-video.
export default lib({ index: 'src/index.ts', surface: 'src/surface.ts', 'create-surface': 'src/create-surface.ts' });
