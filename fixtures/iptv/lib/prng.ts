// Seeded PRNG helpers. mulberry32 is the stream generator; `mix` derives an independent seed per
// (seed, salt, index) so any row can be generated on its own, in any order, without state.

/** mulberry32: returns a function yielding floats in [0, 1). */
export function mulberry32(a: number) {
  a >>>= 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 32-bit finalizer (murmur3 fmix32) over seed, salt and index. */
export function mix(seed: number, salt: number, i: number) {
  let h = (seed ^ Math.imul(salt, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** A small random toolkit bound to one row. */
export function rng(seed: number, salt: number, i: number) {
  const r = mulberry32(mix(seed, salt, i));
  return {
    f: r,
    int: (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1)),
    /** One item of a non-empty list. */
    pick: <T>(arr: readonly T[]) => arr[Math.floor(r() * arr.length)]!,
    chance: (p: number) => r() < p,
  };
}

/** Salts per entity kind (any distinct constants). */
export const SALT = {
  liveCat: 11,
  live: 12,
  vodCat: 21,
  vod: 22,
  vodWork: 23,
  seriesCat: 31,
  series: 32,
  episode: 33,
  epg: 41,
  prog: 42,
  stalker: 51,
  meta: 61,
  layout: 71,
};

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
/** Deterministic token of `n` base36 chars from a uint32 seed. */
export function token(h: number, n: number) {
  const r = mulberry32(h);
  let s = '';
  for (let k = 0; k < n; k++) s += B36[Math.floor(r() * 36)];
  return s;
}
