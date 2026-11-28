// Time formatting with one cached Intl.DateTimeFormat (DESIGN §2.5, §5.17), shared by Live, Player and Guide.
let timeFmt: Intl.DateTimeFormat | undefined;
/** HH:MM in the device locale. */
export function fmtTime(epochSec: number): string {
  timeFmt ??= new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  return timeFmt.format(new Date(epochSec * 1000));
}

let dayFmt: Intl.DateTimeFormat | undefined;
/** Short weekday + day ("Mon 24"). */
export function fmtDay(epochSec: number): string {
  dayFmt ??= new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });
  return dayFmt.format(new Date(epochSec * 1000));
}
