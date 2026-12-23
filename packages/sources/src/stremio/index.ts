// Stremio add-ons: any manifest, by what it offers. `stream`: /stream/{type}/{imdb[:season:episode]}.json
// for the title being opened (http(s) streams, torrents through the user's TorrServer: torrent.ts, and YouTube videos where the player can ask YouTube for them); `subtitles`: the files for
// it, offered to the player next to any source's video; `catalog`: lists of IMDb titles (Home rows). A manifest that
// needs a configuration is kept switched off. Built-in add-ons (BUILTIN) have no stored link: the app always lists
// them, the user can switch them off but not remove them. The manifest URL can hold the user's keys: it lives in the secret store,
// requests use no cache and no Referer, and keys are built from the stream's name, never from its URL. Answers are kept
// for the last RECENT titles per add-on; stream() asks again, because links can carry tokens that expire.
import { StreamError } from '@monktv/player/types';
import type { Format, Stream, Subtitle, YouTubeStream } from '@monktv/player/types';
import { listOf } from '../core/channels';
import { getJson } from '../core/http';
import { formatOfExt } from '../core/match';
import { best, containerOfName, described, fromText } from '../core/media';
import type { Claim, Probed } from '../core/registry';
import { kitsuOf } from './anime';
import { forget, memo, memoRecent, saved, secretSet } from '../core/store';
import { fnv1a } from '../core/url';
import { abortError, obj } from '../core/util';
import type { J } from '../core/util';
import { SourceError } from '../types';
import { playTorrent, type Torrent, torrentOf, torrentsOn } from './torrent';
import type {
  AddonCatalog,
  AddonMeta,
  AddonVideo,
  Candidate,
  Channel,
  CatalogItem,
  Offers,
  OwnId,
  Source,
  SourceEntry,
  TitleQuery,
} from '../types';

/** Where a resource is answered: its types, and the id prefixes it knows. */
interface Res {
  types: string[];
  prefixes?: string[];
}
/** `types` and `prefixes` are the stream resource's (types [] when the add-on has none). */
interface Saved extends Res {
  url: string;
  adult?: boolean;
  subs?: Res;
  /** Where it gives pages of its own titles. */
  meta?: Res;
  /** Its catalogs that need nothing but a page number or a search: type and id as the add-on names them. `search`: it
   *  takes one; `searchOnly`: it needs one (no row). */
  catalogs?: Array<{ type: string; id: string; name: string; search?: true; searchOnly?: true }>;
  /** It must be configured before it works (behaviorHints.configurationRequired). */
  setup?: boolean;
  /** It has a configure page (behaviorHints.configurable). */
  configurable?: boolean;
}

/** The add-ons every device has: no link stored, never removed. */
const BUILTIN: Record<string, Saved> = {
  'builtin-opensubtitles': {
    url: 'https://opensubtitles-v3.strem.io/manifest.json',
    types: [],
    subs: { types: ['movie', 'series'], prefixes: ['tt'] },
  },
};

/** What an add-on gives: video when it has streams of any type (films, series, channels…). */
function offersOf(s: Saved): Offers {
  // An anime add-on's own type covers its films and its series.
  const anime = s.types.indexOf('anime') >= 0;
  const o: Offers = { video: s.types.length > 0 };
  if (anime || s.types.indexOf('movie') >= 0) o.films = true;
  if (anime || s.types.indexOf('series') >= 0) o.series = true;
  if (liveLists(s).length) o.channels = true;
  if (s.subs && s.subs.types.length) o.subtitles = true;
  const rows = (s.catalogs ?? []).filter((c) => !c.searchOnly).length;
  if (rows) o.rows = rows;
  if (s.setup) o.setup = true;
  if (s.setup || s.configurable) o.configurable = true;
  return o;
}

const MAX_CATALOGS = 20;
const MAX_ITEMS = 100;
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : undefined;

/** Where a resource is answered: its own types and prefixes (object form) or the manifest's (short form). */
function resource(m: J, name: string): Res | undefined {
  for (const r of Array.isArray(m.resources) ? m.resources : []) {
    const o = obj(r);
    if (r !== name && o.name !== name) continue;
    const prefixes = strings(r === name ? m.idPrefixes : o.idPrefixes);
    const out: Res = { types: strings(r === name ? m.types : o.types) ?? [] };
    if (prefixes && prefixes.length) out.prefixes = prefixes;
    return out;
  }
  return undefined;
}

const TYPE_RE = /^[a-z][\w-]{0,30}$/i;

