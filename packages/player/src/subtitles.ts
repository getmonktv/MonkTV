// Subtitle files next to a video (an add-on's, a Jellyfin server's), listed as x0…xN and turned into WebVTT, and the
// lines drawn from them or from a player's own tracks. A subtitle file is not the stream: the one-connection rule does
// not apply to it.
import { type Fit, type Subtitle, type SubtitleStyle, SUBTITLE_RGB, type Track } from './types';

export const SUB_MAX = 5 * 1024 * 1024;

const SAVED_TEXT = 'data:text/vtt,';
/** A subtitle file's text as the `url` of one kept on the device. */
export const savedText = (text: string): string => SAVED_TEXT + encodeURIComponent(text);

/** A subtitle file next to the video (x0…xN), not one of the video's own tracks. */
export const isFile = (id: string | null | undefined): id is string => !!id && id.charAt(0) === 'x';
/** A file's place in Stream.subtitles (x3 → 3). */
export const fileIndex = (id: string): number => Number(id.slice(1));

export const sidecarTracks = (subs: readonly Subtitle[] = []): Track[] =>
  subs.map((s, i) => ({
    id: `x${i}`,
    label: s.label,
    ...(s.language ? { language: s.language } : {}),
    from: s.from ?? '',
    ...(s.sdh ? { sdh: true } : {}),
    ...(s.release ? { release: s.release } : {}),
    ...(s.matches ? { matches: true } : {}),
  }));

/** UTF-8, else Windows-1252 (common for subtitles), else Latin-1 where that decoder is missing (Hermes). */
function decode(buf: ArrayBuffer): string {
  try {
    const t = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    if (t.indexOf('�') < 0) return t; // a decoder that ignores `fatal` marks bad bytes this way
  } catch {
    /* not UTF-8 */
  }
  try {
    return new TextDecoder('windows-1252').decode(buf);
  } catch {
    /* no such decoder here */
  }
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000)
    s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as unknown as number[]);
  return s;
}

/** SubRip (or WebVTT) text as WebVTT. */
export function toVtt(text: string): string {
  const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (/^WEBVTT/.test(t)) return t;
  return `WEBVTT\n\n${t.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, '$1.$2').replace(/\{\\[^}]*\}/g, '')}`;
}

/** The file as WebVTT: no credentials or referrer sent, at most SUB_MAX bytes. Rejects on any failure. */
export async function fetchSubtitle(sub: Subtitle, signal: AbortSignal): Promise<string> {
  // Kept on the device with its film.
  if (sub.url.indexOf(SAVED_TEXT) === 0) return toVtt(decodeURIComponent(sub.url.slice(SAVED_TEXT.length)));
  const res = await fetch(sub.url, {
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > SUB_MAX) throw new Error('too large');
  return toVtt(decode(buf));
}

/** A cue of a subtitle file, in seconds, its text without markup. */
export interface Cue {
  start: number;
  end: number;
  text: string;
}
const seconds = (t: string): number => t.split(':').reduce((s, p) => s * 60 + parseFloat(p.replace(',', '.')), 0);
const TIMING = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
/** A cue's text as plain text: tags dropped, WebVTT's character references decoded (once: `&amp;lt;` stays `&lt;`). */
export function cueText(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(
      /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|nbsp|lrm|rlm));/gi,
      (m, d?: string, h?: string, n?: string) => {
        if (n) return ENTITY[n.toLowerCase()] ?? m;
        const c = d ? Number(d) : parseInt(h!, 16);
        return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
      },
    )
    .trim();
}

/** The text shown at `t` seconds of a file's time (cues that overlap one under the other), and when it next changes
 *  (undefined: no change ahead). */
export function cueAt(cues: readonly Cue[], t: number): { text: string; edge?: number } {
  const on = cues.filter((x) => x.start <= t && t < x.end);
  const edge = Math.min(...on.map((x) => x.end), cues.find((x) => x.start > t)?.start ?? Infinity);
  return { text: on.map((x) => x.text).join('\n'), ...(edge < Infinity ? { edge } : {}) };
}

/** How far past the engine's last time report the timer shows cues, in seconds. Reports come at least once a second (at
 *  up to 2x); a picture that buffers sends none, and its lines must stop with it. */
const AHEAD_S = 2;

/** A subtitle file's line at the picture's time, for an engine that takes no file: fetched once, then told the time.
 *  While the picture plays a timer brings the cues due before the next report; it is told again after a seek, a pause
 *  or a new delay. */
export class FileLine {
  private cues: Cue[] = [];
  /** The file read or being read; none after a failure. */
  private file: Subtitle | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private reading: AbortController | undefined;
  /** The position last shown, and the last one the engine reported. */
  private pos = 0;
  private told = 0;
  private now = { delay: 0, rate: 1, paused: true };

