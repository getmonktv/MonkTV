// Reading untrusted JSON: only own, known fields are read and copied, so nothing in an answer reaches a prototype.
export type Json = Readonly<Record<string, unknown>>;

const own = Object.prototype.hasOwnProperty;

export const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
/** An own field, never an inherited one; undefined for null. */
export function field(o: Json, name: string): unknown {
  const v = own.call(o, name) ? o[name] : undefined;
  return v === null ? undefined : v;
}
/** A non-blank string, cut to `max` characters. */
export function text(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s ? s.slice(0, max) : undefined;
}
/** The non-empty strings of an array; undefined when it is not an array. Never cut: a part of an id is another id. */
export function strings(v: unknown, maxItems: number, maxLength = 256): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= maxLength).slice(0, maxItems);
}
/** An id as it is, or undefined when it is empty or too long. */
export const idText = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= 512 ? v : undefined);
export const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
/** An http(s) URL of at most 8192 characters, without control characters and backslashes (URL parsers disagree on them). */
export function httpUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s.length <= 8192 && /^https?:\/\/[^/?#]/i.test(s) && !/[\u0000-\u001f\u007f\\]/.test(s) ? s : undefined;
}
