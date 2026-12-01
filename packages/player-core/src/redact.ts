const SENSITIVE_PARAM = /token|key|sig|signature|auth|session|password|pass|user/i;
/** Stalker portals: exact names, because `mac` and `login` are also parts of harmless ones (machine, loginless). */
const SENSITIVE_EXACT = /^(mac|login|password|play_token)$/i;

export function redactUrl(url: string): string {
  const q = url.indexOf('?');
  if (q < 0) return url;
  const hashAt = url.indexOf('#', q);
  const query = url.slice(q + 1, hashAt < 0 ? undefined : hashAt);
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  const parts = query.split('&').map((p) => {
    const eq = p.indexOf('=');
    const name = eq < 0 ? p : p.slice(0, eq);
    let decoded = name;
    try { decoded = decodeURIComponent(name); } catch { /* keep raw */ }
    return (SENSITIVE_PARAM.test(decoded) || SENSITIVE_EXACT.test(decoded)) && eq >= 0 ? `${name}=***` : p;
  });
  return `${url.slice(0, q)}?${parts.join('&')}${hash}`;
}

export function redactHeaders(h: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!h) return h;
  const out: Record<string, string> = {};
  for (const k of Object.keys(h)) out[k] = '***';
  return out;
}

const HEADER_KEYS = /^(headers|licenseHeaders|requestHeaders)$/;
const URL_KEYS = /url$|uri$|^src$|^finalUrl$/i;

/** Deep copy with headers masked and sensitive query params masked in any string that looks like a URL. */
export function redact<T>(value: T, depth = 0): T {
  if (depth > 8 || value == null) return value;
  if (typeof value === 'string') return (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? redactUrl(value) : value) as T;
  if (typeof value === 'function') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (HEADER_KEYS.test(k) && v && typeof v === 'object') out[k] = redactHeaders(v as Record<string, string>);
      else if (URL_KEYS.test(k) && typeof v === 'string') out[k] = redactUrl(v);
      else if (typeof v === 'string' && /https?:\/\/\S+\?/.test(v)) out[k] = v.replace(/https?:\/\/[^\s"')]+/g, (m) => redactUrl(m));
      else out[k] = redact(v, depth + 1);
    }
    return out as T;
  }
  return value;
}
