// List-probe knobs (DESIGN §5.5, §6): the virtualized-list choices the perf harness measures against each other. The
// defaults are the shipped choice; the web/TV entry overrides them once at start from `?listprobe=` (perf harness only),
// before the first render. No imports: the entry chunk carries this module, the lazy grid screens read it.
//   liveData    'array' | 'typed'    Live list `data`: an Array.from copy or the Uint32Array view itself
//   gridData    'array' | 'typed'    grid `data` (row start offsets): an Array copy or a Uint32Array
//   recycle     0 | 1                Legend List `recycleItems` on the Live list and the grid
//   swap        'remount' | 'data'   category swap as a keyed remount of the list or as a `data` change
export interface ListProbeOptions {
  liveData: 'array' | 'typed';
  gridData: 'array' | 'typed';
  recycle: boolean;
  swap: 'remount' | 'data';
}

export const LIST_PROBE: ListProbeOptions = { liveData: 'typed', gridData: 'typed', recycle: false, swap: 'remount' };

/** Applies `liveData:typed;recycle:1;…` (the `listprobe` query value); unknown keys and values are ignored. */
export function applyListProbe(spec: string | undefined): void {
  if (!spec) return;
  for (const part of spec.split(/[;,]/)) {
    const [k, v] = part.split(':');
    if ((k === 'liveData' || k === 'gridData') && (v === 'array' || v === 'typed')) LIST_PROBE[k] = v;
    else if (k === 'recycle' && (v === '0' || v === '1')) LIST_PROBE.recycle = v === '1';
    else if (k === 'swap' && (v === 'remount' || v === 'data')) LIST_PROBE.swap = v;
  }
}
