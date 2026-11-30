import { lib } from '../../tsdown.base.ts';
// Two entries: '.' imports neither React nor react-native-video (it runs in Node); './surface' is the only one that does.
export default lib({ index: 'src/index.ts', surface: 'src/surface.ts' });