/** How a type's titles show: one video (a film, a live channel) or episodes (a series, a channel's videos…). */
const shownAs = (type: string): 'movie' | 'series' =>
  type === 'movie' || type === 'tv' || type === 'events' ? 'movie' : 'series';

/** The catalogs a row or a search can use: any type, needing nothing but (at most) a page or a search. */
function catalogsOf(m: J): Saved['catalogs'] {
  const out: NonNullable<Saved['catalogs']> = [];
  for (const v of Array.isArray(m.catalogs) ? m.catalogs : []) {
    const c = obj(v);
    const type = text(c.type);
    const id = text(c.id),
      name = text(c.name);
    if (!type || !TYPE_RE.test(type) || !id || !name) continue;
    // Its extras (the protocol's object form, or the older name lists), and which it cannot do without.
    const extra = (Array.isArray(c.extra) ? c.extra : []).map(obj);
    const takes = extra.map((e) => e.name).concat(strings(c.extraSupported) ?? []);
    const needs = extra
      .filter((e) => e.isRequired === true)
      .map((e) => e.name)
      .concat(strings(c.extraRequired) ?? [])
      .filter((n) => n !== 'skip');
    if (needs.some((n) => n !== 'search')) continue;
    out.push({
      type,
      id,
      name: name.slice(0, 80),
      ...(takes.indexOf('search') >= 0 || needs.length ? { search: true as const } : {}),
      ...(needs.length ? { searchOnly: true as const } : {}),
    });
    if (out.length >= MAX_CATALOGS) break;
  }
  return out.length ? out : undefined;
}

