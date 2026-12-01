import type { AudioTrack, TextTrack, Tracks, VideoQuality } from '@monktv/player-core';

/** react-native-video's documented selectedAudioTrack / selectedTextTrack values. */
export interface TrackChoice { type: 'disabled' | 'title' | 'language' | 'index'; value?: string | number }

/** A track of onLoad / onAudioTracks / onTextTracks. */
export interface NativeTrack { index: number; title?: string; language?: string; type?: string; selected?: boolean }
export interface NativeVideoTrack { index: number; trackId?: string; codecs?: string; width?: number; height?: number; bitrate?: number }
export interface TrackLists { audio: readonly NativeTrack[]; text: readonly NativeTrack[]; video: readonly NativeVideoTrack[] }

export interface MappedTracks {
  tracks: Tracks;
  /** How the library can select each track, by our id. A track without one cannot be selected. */
  choice: Map<string, TrackChoice>;
  /** The audio track the player reports as selected. */
  audio: string | null;
}

const TEXT_FORMAT: Record<string, TextTrack['format']> = {
  'application/x-subrip': 'srt', 'text/vtt': 'vtt', 'application/ttml+xml': 'ttml', 'text/x-ssa': 'ssa',
  'application/cea-608': 'cea608', 'application/cea-708': 'cea708',
};
const known = (v: string | undefined): string | undefined => (v && v !== 'und' ? v : undefined);

/** Ids made of what the track is, not of its position: the same track keeps its id when the list is reported again in
 *  another order. Identical tracks are told apart by their order. */
function idsOf(prefix: string, keys: string[]): string[] {
  const seen = new Map<string, number>();
  return keys.map((k) => {
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return `${prefix}:${k}${n ? `#${n}` : ''}`;
  });
}

export function mapTracks(lists: TrackLists, sidecars: readonly string[]): MappedTracks {
  const choice = new Map<string, TrackChoice>();
  const keyOf = (t: NativeTrack) => [known(t.language) ?? '', t.title ?? '', t.type ?? ''].join('|');

  let selected: string | null = null;
  const audioIds = idsOf('audio', lists.audio.map(keyOf));
  const audio = lists.audio.map((t, i): AudioTrack => {
    const id = audioIds[i]!;
    // For audio the index is the one of Media3's track group, which is what the list holds (setSelectedTrack).
    choice.set(id, { type: 'index', value: t.index });
    if (t.selected) selected = id;
    return { id, supported: true, ...(known(t.language) ? { language: known(t.language)! } : {}), ...(t.title ? { label: t.title } : {}), ...(t.type ? { codec: t.type } : {}) };
  });

  const textIds = idsOf('text', lists.text.map(keyOf));
  const text = lists.text.map((t, i): TextTrack => {
    const id = textIds[i]!;
    const language = known(t.language);
    // "Track N" and "External 1" are made up by the library for a track without a label: it cannot find them by title.
    const title = t.title && t.title !== `Track ${i + 1}` && !/^External \d+$/.test(t.title) ? t.title : undefined;
    // The text index is compared with the position inside each track group (selectTextTrackInternal), not with the one
    // in this list: only 0 always means the first track. Title and language select the first track that matches.
    const c: TrackChoice | undefined = title && lists.text.findIndex((x) => x.title === title) === i ? { type: 'title', value: title }
      : language && lists.text.findIndex((x) => known(x.language) === language) === i ? { type: 'language', value: language }
      : i === 0 ? { type: 'index', value: 0 } : undefined;
    if (c) choice.set(id, c);
    const format = t.type ? TEXT_FORMAT[t.type] : undefined;
    return {
      id, supported: !!c, ...(c ? {} : { reason: 'UNSUPPORTED_FEATURE' as const }),
      origin: title && sidecars.indexOf(title) >= 0 ? 'sidecar' : format === 'cea608' || format === 'cea708' ? 'closed-caption' : 'embedded',
      ...(language ? { language } : {}), ...(t.title ? { label: t.title } : {}), ...(format ? { format } : {}),
    };
  });

  const videoIds = idsOf('video', lists.video.map((t) => [t.width ?? 0, t.height ?? 0, t.bitrate ?? 0, t.codecs ?? ''].join('|')));
  const video = lists.video.map((t, i): VideoQuality => ({
    id: videoIds[i]!, supported: true, ...(t.width ? { width: t.width } : {}), ...(t.height ? { height: t.height } : {}),
    ...(t.bitrate ? { bitrate: t.bitrate } : {}), ...(t.codecs ? { codec: t.codecs } : {}),
  }));
  return { tracks: { video, audio, text }, choice, audio: selected };
}
