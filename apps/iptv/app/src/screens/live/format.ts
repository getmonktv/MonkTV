// Time formatting with cached Intl.DateTimeFormat (DESIGN §2.5, §5.17), shared by Live, Player, Guide and the menu clock.
// Italian always uses the 24-hour clock; English follows the device.
let tag: string | undefined;
let timeFmt: Intl.DateTimeFormat | undefined;
let dayFmt: Intl.DateTimeFormat | undefined;
/** The app language (the shell sets it before the screens render). */
export function setTimeLocale(locale: 'it' | 'en'): void {
  const next = locale === 'it' ? 'it-IT' : undefined;
  if (next === tag) return;
  tag = next;
  timeFmt = dayFmt = undefined;
}
/** HH:MM */
export function fmtTime(epochSec: number): string {
  timeFmt ??= new Intl.DateTimeFormat(tag, tag ? { hour: '2-digit', minute: '2-digit', hour12: false } : { hour: '2-digit', minute: '2-digit' });
  return timeFmt.format(new Date(epochSec * 1000));
}
/** Short weekday + day ("Mon 24"). */
export function fmtDay(epochSec: number): string {
  dayFmt ??= new Intl.DateTimeFormat(tag, { weekday: 'short', day: 'numeric' });
  return dayFmt.format(new Date(epochSec * 1000));
}
