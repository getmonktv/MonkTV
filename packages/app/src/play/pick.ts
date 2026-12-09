// Which candidates Play may pick by itself and in what order, shared by the play walk and the Sources sheet so the
// sheet marks the one Play would open. Settings › Playback limits the automatic pick (lowest and highest quality,
// largest file) and hides candidates by pattern on this device (quality filters); a hand pick in the sheet ignores the
// limits.
import type { Format, Support } from '@monktv/player/types';
import type { Candidate } from '@monktv/sources';

/** A user-named pattern; while it is on, candidates whose name or chips match it are hidden on this device. */
export interface QualityFilter {
  id: string;
  name: string;
  pattern: string;
  on: boolean;
}

/** What Settings › Playback lets Play choose by itself. Every 0 means "no limit"; these names are stored settings. */
export interface PickPrefs {
  /** Lowest resolution, in lines. */
  autoMinQuality: number;
  /** Highest resolution, in lines. */
  autoMaxQuality: number;
  /** Largest file, in decimal gigabytes. */
  autoMaxSizeGb: number;
  qualityFilters: QualityFilter[];
}

/** The choices the quality sheets offer; 0 reads as "Any" for the lowest and "No limit" for the highest. */
export const QUALITY_STEPS = [0, 720, 1080, 2160] as const;
/** The choices the file size sheet offers; 0 reads as "No limit". */
export const SIZE_STEPS_GB = [0, 1, 2, 3, 5, 10, 15, 20, 30, 50] as const;

// Copies nobody wants to watch: camera and early-release rips, and standard definition. Whole words only, so a
// longer word that merely contains one of them stays.
const LOW_GRADE = String.raw`\b(?:cam|hdcam|hdts|hdtc|telesync|telecine|screener|scr|sd)\b`;

/**
 * Ready-made filters the Add filter dialog offers. The patterns are plain text the user can read and edit, and the
 * order matters: the Settings strings name the presets by index.
 */
export const FILTER_PRESETS: ReadonlyArray<Omit<QualityFilter, 'id' | 'on'>> = [
  { name: '1080p+', pattern: `(?:360|480|576|720)p|${LOW_GRADE}` },
  { name: '1080p only', pattern: String.raw`(?:360|480|576|720)p|2160|\b(?:4k|uhd)\b|${LOW_GRADE}` },
  { name: '720p+', pattern: `(?:360|480|576)p|${LOW_GRADE}` },
];

/**
 * The matcher for a pattern the user typed, or undefined when there is nothing usable to match with, so Settings can
 * refuse it before saving. Case is ignored; no global flag, so the same matcher can be tested again and again.
 */
export function patternOf(pattern: string): RegExp | undefined {
  const text = pattern.trim();
  if (!text) return undefined;
  try {
    return new RegExp(text, 'i');
  } catch {
    return undefined;
  }
}

/**
 * Whether a candidate is hidden by the filters switched on. The filters are compiled once here, since the walk and the
 * sheet test every candidate; a pattern that no longer compiles simply hides nothing. The text matched is the label
 * first, then the chips, so a pattern anchored at the start sees the start of the name.
 */
export function hiderOf(filters: readonly QualityFilter[]): (c: Candidate) => boolean {
  const matchers = filters.flatMap((f) => {
    const re = f.on ? patternOf(f.pattern) : undefined;
    return re ? [re] : [];
  });
  if (matchers.length === 0) return () => false;
  return (c) => {
    const text = `${c.label} ${(c.tags ?? []).join(' ')}`;
    return matchers.some((re) => re.test(text));
  };
}

/**
 * Whether Play may choose this candidate by itself. A limit that is set needs the value to be known, because an
 * unknown resolution or size could be exactly what the user wanted to avoid; with no limit, unknown is fine.
 */
export function withinLimits(c: Candidate, p: PickPrefs): boolean {
  const lines = c.resolution || 0;
  const bytes = c.sizeBytes || 0;
  if (p.autoMinQuality && !(lines && lines >= p.autoMinQuality)) return false;
  if (p.autoMaxQuality && !(lines && lines <= p.autoMaxQuality)) return false;
  if (p.autoMaxSizeGb && !(bytes && bytes <= p.autoMaxSizeGb * 1e9)) return false;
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
