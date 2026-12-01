// Settings logic without React: error keys for the add-source form, the language choices and the sync line.
import type { Account, SourceErrorReason, SourceInput } from '@monktv/sources';
import type { Settings } from '../../state/settings';

export type AddErrorKey = SourceErrorReason | 'empty' | 'missing' | 'other';
/** Sign-in fields; 'playlist' is a question, not a field. */
export type Need = 'user' | 'pass' | 'mac';

/** The message key for what addSource threw. */
export function addErrorKey(e: unknown): AddErrorKey {
  const reason = e && typeof e === 'object' ? (e as { reason?: unknown }).reason : undefined;
  switch (reason) {
    case 'auth':
    case 'expired':
    case 'unreachable':
    case 'not-a-source':
    case 'blocked-here':
    case 'app-only':
    case 'no-streams':
      return reason;
    default:
      return 'other';
  }
}

export interface AddForm {
  url: string;
  user: string;
  pass: string;
  mac: string;
  epg: string;
}

/** The input for addSource, or what is still missing. Only the fields the source asked for are sent; `playlist` is the
 *  user's answer to "is this a playlist?". */
export function addInput(f: AddForm, needs: readonly Need[], playlist?: boolean): SourceInput | AddErrorKey {
  const url = f.url.trim();
  if (!url) return 'empty';
  const input: SourceInput = { url };
  const epg = f.epg.trim();
  if (epg) input.epg = epg;
  if (playlist !== undefined) input.playlist = playlist;
  for (const n of needs) {
    const v = n === 'pass' ? f.pass : f[n].trim();
    if (!v) return 'missing';
    input[n] = v;
  }
  return input;
}

/** Languages offered for audio and subtitles (BCP 47 primary tags). */
export const MEDIA_LANGS = ['en', 'it', 'es', 'fr', 'de', 'pt'] as const;
export type MediaLang = (typeof MEDIA_LANGS)[number];

/** '' is the device language. */
export const audioChoice = (s: Pick<Settings, 'audioLanguages'>): string => s.audioLanguages[0] ?? '';
export const audioPatch = (v: string): Pick<Settings, 'audioLanguages'> => ({ audioLanguages: v ? [v] : [] });

/** 'off' or a language. */
export const textChoice = (s: Pick<Settings, 'textLanguages'>): string =>
  s.textLanguages === 'off' ? 'off' : (s.textLanguages[0] ?? 'off');
export const textPatch = (v: string): Pick<Settings, 'textLanguages'> => ({ textLanguages: v === 'off' ? 'off' : [v] });

/** A choice list that also shows a saved value we do not offer (set elsewhere). */
export function withCurrent(options: readonly string[], current: string): string[] {
  return options.indexOf(current) >= 0 ? options.slice() : options.concat([current]);
}

/** The account line of a source row: its end date, when it has passed, and the streams it allows. */
export function accountLine(
  a: Account | undefined,
  now: number,
): { expires?: number; expired: boolean; connections?: number } | undefined {
  if (!a || (!a.expires && !a.connections)) return undefined;
  return {
    ...(a.expires ? { expires: a.expires } : {}),
    expired: !!a.expires && a.expires * 1000 < now,
    ...(a.connections ? { connections: a.connections } : {}),
  };
}

/** When the last sync ran, relative to `now`: 'today' or another day. */
export function syncDay(at: number, now: number): 'today' | 'before' {
  const a = new Date(at),
    b = new Date(now);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
    ? 'today'
    : 'before';
}
