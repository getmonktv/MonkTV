// What a candidate says of its video without opening it, in one place: read from release names and from the metadata
// a source sends (ffprobe-like Xtream info, Jellyfin MediaStreams), turned into display chips, and the order Play and
// the Sources sheet follow within a source. Only ES2017 regex features.
import type { Candidate, MediaInfo } from '../types';
import { cleanTitle } from './match';
import type { J } from './util';
import { obj } from './util';

const RES: Array<[RegExp, number]> = [
  [/\b(2160p|4k|uhd)\b/i, 2160],
  [/\b1440p\b/i, 1440],
  [/\b(1080[pi]|fhd|full[\s.-]?hd)\b/i, 1080],
  [/\b720p\b/i, 720],
  [/\b(480p|576p|sd)\b/i, 480],
];
const RELEASE: Array<[RegExp, NonNullable<MediaInfo['release']>]> = [
  [/remux/i, 'REMUX'],
  [/\b(blu-?ray|bdrip|brrip|bd\d{2,3})\b/i, 'BluRay'],
  [/\bweb[\s.-]?dl\b/i, 'WEB-DL'],
  [/\bweb[\s.-]?rip\b/i, 'WEBRip'],
  [/\bhdtv\b/i, 'HDTV'],
  [/\b(cam|hdcam|camrip|telesync|hdts)\b/i, 'CAM'],
];
const CODEC: Array<[RegExp, string]> = [
  [/\bav1\b/i, 'AV1'],
  [/\b(hevc|[hx]\.?265)\b/i, 'HEVC'],
  [/\b(avc|[hx]\.?264)\b/i, 'H264'],
  [/\bvp9\b/i, 'VP9'],
];
const HDR: Array<[RegExp, NonNullable<MediaInfo['hdr']>]> = [
  [/\b(dolby[\s.-]?vision|dovi|dv)\b/i, 'DV'],
  [/\bhdr10(\+|plus)/i, 'HDR10+'],
  [/\bhdr10\b/i, 'HDR10'],
  [/\bhlg\b/i, 'HLG'],
  [/\bhdr\b/i, 'HDR'],
];
const AUDIO: Array<[RegExp, string]> = [
  [/\btrue-?hd\b.*\batmos\b|\batmos\b.*\btrue-?hd\b/i, 'TrueHD Atmos'],
  [/\batmos\b/i, 'Atmos'],
  [/\btrue-?hd\b/i, 'TrueHD'],
  [/\bdts[\s.:-]?x\b/i, 'DTS:X'],
  [/\bdts[\s.-]?hd([\s.-]?ma)?\b/i, 'DTS-HD MA'],
  [/\bdts\b/i, 'DTS'],
  [/(\be-?ac-?3|\bddp|\bdd\+)/i, 'EAC3'],
  [/\b(ac-?3|dd)(\b|[257]\.1)/i, 'AC3'],
  [/\baac\b/i, 'AAC'],
];
const LANGS: Array<[RegExp, string]> = [
  [/\b(ita|italian|italiano)\b|🇮🇹/i, 'ITA'],
  [/\b(eng|english)\b|🇬🇧|🇺🇸/i, 'ENG'],
  [/\b(fre|fra|french|vff|vf)\b|🇫🇷/i, 'FRE'],
  [/\b(ger|deu|german)\b|🇩🇪/i, 'GER'],
  [/\b(spa|esp|spanish|castellano)\b|🇪🇸/i, 'SPA'],
  [/\b(multi|dual[\s.-]?audio)\b/i, 'MULTI'],
];
/** Two-letter and other spellings as the three-letter codes above. */
const LANG_ALIAS: Record<string, string> = {
  IT: 'ITA',
  EN: 'ENG',
  FR: 'FRE',
  FRA: 'FRE',
  DE: 'GER',
  DEU: 'GER',
  ES: 'SPA',
  ESP: 'SPA',
  PT: 'POR',
  NL: 'DUT',
  NLD: 'DUT',
};
const lang = (v: string): string | undefined => {
  const c = v.trim().toUpperCase();
  return /^[A-Z]{2,3}$/.test(c) && c !== 'UND' && c !== 'VIP' ? (LANG_ALIAS[c] ?? c) : undefined;
};
const SIZE_RE = /(\d+(?:[.,]\d+)?)\s?(TB|GB|GiB|MB|MiB)\b/i;
const BITRATE_RE = /(\d+(?:[.,]\d+)?)\s?(?:Mbps|ᴹᵇᵖˢ|Mb\/s)/i;
const CHANNELS_RE = /(?:^|[^0-9.])([257])[.\s]([01])(?![0-9])/;
const SUBS_RE = /\bsub(?:s|bed)?[\s._-]?(ita|eng|fre|ger|spa)\b/gi;
const EXT_RE = /\.(mkv|mp4|m4v|avi|ts|mov|webm|wmv|flv|m2ts|mpg)$/i;

