// kv values of ./sqlite, where IndexedDB has the structured clone: JSON text, plus one blob with the numbers of every
// Uint32Array. Exactly what the store and the app keep in kv: JSON values (caches, user record, EPG texts, app records),
// `undefined` fields, Uint32Array (EPG) and every number. Anything else is refused: JSON would lose it silently.
//
// What JSON cannot hold is an object with the key `$`: { $: 'undefined' | 'NaN' | '-0' | … }, { $: 'u32', at, n } (elements
// of the blob), and { $: 'obj', e: [key, value, …] } for an object with such a field, or with a `$` of its own.
import { ownBuf } from './bytes';
import { StoreError } from './types';

const bad = (what: string): StoreError => new StoreError('STORAGE_FAILED', `a kv value cannot hold ${what}`);

export function encodeValue(value: unknown): { json: string; bin: Uint8Array | null } {
  const arrays: Uint32Array[] = [];
  let total = 0;
  const parents = new Set<object>();

  /** Returns `v` itself when JSON holds all of it: long lists of texts are not copied. */
  function pack(v: unknown): unknown {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return isFinite(v) && !Object.is(v, -0) ? v : { $: Object.is(v, -0) ? '-0' : String(v) };
    if (v === undefined) return { $: 'undefined' };
    if (typeof v !== 'object') throw bad(`a ${typeof v}`);
    if (v instanceof Uint32Array) {
      const ref = { $: 'u32', at: total, n: v.length };
      arrays.push(v);
      total += v.length;
      return ref;
    }
    if (parents.has(v)) throw bad('a cycle');
    parents.add(v);
    const out = Array.isArray(v) ? packList(v) : packObject(v as Record<string, unknown>);
    parents.delete(v);
    return out;
  }
  function packList(v: readonly unknown[]): unknown {
    if (Object.keys(v).length !== v.length) throw bad('a list with holes or fields');
    let out: unknown[] | undefined;
    for (let i = 0; i < v.length; i++) {
      const p = pack(v[i]);
      if (p !== v[i]) (out = out ?? v.slice())[i] = p;
    }
    return out ?? v;
  }
  function packObject(v: Record<string, unknown>): unknown {
    const proto = Object.getPrototypeOf(v) as object | null;
    if (proto !== null && Object.getPrototypeOf(proto) !== null) throw bad('an object of a class');
    const entries: unknown[] = [];
    let plain = true;
    for (const k of Object.keys(v)) {
      const p = pack(v[k]);
      if (p !== v[k] || k === '$') plain = false;
      entries.push(k, p);
    }
    return plain ? v : { $: 'obj', e: entries };
  }

  const json = JSON.stringify(pack(value));
  if (!total) return { json, bin: null };
  const all = new Uint32Array(total);
  let at = 0;
  for (const a of arrays) { all.set(a, at); at += a.length; }
  return { json, bin: new Uint8Array(all.buffer) };
}

export function decodeValue(json: string, bin: Uint8Array | null): unknown {
  function unpack(v: unknown): unknown {
    if (typeof v !== 'object' || v === null) return v;
    const o = v as Record<string, unknown>;
    switch (o.$) {
      case undefined:
        for (const k of Object.keys(o)) { const x = unpack(o[k]); if (x !== o[k]) o[k] = x; }
        return o;
      case 'undefined': return undefined;
      case 'u32': {
        const from = (o.at as number) * 4, to = from + (o.n as number) * 4;
        if (to > (bin ? bin.length : 0)) throw new StoreError('STORAGE_FAILED', 'damaged kv value');
        return bin ? new Uint32Array(ownBuf(bin.subarray(from, to))) : new Uint32Array(0);
      }
      case 'obj': {
        const out = {}, e = o.e as unknown[];
        // Not `out[key] =`: for the key `__proto__` that sets the prototype.
        for (let i = 0; i < e.length; i += 2) {
          Object.defineProperty(out, e[i] as string, { value: unpack(e[i + 1]), writable: true, enumerable: true, configurable: true });
        }
        return out;
      }
      default: return Number(o.$); // 'NaN', 'Infinity', '-Infinity', '-0'
    }
  }
  return unpack(JSON.parse(json));
}