/** The add-on's base URL for `path` (its query, which may hold the user's keys, kept). */
function at(url: string, path: string): string {
  const u = url.replace(/[?#].*$/, '');
  return `${u.slice(0, -'/manifest.json'.length)}/${path}${url.slice(u.length)}`;
}

/** What an add-on is asked for a film or an episode: the type and the id, the first its resource takes of the
 *  title's IMDb id, its TMDB one (`tmdb:`) and its Kitsu one (`kitsu:`, anime only, looked up in anime.ts). */
async function videoId(
  q: TitleQuery,
  r: Res | undefined,
  source: string,
  signal: AbortSignal,
): Promise<{ type: string; vid: string } | undefined> {
  // A title of an add-on's own: the add-on whose list gave it, and any other that takes its ids.
  if (q.own) {
    const own = q.own;
    if (!r || r.types.indexOf(own.type) < 0) return undefined;
    if (own.source !== source && !r.prefixes?.some((p) => own.id.indexOf(p) === 0)) return undefined;
    if (q.type === 'movie') return { type: own.type, vid: own.id };
    const video = (await metaAt(own, signal)).videos.find((v) => v.season === q.season && v.episode === q.episode);
    return video ? { type: own.type, vid: video.id } : undefined;
  }
  const episode =
    q.type === 'movie' ? '' : typeof q.season === 'number' && q.episode ? `:${q.season}:${q.episode}` : undefined;
  if (!r || episode === undefined) return undefined;
  // An anime add-on may list only its own type.
  const type = r.types.indexOf(q.type) >= 0 ? q.type : r.types.indexOf('anime') >= 0 ? 'anime' : undefined;
  if (!type) return undefined;
  // Without prefixes an add-on takes IMDb ids, the protocol's own.
  const names = (family: string): boolean => !!r.prefixes?.some((p) => p === family || p === `${family}:`);
  const imdb = q.imdb && /^tt\d{1,15}$/.test(q.imdb) ? q.imdb : undefined;
  if (imdb && type === q.type && (!r.prefixes || r.prefixes.some((p) => imdb.indexOf(p) === 0)))
    return { type, vid: imdb + episode };
  if (q.tmdb && type === q.type && names('tmdb')) return { type, vid: `tmdb:${q.tmdb}${episode}` };
  const kitsu = names('kitsu') ? await kitsuOf(q, signal) : undefined;
  return kitsu ? { type, vid: kitsu } : undefined;
}

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  const url = claim.data.url!;
  const m = obj(await getJson(url, { signal, force: true, timeout: 15_000 }));
  const name = text(m.name);
  const key = text(m.id);
  if (!key || !name || !Array.isArray(m.resources))
    throw new SourceError('not-a-source', 'This link is not a Stremio add-on manifest.');
  const saved: Saved = { url, ...(resource(m, 'stream') ?? { types: [] }) };
  const subs = resource(m, 'subtitles');
  if (subs) saved.subs = subs;
  const meta = resource(m, 'meta');
  if (meta) saved.meta = meta;
  const catalogs = resource(m, 'catalog') && catalogsOf(m);
  if (catalogs) saved.catalogs = catalogs;
  const hints = obj(m.behaviorHints);
  // An add-on for adults says so in its manifest: its streams stay hidden with the adult content.
  if (hints.adult === true) saved.adult = true;
  if (hints.configurationRequired === true) saved.setup = true;
  if (hints.configurable === true) saved.configurable = true;
  return {
    name: name.slice(0, 80),
    // One that must be configured first is kept switched off: the link its configure page gives replaces it.
    ...(saved.setup ? { enabled: false } : {}),
    offers: offersOf(saved),
    // The manifest id: the same add-on whatever settings its link carries.
    key: key.slice(0, 200),
    save: (id) => secretSet(id, saved),
  };
}

/** A debrid service's "ready" mark in a stream's name: [RD+], [AD+]… (Torrentio), ⚡ (others). */
const READY_RE = /\[[A-Z]{2,3}\+\]|⚡/;
/** One the service must download first: [RD download], ⏳, "uncached". */
const WAITS_RE = /\[[A-Z]{2,3} ?download\]|⏳|\buncached\b|\bnot cached\b/i;
/** A torrent's seeders as add-ons write them: 👤 125 (Torrentio), 👥 125 (IlCorsaroViola), Seeders: 125. */
const SEEDERS_RE = /(?:👤|👥|🌱|\bseed(?:er)?s?\s*[:=]?)\s*(\d[\d,]{0,9})/i;

/** One add-on stream: the row the app lists, and what the player opens when it is picked (a torrent: through
 *  TorrServer, then). */
interface AddonStream {
  candidate: Candidate;
  stream: Stream;
  torrent?: Torrent;
  /** A YouTube video's id: its stream is asked for on play. */
  youtube?: string;
}

/** The player's YouTube stream request, where this build has one (set by the app). */
let youtube: YouTubeStream | undefined;
export function setYouTube(streams: YouTubeStream | undefined): void {
  youtube = streams;
}

const VIDEO_ID_RE = /^[\w-]{11}$/;
const YOUTUBE_LINK_RE =
  /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i;
/** The YouTube video a row offers: its ytId, or a youtube.com / youtu.be link (in url or externalUrl). */
export function youtubeIdOf(o: J): string | undefined {
  if (typeof o.ytId === 'string' && VIDEO_ID_RE.test(o.ytId.trim())) return o.ytId.trim();
  for (const link of [o.url, o.externalUrl]) {
    const m = typeof link === 'string' ? YOUTUBE_LINK_RE.exec(link.trim()) : null;
    if (m) return m[1];
  }
  return undefined;
}

// Answers are read only this far: an add-on that sends thousands of rows should not stall a slow TV.
const STREAM_ROWS = 300;
const SUBTITLE_ROWS = 200;

/** Whether `s` has whitespace, a control character or a backslash: a link like that is broken or crafted. */
function unsafeChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127 || c === 92) return true;
  }
  return /\s/.test(s);
}

