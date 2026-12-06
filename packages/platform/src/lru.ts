// The one bounded cache: what the app keeps in memory is what it shows, plus a few recent things Back returns to.
import type { Lru, LruOptions } from './types';

/** A map that keeps its most recently used entries while their weight (1 each unless `weigh`) stays within `max`. The
 *  newest entry always stays, however heavy. `ttl`: older entries read as absent; a write sweeps them out. */
export function lru<K, V>(max: number, o: LruOptions<K, V> = {}): Lru<K, V> {
  const map = new Map<K, { v: V; w: number; until: number }>();
  let total = 0;
  const remove = (k: K): void => {
    const e = map.get(k);
    if (!e) return;
    map.delete(k);
    total -= e.w;
    if (o.drop) o.drop(k, e.v);
  };
  return {
    get(k) {
      const e = map.get(k);
      if (!e) return undefined;
      if (e.until < Date.now()) {
        remove(k);
        return undefined;
      }
      map.delete(k);
      map.set(k, e);
      return e.v;
    },
    set(k, v) {
      const now = Date.now();
      const old = map.get(k);
      if (old) {
        map.delete(k);
        total -= old.w;
      }
      if (o.ttl) map.forEach((e, key) => e.until < now && remove(key));
      const w = o.weigh ? o.weigh(v) : 1;
      map.set(k, { v, w, until: o.ttl ? now + o.ttl : Infinity });
      total += w;
      while (total > max && map.size > 1) remove(map.keys().next().value as K);
    },
    delete: remove,
    clear() {
      map.forEach((_e, k) => remove(k));
    },
    get size() {
      return map.size;
    },
  };
}
