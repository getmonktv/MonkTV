// A value built once per section, when it is first needed. Every commit makes a new SectionView object (its `rev` never
// changes), so the object is the key.
import type { SectionView } from '../contracts';

/** `build` must not return undefined. */
export function perSection<T>(build: (s: SectionView) => T): (s: SectionView) => T {
  const cache = new WeakMap<SectionView, T>();
  return (s) => {
    let v = cache.get(s);
    if (v === undefined) { v = build(s); cache.set(s, v); }
    return v;
  };
}
