// Subtitle files next to a video (an add-on's, a Jellyfin server's): listed as x0…xN, fetched once when selected and
// turned into WebVTT. A subtitle file is not the media stream: no connection rule applies.
import type { Subtitle, Track } from './types';

export const SUB_MAX = 5 * 1024 * 1024;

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

/** The text shown at `t` seconds of a file's time, and when it next changes (undefined: no change ahead). */
export function cueAt(cues: readonly Cue[], t: number): { text: string; edge?: number } {
  const c = cues.find((x) => x.start <= t && t < x.end);
  const edge = c ? c.end : cues.find((x) => x.start > t)?.start;
  return { text: c?.text ?? '', ...(edge !== undefined ? { edge } : {}) };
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
