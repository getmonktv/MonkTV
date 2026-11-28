// XMLTV time 'YYYYMMDDhhmmss +hhmm' → UTC epoch seconds, without Date or the host time zone.
// Accepts 8/10/12/14 digits, an optional offset '+hhmm' / '-hhmm' / '+hh:mm' / 'Z'. No offset means UTC (XMLTV DTD).

/** Days since 1970-01-01 of a proleptic Gregorian date (H. Hinnant's days_from_civil). */
function days(y: number, m: number, d: number): number {
  if (m <= 2) y--;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}

/** UTC epoch seconds, or NaN when `s` is not an XMLTV time. */
export function parseXmltvTime(s: string | undefined): number {
  if (!s) return NaN;
  const n = s.length;
  let i = 0;
  while (i < n && s.charCodeAt(i) === 32) i++;
  const b = i;
  while (i < n && i - b < 14) { const c = s.charCodeAt(i); if (c < 48 || c > 57) break; i++; }
  const nd = i - b;
  if (nd < 8 || nd & 1) return NaN;
  const num = (k: number, len: number): number => {
    let v = 0;
    for (let j = 0; j < len; j++) v = v * 10 + s.charCodeAt(b + k + j) - 48;
    return v;
  };
  const Y = num(0, 4), M = num(4, 2), D = num(6, 2);
  const h = nd >= 10 ? num(8, 2) : 0, mi = nd >= 12 ? num(10, 2) : 0, se = nd >= 14 ? num(12, 2) : 0;
  if (M < 1 || M > 12 || D < 1 || D > 31 || h > 24 || mi > 59 || se > 60) return NaN;
  while (i < n && s.charCodeAt(i) === 32) i++;
  let off = 0;
  const sign = s.charCodeAt(i);
  if (sign === 43 || sign === 45) {
    const t = s.slice(i + 1).replace(':', '');
    if (!/^\d{4}/.test(t)) return NaN;
    off = (Number(t.slice(0, 2)) * 60 + Number(t.slice(2, 4))) * (sign === 45 ? -1 : 1);
  }
  return days(Y, M, D) * 86400 + h * 3600 + mi * 60 + se - off * 60;
}