/** The trimmed link when it is http(s) with a host: the only kind every player here can open by itself. */
function webLink(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const url = v.trim();
  return /^https?:\/\/[^/?#\s]/i.test(url) && !unsafeChars(url) ? url : undefined;
}

/** A link without its query and fragment, so a token there cannot pass for an extension. */
const pathOf = (url: string): string => url.replace(/[?#].*$/, '');

const extensionOf = (s: string | undefined): string | undefined => (s ? /\.([a-z0-9]{2,4})$/i.exec(s)?.[1] : undefined);

// Some add-ons send their project page as a stream, to tell the user something: a page, never a video.
const PAGE_HOST_RE = /^https?:\/\/(?:[^/?#]*\.)?(?:github\.com|githubusercontent\.com)(?:[:/?#]|$)/i;

/**
 * The link a stream plays: its url, else an externalUrl that names a media file. An externalUrl is meant for a browser
 * and is mostly a web page, but some add-ons put the video there.
 */
function linkOf(o: J): string | undefined {
  const external = webLink(o.externalUrl);
  const media = external && formatOfExt(extensionOf(pathOf(external))) !== 'other';
  const url = webLink(o.url) ?? (media ? external : undefined);
  return url && !PAGE_HOST_RE.test(url) ? url : undefined;
}

/** A header name as HTTP allows it (a token). */
const HEADER_NAME_RE = /^[\w!#$%&'*+.^`|~-]+$/;
/** A header value every player sends as it is: printable ASCII and tabs (Media3's OkHttp refuses any other). */
const HEADER_VALUE_RE = /^[\t\x20-\x7e]+$/;

/**
 * The request headers a stream needs, undefined when it needs none. The protocol's place is proxyHeaders.request; some
 * add-ons write them beside the link or in behaviorHints, so those count too, the protocol's place last so it wins. A
 * header that cannot go out as written is left out, not the stream: most streams play without it.
 */
function headersOf(o: J, hints: J): Record<string, string> | undefined {
  // Names are case-insensitive: a later "referer" replaces an earlier "Referer".
  const byName = new Map<string, [string, string]>();
  for (const from of [o.headers, hints.headers, obj(hints.proxyHeaders).request]) {
    for (const [rawName, rawValue] of Object.entries(obj(from))) {
      const name = rawName.trim();
      const value = typeof rawValue === 'string' ? rawValue.trim() : '';
      if (HEADER_NAME_RE.test(name) && HEADER_VALUE_RE.test(value)) byName.set(name.toLowerCase(), [name, value]);
    }
  }
  return byName.size ? Object.fromEntries(byName.values()) : undefined;
}

/** A torrent's format by its file name; TorrServer serves the file as it is (most are MKV). */
function torrentFormat(file: string | undefined): Format {
  const f = formatOfExt(extensionOf(file));
  return f === 'other' ? 'mkv' : f;
}

/** What a stream plays as. An add-on that does not flag a stream as not web-ready promises MP4 (H.264, AAC). */
function formatOf(url: string, file: string | undefined, hints: J): Format {
  const format = formatOfExt(extensionOf(file) ?? extensionOf(pathOf(url)));
  return format === 'other' && hints.notWebReady !== true ? 'mp4' : format;
}

/** One subtitle extension at the end of a file's name, which is not part of the release it was timed to. */
const SUBTITLE_EXT_RE = /\.(srt|sub|ass|ssa|vtt|txt|smi)$/i;
// Underscores part words here, so a plain \b would miss "English_SDH".
const SDH_WORD_RE = /(^|[^a-z0-9])(sdh|cc|hearing[\s._-]?impaired)(?![a-z0-9])/i;
const HI_END_RE = /[\s._(-]hi\)?$/i;

/** The add-on's subtitle files: http(s) only, SubRip unless the link ends in .vtt, the protocol's default. */
export function subtitlesOf(v: unknown): Subtitle[] {
  const rows = Array.isArray(v) ? v.slice(0, SUBTITLE_ROWS) : [];
  return rows.flatMap((row): Subtitle[] => {
    const o = obj(row);
    const url = webLink(o.url);
    return url ? [subtitleFile(url, o)] : [];
  });
}

/** One subtitle file of an add-on's list, its link already checked. */
function subtitleFile(url: string, o: J): Subtitle {
  // No label of its own is fine: the app names the language.
  const label = (text(o.label) ?? '').slice(0, 60);
  const language = text(o.lang);
  // The file's own name says best which release it was timed to; the title it is filed under comes second.
  const release = (text(o.subtitleFileName) ?? text(o.movieReleaseName) ?? '')
    .replace(SUBTITLE_EXT_RE, '')
    .slice(0, 200);
  const fps = typeof o.fpsMilli === 'number' ? o.fpsMilli / 1000 : 0;
  const sdh = SDH_WORD_RE.test(`${release} ${label}`) || HI_END_RE.test(release);
  return {
    url,
    label,
    format: /\.vtt$/i.test(pathOf(url)) ? 'vtt' : 'srt',
    ...(language ? { language } : {}),
    ...(release ? { release } : {}),
    ...(fps >= 1 && fps <= 240 ? { fps } : {}),
    ...(sdh ? { sdh: true } : {}),
    // OpenSubtitles' own field: 'h', found by the file's hash.
    ...(o.m === 'h' ? { exact: true } : {}),
  };
}

/**
 * The http(s) streams of one answer, in the add-on's order. `title` is the type and id asked ("movie/tt0133093").
 * Keys name the release, never the link: links carry tokens and descriptions carry seeders, both of which change from
 * one ask to the next, while saved keys (the last source and release used) must find the same release again.
 */
function streamsIn(answer: unknown, title: string): AddonStream[] {
  const rows = obj(answer).streams;
  if (!Array.isArray(rows)) return [];
  const found: AddonStream[] = [];
  const seen = new Map<string, number>();
  for (const row of rows.slice(0, STREAM_ROWS)) {
    const o = obj(row);
    const hints = obj(o.behaviorHints);
    // A YouTube video is a web page, not a stream: listed only where the player can ask YouTube for its stream.
    const video = youtubeIdOf(o);
    if (video && !youtube) continue;
    const torrent = !video && torrentsOn() ? torrentOf(o) : undefined;
    const url = torrent || video ? undefined : linkOf(o);
    if (!torrent && !video && !url) continue;
    const headers = url ? headersOf(o, hints) : undefined;

    const name = text(o.name);
    const description = text(o.description) ?? text(o.title);
    const file = text(hints.filename);
    const identity = `${name ?? ''}\n${file ?? text(o.infoHash) ?? text(hints.videoHash) ?? description ?? ''}`;
    const n = (seen.get(identity) ?? 0) + 1;
    seen.set(identity, n);
    // The same release listed twice still needs two keys, numbered in the answer's order.
    const key = `${title}/${fnv1a(identity).toString(36)}${n > 1 ? `#${n}` : ''}`;

    const format = video ? undefined : torrent ? torrentFormat(file) : formatOf(url!, file, hints);
    const candidate: Candidate = {
      key,
      // The release line: the player times subtitles to what this label says.
      label: description?.split('\n')[0]!.trim() || file || name || 'Stream',
      ...(format ? { format } : {}),
      sure: true,
    };
    const group = text(hints.bingeGroup);
    if (group) candidate.group = group;
    const hash = text(hints.videoHash);
    if (hash && /^[0-9a-f]{16}$/i.test(hash)) candidate.videoHash = hash.toLowerCase();
    // What the user's download service says of it, in the add-on's own words.
    const said = `${name ?? ''}\n${description ?? ''}`;
    if (hints.cached === true || READY_RE.test(name ?? '')) candidate.ready = true;
    else if (WAITS_RE.test(said)) candidate.waits = true;
    const seeders = torrent ? SEEDERS_RE.exec(said) : null;
    if (seeders) candidate.seeders = Number(seeders[1]!.replace(/,/g, ''));
    const size = typeof hints.videoSize === 'number' && hints.videoSize > 0 ? hints.videoSize : undefined;
    const container = containerOfName(file) ?? (url ? containerOfName(url) : undefined);
    described(
      candidate,
      fromText([name ?? '', description ?? '', file ?? ''].join('\n')),
      size ? { sizeBytes: size } : undefined,
      container ? { container } : undefined,
    );

    if (torrent || video) candidate.tags = [...(candidate.tags ?? []), torrent ? 'Torrent' : 'YouTube'];
    const stream: Stream = { url: url ?? '', format: format ?? 'other', live: false };
    if (headers) stream.headers = headers;
    const subtitles = subtitlesOf(o.subtitles);
    if (subtitles.length) stream.subtitles = subtitles;
    found.push({ candidate, stream, ...(torrent ? { torrent } : {}), ...(video ? { youtube: video } : {}) });
  }
  return found;
}

/**
 * An aggregator sorts streams on its server as its user set it up, so its order is the user's choice and is kept.
 * Known by its name (which the user may have changed) or by its link.
 */
const keepsOwnOrder = (name: string, url: string): boolean => /aiostreams/i.test(`${name} ${url}`);

const IMDB_RE = /^tt\d{1,15}$/;
const MAX_VIDEOS = 2000;
const webLinkOf = (v: unknown): string | undefined => {
  const s = text(v);
  return s && /^https?:\/\//i.test(s) ? s : undefined;
};
const yearOf = (o: J): number | undefined => {
  const y = /\b(19|20)\d{2}\b/.exec(text(o.releaseInfo) ?? String(o.year ?? ''));
  return y ? Number(y[0]) : undefined;
};

/** Its lists of live channels: the TV section's channels, grouped by list. */
const liveLists = (s: Saved): NonNullable<Saved['catalogs']> =>
  (s.catalogs ?? []).filter((c) => c.type === 'tv' && !c.searchOnly);
/** Channels of an add-on, at most: a page of 100 at a time. */
const MAX_CHANNELS = 1000;
/** A channel's id: its type and its own id, apart from a stream's key (`type/id/…`) by a prefix no type has. */
const CHANNEL_RE = /^ch:([a-z][\w-]*)\/(.+)$/i;

/** Whether the add-on gives the page of a title it names so. */
const hasMeta = (s: Saved, type: string, id: string): boolean =>
  !!s.meta && s.meta.types.indexOf(type) >= 0 && (!s.meta.prefixes || s.meta.prefixes.some((p) => id.indexOf(p) === 0));

/** A catalog page's titles in the add-on's order: those the public catalogs know (IMDb ids), and its own ones it
 *  gives a page of. */
function itemsOf(json: unknown, type: string, source: string, s: Saved): CatalogItem[] {
  const out: CatalogItem[] = [];
  for (const v of Array.isArray(obj(json).metas) ? (obj(json).metas as unknown[]).slice(0, MAX_ITEMS) : []) {
    const o = obj(v);
    const name = text(o.name);
    const metaId = text(o.id);
    const imdb = [text(o.imdb_id), metaId].find((x) => x && IMDB_RE.test(x));
    const own = !imdb && metaId && metaId.length <= 200 && hasMeta(s, type, metaId);
    if (!name || (!imdb && !own)) continue;
    const item: CatalogItem = imdb
      ? { imdb, type: shownAs(type), name: name.slice(0, 200) }
      : { own: { source, type, id: metaId! }, type: shownAs(type), name: name.slice(0, 200) };
    const poster = webLinkOf(o.poster);
    if (poster) item.poster = poster;
    const year = yearOf(o);
    if (year) item.year = year;
    out.push(item);
  }
  return out;
}

/** An add-on's page of a title: what it says of it, and its videos numbered (the add-on's seasons and episodes when
 *  each has them, else one season in release order, oldest first). */
function metaOf(json: unknown): AddonMeta {
  const m = obj(obj(json).meta);
  const name = text(m.name);
  if (!name) throw new SourceError('not-a-source', 'The add-on has no page for this title.');
  const raw = (Array.isArray(m.videos) ? m.videos : []).slice(0, MAX_VIDEOS).map(obj);
  const all = raw.flatMap((v): AddonVideo[] => {
    const id = text(v.id);
    if (!id) return [];
    const released = text(v.released);
    const day = released && /^\d{4}-\d{2}-\d{2}/.exec(released)?.[0];
    const still = webLinkOf(v.thumbnail);
    const overview = text(v.overview) ?? text(v.description);
    return [
      {
        id,
        season: typeof v.season === 'number' ? v.season : NaN,
        episode: typeof v.episode === 'number' ? v.episode : typeof v.number === 'number' ? v.number : NaN,
        name: (text(v.title) ?? text(v.name) ?? '').slice(0, 200),
        ...(overview ? { overview: overview.slice(0, 2000) } : {}),
        ...(still ? { still } : {}),
        ...(day ? { released: day } : {}),
      },
    ];
  });
  const numbered = all.every((v) => v.season >= 0 && v.episode >= 1);
  const videos = numbered
    ? all.sort((a, b) => a.season - b.season || a.episode - b.episode)
    : all
        .map((v, i) => ({ v, i }))
        .sort((a, b) => (a.v.released ?? '').localeCompare(b.v.released ?? '') || b.i - a.i)
        .map(({ v }, i) => ({ ...v, season: 1, episode: i + 1 }));
  const genres = strings(m.genres)?.slice(0, 5);
  const runtime = /(\d{1,3})\s*(?:min|m\b)/i.exec(text(m.runtime) ?? '');
  const rating = Number(text(m.imdbRating));
  const poster = webLinkOf(m.poster),
    background = webLinkOf(m.background),
    logo = webLinkOf(m.logo),
    description = text(m.description),
    year = yearOf(m);
  return {
    name: name.slice(0, 200),
    // A page with videos is a series, whatever its type; one without is played by its own id.
    type: videos.length && !(videos.length === 1 && videos[0]!.id === text(m.id)) ? 'series' : 'movie',
    videos: videos.length === 1 && videos[0]!.id === text(m.id) ? [] : videos,
    ...(poster ? { poster } : {}),
    ...(background ? { background } : {}),
    ...(logo ? { logo } : {}),
    ...(description ? { description: description.slice(0, 4000) } : {}),
    ...(year ? { year } : {}),
    ...(genres?.length ? { genres } : {}),
    ...(runtime ? { runtime: Number(runtime[1]) } : {}),
    ...(rating > 0 && rating <= 10 ? { rating } : {}),
  };
}

/** A saved add-on (a built-in one has no link stored). */
const savedOf = (id: string): Promise<Saved> =>
  BUILTIN[id]
    ? Promise.resolve(BUILTIN[id])
    : saved<Saved>(id, 'not-a-source', 'This add-on has no link stored. Add it again.');

/** The page of an add-on's own title, from the add-on whose list gave it; kept with its recent titles. */
async function metaAt(own: OwnId, signal: AbortSignal): Promise<AddonMeta> {
  const s = await savedOf(own.source);
  if (!hasMeta(s, own.type, own.id)) throw new SourceError('not-a-source', 'The add-on has no page for this title.');
  const url = at(s.url, `meta/${own.type}/${encodeURIComponent(own.id)}.json`);
  return memoRecent(
    own.source,
    `m:${own.type}/${own.id}`,
    async () => metaOf(await getJson(url, { signal, scope: own.source, timeout: 15_000 })),
    signal,
  );
}

/** What the player opens for a stream the add-on listed: a YouTube video through the player's request, a torrent
 *  through TorrServer, else its link. */
async function playable(hit: AddonStream, signal: AbortSignal): Promise<Stream> {
  if (hit.youtube) {
    const video = await youtube?.(hit.youtube, signal);
    if (!video) throw new StreamError('not-found', 'YouTube gives no stream for this video.');
    return { ...hit.stream, ...video, unlimited: true };
  }
  if (!hit.torrent) return hit.stream;
  const video = await playTorrent(hit.torrent, signal);
  return { ...video, ...(hit.stream.subtitles ? { subtitles: hit.stream.subtitles } : {}) };
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const addon = (): Promise<Saved> => savedOf(id);

  /** Asks the add-on for one title's streams, always over the network. */
  async function ask(type: string, vid: string, signal: AbortSignal): Promise<AddonStream[]> {
    const url = at((await addon()).url, `stream/${type}/${encodeURIComponent(vid)}.json`);
    return streamsIn(await getJson(url, { signal, scope: id, timeout: 15_000 }), `${type}/${vid}`);
  }

  async function find(q: TitleQuery, signal: AbortSignal): Promise<Candidate[]> {
    const s = await addon();
    const asked = await videoId(q, s, id, signal);
    if (!asked) return [];
    const { type, vid } = asked;
    const found = await memoRecent(id, `q:${type}/${vid}`, () => ask(type, vid, signal), signal);
    const list = found.map((o) => o.candidate);
    // Sorted on every find, never in the cache: an answer refreshed by stream() is sorted again too.
    return keepsOwnOrder(entry.name, s.url) ? list : best(list);
  }

  return {
    entry,
    async adult() {
      return (await addon()).adult === true;
    },
    async offers() {
      return offersOf(await addon());
    },
    async update(signal: AbortSignal) {
      const s = await addon();
      if (BUILTIN[id]) return offersOf(s);
      const p = await probe({ kind: 'stremio', score: 0, data: { url: s.url } }, signal);
      await p.save(id);
      forget(id);
      return p.offers!;
    },
    async configure() {
      const s = await addon();
      // Stremio's convention: the configure page sits next to the manifest (its query kept).
      return s.setup || s.configurable ? at(s.url, 'configure') : undefined;
    },
    find,
    asks: async (q: TitleQuery, signal: AbortSignal) => !!(await videoId(q, await addon(), id, signal)),
    async lookup(q: TitleQuery, signal: AbortSignal) {
      // Streams come per episode, so the first stands for the series; an empty one says nothing of the others.
      const episode = q.type === 'series' ? { ...q, season: 1, episode: 1, absolute: 1 } : q;
      // No id it takes: there is nothing to ask.
      if (!(await videoId(episode, await addon(), id, signal))) return undefined;
      if ((await find(episode, signal)).length) return true;
      return q.type === 'movie' ? false : undefined;
    },
    async subtitles(q: TitleQuery, signal: AbortSignal) {
      const s = await addon();
      const asked = await videoId(q, s.subs, id, signal);
      if (!asked) return [];
      const { type, vid } = asked;
      // The protocol's extra: the file's hash and size, for files made for it.
      const v = q.video;
      const extra = v ? `/videoHash=${v.hash}${v.size ? `&videoSize=${v.size}` : ''}` : '';
      const url = at(s.url, `subtitles/${type}/${encodeURIComponent(vid)}${extra}.json`);
      return memoRecent(
        id,
        `s:${type}/${vid}${extra}`,
        async () => subtitlesOf(obj(await getJson(url, { signal, scope: id, timeout: 15_000 })).subtitles),
        signal,
      );
    },
    async catalogs(): Promise<AddonCatalog[]> {
      return ((await addon()).catalogs ?? [])
        .filter((c) => !c.searchOnly)
        .map((c) => ({ key: `${c.type}/${c.id}`, name: c.name, type: shownAs(c.type) }));
    },
    async catalog(key: string, skip: number, signal: AbortSignal): Promise<CatalogItem[]> {
      const s = await addon();
      const c = (s.catalogs ?? []).find((x) => `${x.type}/${x.id}` === key && !x.searchOnly);
      if (!c) return [];
      const page = skip > 0 ? `/skip=${skip}` : '';
      const url = at(s.url, `catalog/${c.type}/${encodeURIComponent(c.id)}${page}.json`);
      return itemsOf(await getJson(url, { signal, scope: id, timeout: 15_000 }), c.type, id, s);
    },
    async search(query: string, signal: AbortSignal): Promise<CatalogItem[]> {
      const s = await addon();
      const words = query.trim().slice(0, 100);
      if (!words) return [];
      // Every list that takes a search, at once; one that fails gives nothing.
      const pages = await Promise.all(
        (s.catalogs ?? [])
          .filter((c) => c.search)
          .map((c) => {
            const url = at(
              s.url,
              `catalog/${c.type}/${encodeURIComponent(c.id)}/search=${encodeURIComponent(words)}.json`,
            );
            return getJson(url, { signal, scope: id, timeout: 15_000 }).then(
              (j) => itemsOf(j, c.type, id, s),
              () => [],
            );
          }),
      );
      if (signal.aborted) throw abortError();
      const seen = new Set<string>();
      return pages.flat().filter((i) => {
        const k = i.imdb ?? `${i.own!.type}/${i.own!.id}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    },
    meta: (type: string, metaId: string, signal: AbortSignal) => metaAt({ source: id, type, id: metaId }, signal),
    async channels(signal: AbortSignal) {
      const s = await addon();
      const lists = liveLists(s);
      if (!lists.length) return undefined;
      return memo(
        id,
        'channels',
        async () => {
          const byId = new Map<string, Channel>();
          for (const c of lists) {
            const listed = new Set<string>();
            for (let skip = 0; byId.size < MAX_CHANNELS;) {
              const page = skip > 0 ? `/skip=${skip}` : '';
              const url = at(s.url, `catalog/${c.type}/${encodeURIComponent(c.id)}${page}.json`);
              const answer = await getJson(url, { signal, scope: id, timeout: 15_000 }).catch((e: unknown) => {
                // An add-on made of files has no second page: what the first ones gave stays. Any other failure may
                // pass, so the list is not kept without its end.
                if (skip && e instanceof SourceError && e.reason === 'not-a-source') return undefined;
                throw e;
              });
              const metas = obj(answer).metas;
              const items = Array.isArray(metas) ? metas.map(obj) : [];
              const before = listed.size;
              for (const o of items) {
                const own = text(o.id),
                  name = text(o.name);
                const logo = webLinkOf(o.logo) ?? webLinkOf(o.poster);
                const key = own && `ch:${c.type}/${own}`;
                if (!key || !name || own.length > 200) continue;
                listed.add(key);
                if (byId.has(key)) continue;
                byId.set(key, { id: key, name: name.slice(0, 200), group: c.name, ...(logo ? { logo } : {}) });
              }
              // Lists come in pages of 100 at most: a shorter one is the last, and so is one with nothing new (an add-on
              // that gives its whole list whatever the page).
              if (items.length < 100 || listed.size === before) break;
              skip += items.length;
            }
          }
          return listOf(Array.from(byId.values()).slice(0, MAX_CHANNELS));
        },
        signal,
      );
    },
    async stream(key: string, signal: AbortSignal) {
      const channel = CHANNEL_RE.exec(key);
      const title = channel ?? /^([a-z][\w-]*)\/([^/]+)\//i.exec(key);
      if (!title) throw new StreamError('not-found', 'This stream is not from this add-on.');
      const type = title[1]!,
        vid = title[2]!;
      // Asked again every time: the link in the cached answer may hold a token that has expired.
      const fresh = await ask(type, vid, signal);
      const slot = `q:${type}/${vid}`;
      forget(id, slot);
      void memoRecent(id, slot, () => Promise.resolve(fresh));
      // A channel plays the add-on's first stream.
      const hit = channel ? fresh[0] : fresh.find((o) => o.candidate.key === key);
      if (!hit) throw new StreamError('not-found', 'The add-on no longer offers this stream.');
      const stream = await playable(hit, signal);
      // A live channel's stream never ends: the player shows it as live.
      return type === 'tv' ? { ...stream, live: true } : stream;
    },
  };
}
