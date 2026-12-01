import { classifySource } from '@monktv/player-core';
import type { Classification, PlayerSource, SourceKind, SubtitleFormat, SubtitleInput } from '@monktv/player-core';
import { seconds } from './time';

/** The documented fields of react-native-video's `source` this package uses. */
export interface NativeSource {
  uri: string;
  type: string;
  headers: Record<string, string>;
  /** Milliseconds, an integer. */
  startPosition?: number;
  metadata?: { title?: string; artist?: string; imageUri?: string };
  textTracks?: Array<{ title: string; language: string; type: string; uri: string }>;
}

/** SmoothStreaming is only played here: core never classifies it, so the web verdicts stay as they are. */
export function classifyNative(source: PlayerSource): Classification {
  if (!source.kind) {
    const mime = source.mimeType?.split(';')[0]!.trim().toLowerCase();
    if (mime === 'application/vnd.ms-sstr+xml') return { kind: 'smooth', evidence: 'mimeType' };
    if (!mime && /\.isml?(\/manifest)?$/i.test(source.url.split(/[?#]/)[0]!)) return { kind: 'smooth', evidence: 'url-extension' };
  }
  return classifySource(source);
}

/**
 * `type` is always set: without it react-native-video guesses the protocol from the last path segment (buildMediaSource),
 * and many IPTV and add-on links have no extension there. Everything that is not adaptive goes to Media3's progressive
 * source, whose extractors look at the bytes.
 */
const TYPE: Record<SourceKind, string> = { hls: 'm3u8', dash: 'mpd', smooth: 'ism', 'mpegts-live': 'ts', 'flv-live': 'flv', progressive: 'mp4' };

/**
 * Always at least one header. react-native-video keeps one static data source factory and replaces it only when the new
 * source has headers (DataSourceUtil.kt:32-37): a source without any would be requested with the previous one's, so with
 * another provider's Authorization, cookies or User-Agent.
 */
export function nativeHeaders(source: PlayerSource): Record<string, string> {
  const out: Record<string, string> = {};
  let accept = false;
  for (const name of Object.keys(source.headers ?? {})) {
    const lower = name.toLowerCase();
    if (lower === 'accept') accept = true;
    // Looked up by this exact spelling (DataSourceUtil.kt:71): any other would add the app's own User-Agent to it.
    out[lower === 'user-agent' ? 'User-Agent' : name] = source.headers![name]!;
  }
  if (source.userAgent) out['User-Agent'] = source.userAgent;
  if (!accept) out.Accept = '*/*';
  return out;
}

/** TextTrackType values (react-native-video docs, source.textTracks); the other formats cannot be added. */
const SIDECAR: Partial<Record<SubtitleFormat, string>> = { srt: 'application/x-subrip', ttml: 'application/ttml+xml', vtt: 'text/vtt' };
export const canAddSidecar = (s: SubtitleInput): s is SubtitleInput & { url: string } => 'url' in s && !!SIDECAR[s.format];

export function toNativeSource(source: PlayerSource, kind: SourceKind, startPosition?: number): NativeSource {
  const out: NativeSource = { uri: source.url, type: TYPE[kind], headers: nativeHeaders(source) };
  const start = source.live ? undefined : seconds(startPosition);
  if (start) out.startPosition = Math.round(start * 1000);
  const m = source.metadata;
  if (m) out.metadata = { ...(m.title ? { title: m.title } : {}), ...(m.artist ? { artist: m.artist } : {}), ...(m.artworkUrl ? { imageUri: m.artworkUrl } : {}) };
  const subs = (source.subtitles ?? []).filter(canAddSidecar);
  if (subs.length) {
    const titles: string[] = [];
    out.textTracks = subs.map((s) => {
      // A title of its own for each: titles are what the reported tracks are matched and selected by.
      const base = s.label || s.language || 'Subtitle';
      let title = base;
      for (let n = 2; titles.indexOf(title) >= 0; n++) title = `${base} (${n})`;
      titles.push(title);
      return { title, language: (s.language ?? '').split(/[-_]/)[0]!, type: SIDECAR[s.format]!, uri: s.url };
    });
  }
  return out;
}