  constructor(private readonly show: (text: string) => void) {}

  /** Reads `file` (none: an empty line), unless it has it already. */
  load(file: Subtitle | undefined): void {
    if (file && file === this.file) return;
    this.file = file;
    this.stop();
    this.cues = [];
    this.show('');
    if (!file) return;
    const reading = (this.reading = new AbortController());
    fetchSubtitle(file, reading.signal).then(
      (vtt) => {
        if (this.reading !== reading) return;
        this.cues = parseVtt(vtt);
        this.draw(this.pos);
      },
      () => {
        if (this.reading === reading) this.file = undefined; // the choice stays, without text, and can be made again
      },
    );
  }

  /** The picture is at `seconds`. */
  at(seconds: number): void {
    this.told = seconds;
    this.draw(seconds);
  }

  private draw(seconds: number): void {
    this.pos = seconds;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.cues.length) return;
    const c = cueAt(this.cues, seconds - this.now.delay);
    this.show(c.text);
    if (this.now.paused || c.edge === undefined) return;
    const next = c.edge + this.now.delay;
    if (next - this.told > AHEAD_S) return;
    this.timer = setTimeout(() => this.draw(next + 0.001), ((next - seconds) / this.now.rate) * 1000);
  }

  /** The subtitle delay, the speed or the pause changed. */
  set(change: Partial<FileLine['now']>): void {
    Object.assign(this.now, change);
    this.draw(this.pos);
  }

  stop(): void {
    this.reading?.abort();
    this.reading = undefined;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

/** WebVTT (from toVtt) as cues in time order, for an engine that draws the text itself (Samsung's AVPlay). */
export function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of vtt.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => TIMING.test(l));
    const m = i < 0 ? null : TIMING.exec(lines[i]!);
    if (!m) continue;
    const text = cueText(lines.slice(i + 1).join('\n'));
    if (text) cues.push({ start: seconds(m[1]!), end: seconds(m[2]!), text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

// ---------- the lines MonkTV draws ----------
// Every engine hands the app the text of its lines (its own track's cues, or a file's) and the app draws them over the
// picture, one look on every device: the second language just above the first, a little smaller, in the same block.

/** The text on screen now: the first line's and the second language's ('' for none). */
export interface Lines {
  first: string;
  second: string;
}
export const NO_LINES: Lines = { first: '', second: '' };
export const sameLines = (a: Lines, b: Lines): boolean => a.first === b.first && a.second === b.second;

export type Size = { width: number; height: number };

/** The part of the box the picture shows (fit; `natural`: the picture's size, unknown before it plays). */
function pictureRect(box: Size, fit: Fit, natural?: Size): Size & { x: number; y: number } {
  if (!natural?.width || !natural.height || fit === 'fill') return { x: 0, y: 0, width: box.width, height: box.height };
  const k = (fit === 'cover' ? Math.max : Math.min)(box.width / natural.width, box.height / natural.height);
  const width = Math.min(box.width, natural.width * k);
  const height = Math.min(box.height, natural.height * k);
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

let room = 0;
const roomWatchers = new Set<() => void>();
/** How much of the box's bottom the app's controls cover now (the box's units): the lines stay above it. One value
 *  for every engine's lines (Playback.setSubtitleRoom). */
export const subtitleRoom = {
  get: (): number => room,
  set(v: number): void {
    if (v === room) return;
    room = v;
    roomWatchers.forEach((f) => f());
  },
  watch(f: () => void): () => void {
    roomWatchers.add(f);
    return () => void roomWatchers.delete(f);
  },
};

/** Where and how the lines are drawn, in the box's units, the same on every device: the first line 5.33 % of the box's
 *  shorter side at 100 % (the size TV captions use), the second 80 % of it; their bottom 8 % of the picture's height
 *  above its bottom, raised by `position` % of it, and above the app's controls (`room`); 5 % of the picture free on
 *  each side. `null`: nothing to draw. */
export function lineLayout(
  lines: Lines,
  look: SubtitleStyle,
  box: Size,
  fit: Fit,
  natural: Size | undefined,
  room: number,
) {
  if (!lines.first && !lines.second) return null;
  const pic = pictureRect(box, fit, natural);
  const size = Math.max(1, Math.round(Math.min(box.width, box.height) * 0.0533 * (look.size / 100)));
  return {
    side: pic.x + pic.width * 0.05,
    bottom: Math.max(pic.y + pic.height * (0.08 + look.position / 100), room),
    /** Each line, the second first (it sits above), with its size; '' lines are left out. */
    rows: [
      { text: lines.second, size: Math.max(1, Math.round(size * 0.8)) },
      { text: lines.first, size },
    ].filter((r) => r.text),
    color: SUBTITLE_RGB[look.color],
    background: look.background,
  };
}
