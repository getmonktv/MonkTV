import { lib } from '../../tsdown.base.ts';
const entries = [
  'engines/html-video', 'engines/hlsjs', 'engines/shaka', 'engines/mpegts',
  'presets/web', 'presets/tizen', 'presets/webos',
];
export default lib({ index: 'src/index.ts', ...Object.fromEntries(entries.map((e) => [e, `src/${e}.ts`])) }, 'browser');
