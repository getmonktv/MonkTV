// Which candidates Play may pick by itself and in what order, shared by the play walk and the Sources sheet so the
// sheet marks the one Play would open. Settings › Playback limits the automatic pick (ARVIO's lowest and highest
// quality, largest file) and hides candidates by pattern on this device (ARVIO's quality filters); a hand pick in the
// sheet ignores the limits.
import type { Format, Support } from '@monktv/player/types';
import type { Candidate } from '@monktv/sources';

/** A pattern (case-insensitive regular expression) that hides the candidates whose name or chips match it. */
export interface QualityFilter {
  id: string;
  name: string;
  pattern: string;
  on: boolean;
}

export interface PickPrefs {
  /** Lines: the automatic pick skips lower or unknown resolutions (0: any). */
  autoMinQuality: number;
  /** Lines: it skips higher or unknown ones (0: no limit). */
  autoMaxQuality: number;
  /** GB: it skips larger or unknown sizes (0: no limit). */
  autoMaxSizeGb: number;
  qualityFilters: QualityFilter[];
}

/** ARVIO's choices: Any or No limit, 720p, 1080p, 4K; sizes in GB. */
export const QUALITY_STEPS = [0, 720, 1080, 2160] as const;
export const SIZE_STEPS_GB = [0, 1, 2, 3, 5, 10, 15, 20, 30, 50] as const;

/** ARVIO's presets, the user's own next to them. */
export const FILTER_PRESETS: ReadonlyArray<Omit<QualityFilter, 'id' | 'on'>> = [
  {
    name: '1080p+',
    pattern: '(?:360|480|576|720)p|\\b(?:cam|hdcam|hdts|hdtc|telesync|telecine|screener|scr|sd)\\b',
  },
  {
    name: '1080p only',
    pattern:
      '2160|\\b4k\\b|\\buhd\\b|(?:360|480|576|720)p|\\b(?:cam|hdcam|hdts|hdtc|telesync|telecine|screener|scr|sd)\\b',
  },
  { name: '720p+', pattern: '(?:360|480|576)p|\\b(?:cam|hdcam|hdts|hdtc|telesync|telecine|screener|scr|sd)\\b' },
];

/** The pattern as a regular expression, or undefined when it is not one. */
export function patternOf(pattern: string): RegExp | undefined {
  if (!pattern.trim()) return undefined;
  try {
    return new RegExp(pattern.trim(), 'i');
  } catch {
    return undefined;
  }
}

/** Whether the filters that are on hide `c` (its name and its chips are matched). */
export function hiderOf(filters: readonly QualityFilter[]): (c: Candidate) => boolean {
  const res = filters
    .filter((f) => f.on)
    .map((f) => patternOf(f.pattern))
    .filter((r): r is RegExp => !!r);
  if (!res.length) return () => false;
  return (c) => {
    const text = `${c.label} ${(c.tags ?? []).join(' ')}`;
    return res.some((r) => r.test(text));
  };
}

/** Within the automatic pick's limits. An unknown resolution or size passes only where nothing limits it (ARVIO). */
export function withinLimits(c: Candidate, p: PickPrefs): boolean {
  const res = c.resolution ?? 0;
  if (p.autoMinQuality && res < p.autoMinQuality) return false;
  if (p.autoMaxQuality && (!res || res > p.autoMaxQuality)) return false;
  if (p.autoMaxSizeGb && (!c.sizeBytes || c.sizeBytes > p.autoMaxSizeGb * 1e9)) return false;
  return true;
}

/** The last candidate used for a title: its key, and its release family for the next episode. */
export type Pin = { sourceId: string; key?: string; group?: string };

/**
 * One source's candidates in the order Play tries them (the source gives them best first): the last used, then its
 * release family, then the rest; a format the device only may play (a TV's MKV) after the ones it plays, and one it
 * cannot play last.
 */
export function playOrder<C extends Candidate>(
  list: readonly C[],
  pin: Pin | undefined,
  support: (f: Format) => Support,
): C[] {
  const rank = (c: Candidate): number => {
    const s = c.format ? support(c.format) : 'maybe';
    return (
      (pin?.key && c.key === pin.key ? 0 : pin?.group && c.group === pin.group ? 3 : 6) +
      (s === 'maybe' ? 1 : s === 'no' ? 2 : 0)
    );
  };
  return (
    list
      .map((c, k) => ({ c, k }))
      // Chromium 68's sort is not stable: the index breaks ties.
      .sort((a, b) => rank(a.c) - rank(b.c) || a.k - b.k)
      .map((x) => x.c)
  );
}
