// Server-local time (DESIGN §2.6 "Time"): IANA zone via Intl.DateTimeFormat when the runtime accepts it (checked once
// per zone with try/catch, the formatter cached per zone), else the fixed offset from timestamp_now vs time_now.

export interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; second: number }

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(tz: string): Intl.DateTimeFormat | null {
  let f = formatters.get(tz);
  if (f !== undefined) return f;
  try {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    // Some runtimes accept the option bag but lack formatToParts (Chrome 57+ has it).
    if (typeof f.formatToParts !== 'function') f = null;
  } catch (_e) {
    f = null;
  }
  formatters.set(tz, f);
  return f;
}

/** True when the runtime can convert to this IANA zone (cached). */
export function supportsTimeZone(tz: string): boolean {
  return !!formatterFor(tz);
}

/** Wall-clock parts in the server's zone (`tz`), or at the fixed `offsetMin` when the zone is missing/unsupported. */
export function serverLocalParts(epochSec: number, o: { tz?: string | undefined; offsetMin: number }): LocalParts {
  const f = o.tz ? formatterFor(o.tz) : null;
  if (f) {
    const p: Record<string, number> = {};
    for (const part of f.formatToParts(new Date(epochSec * 1000))) {
      if (part.type !== 'literal') p[part.type] = Number(part.value);
    }
    // hour12:false renders midnight as "24" on some engines (no hourCycle before Chrome 73).
    const hour = p.hour === 24 ? 0 : (p.hour ?? 0);
    return { year: p.year ?? 0, month: p.month ?? 0, day: p.day ?? 0, hour, minute: p.minute ?? 0, second: p.second ?? 0 };
  }
  const d = new Date((epochSec + o.offsetMin * 60) * 1000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() };
}

/** Device clock skew: server epoch − device clock, in ms (apply to now-lines, progress and the catch-up window). */
export function clockSkewMs(serverEpochSec: number, nowMs: number): number {
  return serverEpochSec * 1000 - nowMs;
}

const pad = (n: number, w = 2): string => { let s = String(n); while (s.length < w) s = `0${s}`; return s; };

/** Xtream timeshift start: 'YYYY-MM-DD:HH-MM'. */
export function formatTimeshiftStart(p: LocalParts): string {
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}:${pad(p.hour)}-${pad(p.minute)}`;
}

/**
 * Fixed server offset from player_api `server_info`: `time_now` ('YYYY-MM-DD HH:MM:SS', server-local) vs
 * `timestamp_now` (epoch s), rounded to 15 min. Returns undefined for an unparsable time_now.
 */
export function serverOffsetMin(timeNow: string, timestampNow: number): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(timeNow.trim());
  if (!m || !isFinite(timestampNow)) return undefined;
  const localAsUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)) / 1000;
  return Math.round((localAsUtc - timestampNow) / 900) * 15;
}
