// Europe/Rome wall-clock helpers implemented from the EU rule (last Sunday of March / October, 01:00 UTC),
// so output never depends on the host's ICU data or time zone.

/** Default fixture anchor: 2026-11-28 12:00 UTC (winter time, +0100). */
export const ANCHOR = Date.UTC(2026, 10, 28, 12, 0, 0) / 1000;

const cache = new Map<number, [number, number]>();
function lastSundayUtc(year: number, month: number) {
  const d = new Date(Date.UTC(year, month + 1, 0, 1, 0, 0)); // last day of month, 01:00 UTC
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.getTime() / 1000;
}
function dstRange(year: number) {
  let r = cache.get(year);
  if (!r) {
    r = [lastSundayUtc(year, 2), lastSundayUtc(year, 9)];
    cache.set(year, r);
  }
  return r;
}

/** Offset of Europe/Rome from UTC in minutes (60 or 120) at epoch seconds `t`. */
export function romeOffsetMin(t: number) {
  const year = new Date(t * 1000).getUTCFullYear();
  const [a, b] = dstRange(year);
  return t >= a && t < b ? 120 : 60;
}

const p2 = (n: number) => (n < 10 ? '0' : '') + n;
function parts(t: number) {
  const off = romeOffsetMin(t);
  const d = new Date((t + off * 60) * 1000);
  return {
    off,
    Y: d.getUTCFullYear(),
    M: p2(d.getUTCMonth() + 1),
    D: p2(d.getUTCDate()),
    h: p2(d.getUTCHours()),
    m: p2(d.getUTCMinutes()),
    s: p2(d.getUTCSeconds()),
  };
}

/** XMLTV time 'YYYYMMDDhhmmss +0100' in Europe/Rome. */
export function xmltvTime(t: number) {
  const x = parts(t);
  return `${x.Y}${x.M}${x.D}${x.h}${x.m}${x.s} +0${x.off / 60}00`;
}

/** Server-local 'YYYY-MM-DD HH:MM:SS' (Europe/Rome, no offset), as Xtream panels print it. */
export function localString(t: number) {
  const x = parts(t);
  return `${x.Y}-${x.M}-${x.D} ${x.h}:${x.m}:${x.s}`;
}

/** 'YYYY-MM-DD' in UTC. */
export function isoDate(t: number) {
  const d = new Date(t * 1000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}
