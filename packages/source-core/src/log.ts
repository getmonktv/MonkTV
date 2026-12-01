// Redacting logger (DESIGN §2.3 SourceContext.log): every argument goes through player-core redactUrl (sensitive query
// values) and a literal '***' mask of every current secret value (raw and percent-encoded), so a password in a path
// segment (Xtream /live/U/P/ID) never reaches the sink.
import { redactHeaders, redactUrl } from '@monktv/player-core';
import type { Logger } from './types';

const URL_IN_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)]+/gi;
const HEADER_KEYS = /^(headers|requestHeaders|licenseHeaders)$/;

/** Masks every occurrence of each secret (longest first, plus its encodeURIComponent form) with '***'. */
export function maskSecrets(s: string, secrets: readonly string[]): string {
  let out = s;
  for (const sec of secrets) {
    if (!sec) continue;
    if (out.indexOf(sec) >= 0) out = out.split(sec).join('***');
    const enc = encodeURIComponent(sec);
    if (enc !== sec && out.indexOf(enc) >= 0) out = out.split(enc).join('***');
  }
  return out;
}

function prepareSecrets(list: readonly string[]): string[] {
  return list.filter((s) => typeof s === 'string' && s.length > 0).sort((a, b) => b.length - a.length);
}

function redactString(s: string, secrets: readonly string[]): string {
  return maskSecrets(s.replace(URL_IN_TEXT, (m) => redactUrl(m)), secrets);
}

function redactValue(v: unknown, secrets: readonly string[], depth: number, seen: Set<object>): unknown {
  if (typeof v === 'string') return redactString(v, secrets);
  if (v === null || typeof v !== 'object') return v;
  if (depth > 6 || seen.has(v)) return '[…]';
  seen.add(v);
  if (v instanceof Error) {
    return Object.assign(redactValue(Object.assign({}, v), secrets, depth + 1, seen) as object, { name: v.name, message: redactString(v.message, secrets) });
  }
  if (Array.isArray(v)) return v.map((x) => redactValue(x, secrets, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) {
    const x = (v as Record<string, unknown>)[k];
    if (HEADER_KEYS.test(k) && x && typeof x === 'object') out[k] = redactHeaders(x as Record<string, string>);
    else out[k] = redactValue(x, secrets, depth + 1, seen);
  }
  return out;
}

/** Redacts one value the way the logger does (exported for the conformance kit and tests). */
export function redactForLog(v: unknown, secretValues: readonly string[]): unknown {
  return redactValue(v, prepareSecrets(secretValues), 0, new Set());
}

export function createRedactingLogger(sink: Logger, secretValues: () => readonly string[]): Logger {
  const wrap = (level: keyof Logger) => (...args: unknown[]): void => {
    const secrets = prepareSecrets(secretValues());
    const seen = new Set<object>();
    sink[level](...args.map((a) => redactValue(a, secrets, 0, seen)));
  };
  return { debug: wrap('debug'), info: wrap('info'), warn: wrap('warn'), error: wrap('error') };
}
