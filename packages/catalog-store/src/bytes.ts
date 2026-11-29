// Byte-level helpers: growable typed arrays, UTF-8 string blobs, JSON <-> ArrayBuffer. No host globals at import time
// besides TextDecoder (created lazily). TextEncoder#encodeInto (Chrome 74) is avoided: the encoder is a plain loop.

type NumArray = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float64Array;
type NumCtor<T extends NumArray> = { new (n: number): T; BYTES_PER_ELEMENT: number };

/** Append-only typed array that doubles its capacity. */
export class Grow<T extends NumArray> {
  a: T;
  n = 0;
  /** Whether pushOpt got a value (even 0): an optional column with none is not stored. */
  used = false;
  constructor(private readonly C: NumCtor<T>, cap = 1024) { this.a = new C(cap); }
  push(v: number): void {
    if (this.n === this.a.length) this.reserve(this.n + 1);
    this.a[this.n++] = v;
  }
  pushOpt(v: number | undefined): void {
    if (v !== undefined) this.used = true;
    this.push(v ?? 0);
  }
  reserve(min: number): void {
    if (min <= this.a.length) return;
    let cap = this.a.length * 2 || 16;
    while (cap < min) cap *= 2;
    const b = new this.C(cap);
    b.set(this.a.subarray(0, this.n) as never);
    this.a = b;
  }
  /** Exact-length copy of the content. */
  done(): T { return this.a.slice(0, this.n) as T; }
}

/** Strings to dense ids, in order of first use. */
export class Interner {
  private readonly map = new Map<string, number>();
  constructor(readonly list: string[] = []) { list.forEach((s, i) => this.map.set(s, i)); }
  id(s: string): number {
    let i = this.map.get(s);
    if (i === undefined) { i = this.list.push(s) - 1; this.map.set(s, i); }
    return i;
  }
}

/** UTF-8 string blob: bytes + Uint32 offsets (count + 1 entries). */
export class BlobBuilder {
  readonly bytes = new Grow(Uint8Array, 1 << 16);
  readonly off = new Grow(Uint32Array, 1024);
  constructor() { this.off.push(0); }
  get count(): number { return this.off.n - 1; }
  add(s: string): number {
    const b = this.bytes;
    b.reserve(b.n + s.length * 3);
    b.n = utf8Encode(s, b.a, b.n);
    this.off.push(b.n);
    return this.off.n - 2;
  }
}

/** Writes the UTF-8 encoding of `s` into `out` at `at` (capacity must be ≥ 3 × s.length); returns the new end. */
export function utf8Encode(s: string, out: Uint8Array, at: number): number {
  let p = at;
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) { out[p++] = c; continue; }
    if (c < 0x800) { out[p++] = 0xc0 | (c >> 6); out[p++] = 0x80 | (c & 63); continue; }
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++;
        out[p++] = 0xf0 | (c >> 18); out[p++] = 0x80 | ((c >> 12) & 63); out[p++] = 0x80 | ((c >> 6) & 63); out[p++] = 0x80 | (c & 63);
        continue;
      }
    }
    out[p++] = 0xe0 | (c >> 12); out[p++] = 0x80 | ((c >> 6) & 63); out[p++] = 0x80 | (c & 63);
  }
  return p;
}

let dec: { decode(u: Uint8Array): string } | undefined;
/** Decodes bytes [from, to) of `u8`; ASCII runs avoid TextDecoder (cheaper for short cells). */
export function utf8Slice(u8: Uint8Array, from: number, to: number): string {
  let ascii = true;
  for (let i = from; i < to; i++) if (u8[i]! > 0x7f) { ascii = false; break; }
  if (ascii) {
    if (to - from < 4096) return String.fromCharCode.apply(null, u8.subarray(from, to) as unknown as number[]);
  }
  if (!dec) dec = new TextDecoder();
  return dec.decode(u8.subarray(from, to));
}

export function utf8Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length * 3);
  return out.slice(0, utf8Encode(s, out, 0));
}

export function jsonToBuf(v: unknown): ArrayBuffer {
  return utf8Bytes(JSON.stringify(v)).buffer as ArrayBuffer;
}
export function bufToJson<T>(b: ArrayBuffer): T {
  const u = new Uint8Array(b);
  return JSON.parse(utf8Slice(u, 0, u.length)) as T;
}

/** Concatenates buffers; a single buffer is returned as is (no copy). */
export function concat(parts: readonly ArrayBuffer[]): ArrayBuffer {
  if (parts.length === 1) return parts[0]!;
  let n = 0;
  for (const p of parts) n += p.byteLength;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(new Uint8Array(p), o); o += p.byteLength; }
  return out.buffer;
}

/** Own ArrayBuffer of exactly this view's bytes (a copy only when the view does not span its whole buffer). */
export function ownBuf(v: ArrayBufferView): ArrayBuffer {
  if (v.byteOffset === 0 && v.byteLength === v.buffer.byteLength) return v.buffer as ArrayBuffer;
  return (v.buffer as ArrayBuffer).slice(v.byteOffset, v.byteOffset + v.byteLength);
}

// FNV-1a 32-bit over UTF-16 code units and numbers: an internal change detector (never persisted across formats).
export const FNV0 = 0x811c9dc5;
export function hStr(h: number, s: string | undefined): number {
  if (s === undefined) return Math.imul(h ^ 0xff, 0x01000193);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return Math.imul(h ^ 0xfe, 0x01000193);
}
export function hNum(h: number, n: number | undefined): number {
  if (n === undefined) return Math.imul(h ^ 0xfd, 0x01000193);
  // Integers mix their two 16-bit halves (plus the high word for large values); others go through their string form.
  if (n === (n | 0)) {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193);
    return Math.imul(h ^ ((n >>> 16) & 0xffff), 0x01000193);
  }
  return hStr(h, String(n));
}