const first = <T>(list: Array<[RegExp, T]>, s: string): T | undefined => {
  for (const [re, v] of list) if (re.test(s)) return v;
  return undefined;
};

/** A file name's or a path's container ('MKV'). */
export const containerOfName = (name: string | undefined): string | undefined => {
  const m = EXT_RE.exec((name || '').replace(/[?#].*$/, ''));
  return m ? m[1]!.toUpperCase() : undefined;
};

/** What a release name or an add-on's lines say. */
export function fromText(text: string): MediaInfo {
  const out: MediaInfo = {};
  const t = spacedOut(text);
  const res = first(RES, t),
    release = first(RELEASE, t),
    codec = first(CODEC, t),
    hdr = first(HDR, t),
    audio = first(AUDIO, t);
  if (res) out.resolution = res;
  if (release) out.release = release;
  if (codec) out.videoCodec = codec;
  if (hdr) out.hdr = hdr;
  if (audio) out.audio = audio;
  const ch = CHANNELS_RE.exec(t);
  if (ch) out.channels = Number(ch[1]) + Number(ch[2]);
  const langs: string[] = [];
  const prefix = cleanTitle(text.split('\n')[0]!).lang;
  const p = prefix && lang(prefix);
  if (p) langs.push(p);
  // "SUB ITA" names the subtitles, not the audio.
  const subs: string[] = [];
  const bare = t.replace(SUBS_RE, (_m, l: string) => {
    if (subs.indexOf(l.toUpperCase()) < 0) subs.push(l.toUpperCase());
    return ' ';
  });
  for (const [re, l] of LANGS) if (re.test(bare) && langs.indexOf(l) < 0) langs.push(l);
  if (langs.length) out.languages = langs;
  if (subs.length) out.subtitles = subs;
  const size = SIZE_RE.exec(text);
  if (size) {
    const n = Number(size[1]!.replace(',', '.')),
      u = size[2]!.toUpperCase();
    out.sizeBytes = Math.round(n * (u[0] === 'T' ? 1e12 : u[0] === 'G' ? 1e9 : 1e6));
  }
  const rate = BITRATE_RE.exec(text);
  if (rate) out.bitrate = Math.round(Number(rate[1]!.replace(',', '.')) * 1000);
  return out;
}

/** Lines at the usual steps, from a frame's size (a 1920×800 film is 1080p). */
function stepOf(width: number, height: number): number | undefined {
  if (!width && !height) return undefined;
  if (width >= 3200 || height >= 1800) return 2160;
  if (width >= 2300 || height >= 1300) return 1440;
  if (width >= 1700 || height >= 950) return 1080;
  if (width >= 1100 || height >= 650) return 720;
  return 480;
}

const VIDEO_CODECS: Record<string, string> = {
  hevc: 'HEVC',
  h265: 'HEVC',
  h264: 'H264',
  avc: 'H264',
  av1: 'AV1',
  vp9: 'VP9',
  mpeg2video: 'MPEG2',
  mpeg4: 'MPEG4',
};
const AUDIO_CODECS: Record<string, string> = {
  eac3: 'EAC3',
  ac3: 'AC3',
  aac: 'AAC',
  dts: 'DTS',
  dca: 'DTS',
  truehd: 'TrueHD',
  mp3: 'MP3',
  opus: 'Opus',
  flac: 'FLAC',
};
const n = (v: unknown): number => {
  const x = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return isFinite(x) && x > 0 ? x : 0;
};
const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const audioName = (codec: string, profile: string): string | undefined => {
  // TrueHD keeps its name: some players decode Atmos over E-AC-3 but not over TrueHD (iOS gives it to mpv).
  if (/atmos/i.test(profile)) return codec === 'truehd' ? 'TrueHD Atmos' : 'Atmos';
  if (/dts[\s-]?hd|ma\b/i.test(profile) && (codec === 'dts' || codec === 'dca')) return 'DTS-HD MA';
  if (/dts:?x/i.test(profile)) return 'DTS:X';
  return AUDIO_CODECS[codec] ?? (codec ? codec.toUpperCase() : undefined);
};

/** An Xtream panel's ffprobe summary (get_vod_info `info`, an episode's `info`): video, audio, bitrate (kbit/s). */
export function fromProbe(info: unknown): MediaInfo {
  const i = obj(info),
    a = obj(i.audio);
  // A cover image sent as the video stream says nothing of the film.
  const v = /^(png|mjpeg|bmp|gif)$/i.test(s(obj(i.video).codec_name)) ? {} : obj(i.video);
  const out: MediaInfo = {};
  const res = stepOf(n(v.width), n(v.height));
  if (res) out.resolution = res;
  const vc = VIDEO_CODECS[s(v.codec_name).toLowerCase()];
  if (vc) out.videoCodec = vc;
  const side = Array.isArray(v.side_data_list) ? v.side_data_list.map((x) => s(obj(x).side_data_type)).join(' ') : '';
  const tr = s(v.color_transfer).toLowerCase();
  if (/dovi|dolby vision/i.test(side)) out.hdr = 'DV';
  else if (/hdr10\+|dynamic/i.test(side)) out.hdr = 'HDR10+';
  else if (tr === 'smpte2084') out.hdr = 'HDR10';
  else if (tr === 'arib-std-b67') out.hdr = 'HLG';
  const au = audioName(s(a.codec_name).toLowerCase(), s(a.profile));
  if (au) out.audio = au;
  if (n(a.channels)) out.channels = n(a.channels);
  const l = lang(s(obj(a.tags).language));
  if (l) out.languages = [l];
  if (n(i.bitrate)) out.bitrate = Math.round(n(i.bitrate));
  return out;
}

const RANGE: Record<string, MediaInfo['hdr']> = {
  dovi: 'DV',
  doviwithhdr10: 'DV',
  doviwithhlg: 'DV',
  doviwithsdr: 'DV',
  hdr10plus: 'HDR10+',
  hdr10: 'HDR10',
  hlg: 'HLG',
  hdr: 'HDR',
  // Emby's ExtendedVideoType.
  dolbyvision: 'DV',
  hyperloggamma: 'HLG',
};

/** A Jellyfin or Emby media source (a Plex one is put in its form): its streams, size (bytes), bitrate (bit/s) and container. */
export function fromMediaSource(ms: J): MediaInfo {
  const streams = (Array.isArray(ms.MediaStreams) ? ms.MediaStreams : []).map(obj);
  const v = streams.filter((x) => x.Type === 'Video')[0];
  const audios = streams.filter((x) => x.Type === 'Audio');
  const a = audios.filter((x) => x.IsDefault === true)[0] ?? audios[0];
  const out: MediaInfo = {};
  if (v) {
    const res = stepOf(n(v.Width), n(v.Height));
    if (res) out.resolution = res;
    const vc = VIDEO_CODECS[s(v.Codec).toLowerCase()];
    if (vc) out.videoCodec = vc;
    const hdr =
      RANGE[s(v.VideoRangeType).toLowerCase()] ??
      RANGE[s(v.ExtendedVideoType).toLowerCase()] ??
      RANGE[s(v.VideoRange).toLowerCase()];
    if (hdr) out.hdr = hdr;
  }
  if (a) {
    const au = audioName(s(a.Codec).toLowerCase(), `${s(a.Profile)} ${s(a.DisplayTitle)}`);
    if (au) out.audio = au;
    if (n(a.Channels)) out.channels = n(a.Channels);
  }
  const codes = (list: J[]): string[] => {
    const out: string[] = [];
    for (const x of list) {
      const l = lang(s(x.Language));
      if (l && out.indexOf(l) < 0) out.push(l);
    }
    return out;
  };
  const langs = codes(audios),
    subs = codes(streams.filter((x) => x.Type === 'Subtitle'));
  if (langs.length) out.languages = langs;
  if (subs.length) out.subtitles = subs;
  if (n(ms.Size)) out.sizeBytes = n(ms.Size);
  if (n(ms.Bitrate)) out.bitrate = Math.round(n(ms.Bitrate) / 1000);
  // FFmpeg's ISO media family ("mov,mp4,m4a,3gp,3g2,mj2") is MP4.
  const c = s(ms.Container).toLowerCase().split(',');
  const container = c.length > 1 ? (c.indexOf('mp4') >= 0 ? 'MP4' : '') : c[0]!.toUpperCase();
  if (container) out.container = container;
  return out;
}

/** The quality of a playing picture, named as the chips of a release name it. */
export const qualityOf = (width: number, height: number): string => resName(stepOf(width, height) ?? 480);

const resName = (r: number): string => (r >= 2160 ? '4K' : r >= 720 ? `${r}p` : 'SD');
const sizeName = (b: number): string =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
const rateName = (k: number): string => (k >= 1000 ? `${(k / 1000).toFixed(1)} Mbps` : `${k} kbps`);
const chName = (c: number): string => (c >= 8 ? '7.1' : c >= 6 ? '5.1' : c === 2 ? '2.0' : c === 1 ? '1.0' : `${c}ch`);
const langsName = (l: string[]): string => l.slice(0, 3).join(' ') + (l.length > 3 ? ` +${l.length - 3}` : '');

/** The chips of a candidate, always in this order: resolution, release, HDR, video codec, audio, languages, subtitles,
 *  container, size, bitrate. */
export function chipsOf(m: MediaInfo): string[] {
  const out: string[] = [];
  if (m.resolution) out.push(resName(m.resolution));
  if (m.release) out.push(m.release);
  if (m.hdr) out.push(m.hdr);
  if (m.videoCodec) out.push(m.videoCodec);
  if (m.audio || m.channels) out.push([m.audio, m.channels ? chName(m.channels) : ''].filter(Boolean).join(' '));
  if (m.languages && m.languages.length) out.push(langsName(m.languages));
  if (m.subtitles && m.subtitles.length) out.push(`SUB ${langsName(m.subtitles)}`);
  if (m.container) out.push(m.container);
  if (m.sizeBytes) out.push(sizeName(m.sizeBytes));
  if (m.bitrate) out.push(rateName(m.bitrate));
  return out;
}

const FIELDS: Array<keyof MediaInfo> = [
  'resolution',
  'release',
  'videoCodec',
  'hdr',
  'audio',
  'channels',
  'languages',
  'subtitles',
  'sizeBytes',
  'bitrate',
  'container',
];

/** `c` with each source of info laid over the one before (later ones are surer: metadata over the name), and its chips
 *  made from the result. */
export function described<C extends Candidate>(c: C, ...infos: Array<MediaInfo | undefined>): C {
  for (const info of infos) {
    if (!info) continue;
    for (const f of FIELDS) {
      const v = info[f];
      if (v !== undefined && !(Array.isArray(v) && !v.length)) (c as MediaInfo)[f] = v as never;
    }
  }
  const tags = chipsOf(c);
  if (tags.length) c.tags = tags;
  else delete c.tags;
  return c;
}

const RELEASE_RANK: Record<string, number> = { REMUX: 6, BluRay: 5, 'WEB-DL': 4, WEBRip: 3, HDTV: 2, CAM: 0 };

/** The audio languages the user plays in (Settings, else the device's), as the codes candidates state ('ITA'). */
let audio: string[] = [];
/** Sets the user's audio languages ('it', 'en'…): `best` puts what states one of them first. */
export function setAudioLanguages(codes: readonly string[]): void {
  audio = codes.map((c) => lang(c)).filter((c): c is string => !!c);
}
/** 2 states one of the user's languages, 1 says nothing (or MULTI, which may hold one), 0 states only others. */
const heard = (c: Candidate): number =>
  !audio.length || !c.languages?.length
    ? 1
    : c.languages.some((l) => audio.indexOf(l) >= 0)
      ? 2
      : c.languages.indexOf('MULTI') >= 0
        ? 1
        : 0;
/** A torrent's seeders; anything else, or a torrent whose add-on did not count them, as if it had the most. */
const seeds = (c: Candidate): number => c.seeders ?? Number.MAX_SAFE_INTEGER;

/** Within one source, best first: sure ones, those that start no download on the user's service, torrents someone
 *  seeds, the user's audio language (stated, unknown, another), then resolution (unknown last), release (REMUX,
 *  BluRay, WEB-DL, WEBRip, HDTV, unknown, CAM), ready on that service, seeders, size, and the provider's order (an
 *  add-on's own ordering). */
export function best<C extends Candidate>(list: readonly C[]): C[] {
  return list
    .map((c, k) => ({ c, k }))
    .sort(
      (a, b) =>
        Number(b.c.sure) - Number(a.c.sure) ||
        Number(!!a.c.waits) - Number(!!b.c.waits) ||
        // No one seeds it: it would never start.
        Number(a.c.seeders === 0) - Number(b.c.seeders === 0) ||
        heard(b.c) - heard(a.c) ||
        (b.c.resolution ?? 0) - (a.c.resolution ?? 0) ||
        (RELEASE_RANK[b.c.release ?? ''] ?? 1) - (RELEASE_RANK[a.c.release ?? ''] ?? 1) ||
        // Of the same quality, one ready on the user's download service plays at once.
        Number(!!b.c.ready) - Number(!!a.c.ready) ||
        // A torrent's swarm decides how soon it starts and whether it keeps up.
        seeds(b.c) - seeds(a.c) ||
        (b.c.sizeBytes ?? 0) - (a.c.sizeBytes ?? 0) ||
        // Chromium 68's sort is not stable: the index breaks ties.
        a.k - b.k,
    )
    .map((x) => x.c);
}

// ── Releases: which subtitle file was timed to the video that plays ──

/** The release a file was made from, as far as its name tells: enough to say whether a subtitle is timed to a video. */
export interface Release {
  /** How it was made: 'REMUX', 'BluRay', 'WEB-DL', 'WEBRip', 'WEB', 'HDTV', 'DVD' or 'CAM'. */
  type?: string;
  /** Who made it, written as the name writes it. */
  group?: string;
  /** Its lines: 2160, 1440, 1080, 720 or 480. */
  resolution?: number;
  /** Its frames per second, when the name says (23.976). */
  fps?: number;
}

// The chip vocabulary of `fromText`, plus the plain WEB and DVD a subtitle's name often states. CAM stays last so a
// name that also says how it was made is read as that.
const TYPE: Array<[RegExp, string]> = [
  ...RELEASE.filter(([, t]) => t !== 'CAM'),
  [/\bweb\b/i, 'WEB'],
  [/\b(dvd|dvdrip|dvdr|dvdscr|dvd5|dvd9)\b/i, 'DVD'],
  ...RELEASE.filter(([, t]) => t === 'CAM'),
];
const FPS_RE = /(\d{2}(?:[.,]\d{1,3})?) ?fps\b/i;
const FILE_EXT_RE = /\.(srt|sub|ass|ssa|vtt|txt|smi|mkv|mp4|m4v|avi|ts|mov|webm|wmv|m2ts|mpg)$/i;
// Words at the end of a subtitle's name that say what kind of file it is or its language, not who made the release.
const KIND_OR_LANG_RE =
  /(^|[^\s._-])([\s._-]*)(?:sdh|hi|cc|forced|foreign|en|eng|english|it|ita|italian|spa|es|esp|spanish|fre|fra|fr|french|ger|deu|de|german|por|pt|pob|br|nld|nl|dutch)$/i;
const KIND_TAG_RE = /[\s._-]*\((?:sdh|cc|hi)\)$/i;
const GROUP_RE = /-\s*([a-z\d]{2,24})\s*$/i;
const GROUP_TAG_RE = /\[([^\s\]]{2,24})\]\s*$/;
// What ends many names after a hyphen but is a format, not a maker.
const NOT_GROUP_RE =
  /^(?:dl|rip|hd|ma|sd|uhd|hdr|hdr10|dv|x264|x265|h264|h265|264|265|hevc|avc|xvid|divx|aac|ac3|eac3|dd\d*|ddp\d*|dts|atmos|truehd|\d+p|\d+)$/i;

/** Takes a kind or language word off with the separators before it, when it is a word of its own: after a separator
 *  other than "_" (which joins words), or after a sign or the start. "Delhi" keeps its "hi", "x_en" its "en". */
const wordOff = (whole: string, before: string, gap: string): string =>
  (gap ? gap.charAt(gap.length - 1) !== '_' : !/\w/.test(before)) ? before : whole;

/** The maker at the end of a name, once its kind and language words are off. */
function groupOf(name: string): string | undefined {
  // "x264-GROUP.en.sdh": one word comes off at a time, until the maker is last.
  let rest = name;
  let before: string;
  do {
    before = rest;
    rest = rest.replace(KIND_OR_LANG_RE, wordOff).replace(KIND_TAG_RE, '');
  } while (rest !== before);
  const m = GROUP_RE.exec(rest) || GROUP_TAG_RE.exec(rest);
  return m && !NOT_GROUP_RE.test(m[1]!) ? m[1] : undefined;
}

/** Dots and underscores as spaces, except inside numbers: "H.264" is two words, "5.1" and "23.976" are one. */
function spacedOut(name: string): string {
  return name.replace(/[._]/g, (c, i: number) =>
    /\d/.test(name.charAt(i - 1)) && /\d/.test(name.charAt(i + 1)) ? c : ' ',
  );
}

/** What a release or file name says of the release it comes from; only what it states. */
export function releaseOf(name: string | undefined): Release {
  const out: Release = {};
  const bare = (name || '').trim().replace(FILE_EXT_RE, '');
  if (!bare) return out;
  const words = spacedOut(bare);
  const type = first(TYPE, words);
  if (type) out.type = type;
  const group = groupOf(bare);
  if (group) out.group = group;
  const resolution = first(RES, words);
  if (resolution) out.resolution = resolution;
  const fps = FPS_RE.exec(words);
  if (fps) out.fps = parseFloat(fps[1]!.replace(',', '.'));
  return out;
}

/** The cut a type shares its timing with: a remux is the disc's, every web kind the service's. */
function cutOf(type: string | undefined): string | undefined {
  switch (type) {
    case 'REMUX':
      return 'BluRay';
    case 'WEBRip':
    case 'WEB':
      return 'WEB-DL';
    default:
      return type || undefined;
  }
}

/** How well a subtitle made for `sub` is timed to `video`; 0 when nothing says it fits. Another cut or frame rate means
 *  other timing, so it never fits; otherwise the same group counts most (it is the same file), then the same cut, the
 *  same lines and a known frame rate. */
export function releaseFit(sub: Release, video: Release): number {
  const fpsKnown = !!sub.fps && !!video.fps;
  const subCut = cutOf(sub.type);
  const videoCut = cutOf(video.type);
  const otherTiming =
    (fpsKnown && Math.abs((sub.fps ?? 0) - (video.fps ?? 0)) > FPS_SLACK) ||
    (!!subCut && !!videoCut && subCut !== videoCut);
  if (otherTiming) return 0;
  const sameGroup = !!sub.group && sub.group.toLowerCase() === (video.group ?? '').toLowerCase();
  const sameCut = !!subCut && subCut === videoCut;
  if (!sameGroup && !sameCut) return 0;
  let score = 0;
  if (sameGroup) score += FIT.group;
  if (sameCut) score += FIT.cut;
  if (!!sub.resolution && sub.resolution === video.resolution) score += FIT.lines;
  if (fpsKnown) score += FIT.fps;
  return score;
}
/** Frame rates closer than this are the same rate written two ways (23.976 and 23.98). */
const FPS_SLACK = 0.05;
/** What each agreement adds to a fit: the group outweighs everything after it together, and so on down. */
const FIT = { group: 8, cut: 4, lines: 2, fps: 1 };

/** A release in a few words: how it was made, then who made it or, without a group, its lines ("BluRay · GROUPA"). */
export function releaseWords(r: Release): string {
  const words: string[] = [];
  if (r.type) words.push(r.type);
  if (r.group) words.push(r.group);
  else if (r.resolution) words.push(resName(r.resolution));
  return words.join(' · ');
}
