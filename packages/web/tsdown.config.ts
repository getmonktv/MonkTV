import { lib } from '../../tsdown.base.ts';
const entries = [
  'engines/html-video', 'engines/hlsjs', 'engines/hlsjs-light', 'engines/shaka', 'engines/shaka-dash', 'engines/mpegts',
  'presets/web', 'presets/tizen', 'presets/webos',
  'features/fullscreen', 'features/media-session', 'features/pip', 'features/airplay',
];
export default lib({ index: 'src/index.ts', probe: 'src/probe.ts', ...Object.fromEntries(entries.map((e) => [e, `src/${e}.ts`])) }, 'browser');
