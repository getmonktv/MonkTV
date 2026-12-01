import { lib } from '../../tsdown.base.ts';
// jassub is a regular dependency loaded with import(); its worker and WASM files are never inlined.
export default lib({ index: 'src/index.ts' }, 'browser');
