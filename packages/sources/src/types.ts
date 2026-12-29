// Public contract of @monktv/sources. Every kind implements `Source`; the app never branches on `kind` and sees a
// credential only in the form that shows a source's own (sourceInput). Entry points (src/index.ts; README.md has the full list):
//   addSource(input, signal, replaceId?, twins?): Promise<Added>  probes API/playlist endpoints only, saves the secrets
//   removeSource(id): Promise<void>                           wipes the secrets and every stored blob of that source
//   sourceInput(entry): Promise<SavedInput>                   its link and sign-in, for its form
//   codeSignIn(signal): Promise<CodeSignIn>                   Plex's sign-in with a code, then the account's servers
//   openSource(entry): Promise<Source>                        lazy-loads the kind's module
//   offersOf(entry): Promise<Offers>                          what it gives, from the entry or its kind: no request
//   findAll(sources, query, signal, onResult: FindListener): Promise<void>  all in parallel, onResult once per source
//   onChannelsChanged(fn): () => void                         told when a sync replaced a source's channel pages
//   builtinAddons(), channelLabel(channel), foldText(text)    the built-in add-ons, a channel's shown name, search text
// Tests only (src/testing.ts, @monktv/sources/testing): listOf(channels): ChannelList, a list held in memory.
import type { Format, Stream, Subtitle } from '@monktv/player/types';

export type SourceKind = 'xtream' | 'm3u' | 'stalker' | 'jellyfin' | 'emby' | 'plex' | 'stremio';

/** What the app persists, in the user's order. Everything else (credentials, config, indexes) the package stores
 *  itself under keys that start with `src:<id>:` (kv) and `source:<id>` (secrets). */
export interface SourceEntry {
  id: string;
  kind: SourceKind;
  /** Shown to the user. Never contains a credential. */
  name: string;
  enabled: boolean;
  /** What it gives (saved when it was added; `offersOf` for an entry saved before). Holds no link. */
  offers?: Offers;
  /** What makes two entries the same source whatever their links (an add-on's manifest id); absent for the kinds
   *  without one, and for an add-on saved before it was kept. Never a credential. */
  key?: string;
}

/** What a source gives. Video ones are tried by Play in the user's order; the others only add to what plays
 *  (subtitles) or to Home (rows). */
export interface Offers {
  /** Films, episodes or channels to play. */
  video: boolean;
  channels?: boolean;
  films?: boolean;
  series?: boolean;
  subtitles?: boolean;
  /** Home rows (an add-on's catalogs). */
  rows?: number;
  /** It must be set up on its own page first (kept off until a link that needs nothing replaces it). */
  setup?: boolean;
  /** It has a page to set it up or change its options. */
  configurable?: boolean;
}

/** What the user typed or pasted: a playlist or panel URL, a Stremio manifest URL, a portal URL, a server URL. */
export interface SourceInput {
  url: string;
  user?: string;
  pass?: string;
  mac?: string;
  /** Optional XMLTV URL for a playlist or a panel, used instead of its own guide. Stored as a secret. */
  epg?: string;
  /** The user's answer to `needs: ['playlist']`: true, the link is a playlist; false, it is something else. A link
   *  that does not look like a list is never fetched before that answer (a video would open a stream). */
  playlist?: boolean;
  /** The kind the user chose: only that kind is tried (a playlist link of a panel, get.php with its login, still
   *  becomes that panel, as without a kind). Absent: every kind is detected. */
  kind?: SourceKind;
  /** A Plex server of the account that signed in (codeSignIn gives it whole). */
  plex?: PlexSignIn;
}

/** The account's token, the id it was given to, and the server chosen. Holds a credential: never shown, never logged. */
export interface PlexSignIn {
  token: string;
  client: string;
  server: string;
}

/** A sign-in made on the service's own page, with a code instead of a password (Plex). */
export interface CodeSignIn {
  /** What the user types there… */
  code: string;
  /** …at this address, as people write it ("plex.tv/link")… */
  page: string;
  /** …or the link that opens it with the code already in (the QR code, a button). */
  url: string;
  /** Asks the service until the user has signed in, then gives the servers of that account, each as addSource takes it.
   *  Undefined once the code has expired. */
  servers(signal: AbortSignal): Promise<Array<{ name: string; input: SourceInput }> | undefined>;
}

/** A saved source's link and sign-in, as its form shows them. */
export interface SavedInput extends SourceInput {
  /** The one link that holds it all, where `url` is not (a panel's playlist: its server and its sign-in). */
  whole?: string;
}

/** What a source may still need from the user before it can be checked. */
export type Need = 'user' | 'pass' | 'mac' | 'playlist';

/** Either a saved source, what the user still has to type for this kind, or the entry it would repeat (`twin`, nothing
 *  saved): the user replaces that one or keeps both. */
export type Added = { entry: SourceEntry } | { needs: Need[] } | { twin: SourceEntry };

export type SourceErrorReason =
  /** Wrong credentials. */
  | 'auth'
  /** The account or subscription has expired. */
  | 'expired'
  /** The server did not answer. */
  | 'unreachable'
  /** The URL is not something we can use. */
  | 'not-a-source'
  /** This build cannot talk to this server: CORS or mixed content on web. */
  | 'blocked-here'
  /** This kind of source needs request headers that the browser-based builds (web, Tizen, webOS, VIDAA, desktop)
   *  cannot send: Stalker portals. Samsung's player could send them for the stream, but the portal's own calls come
   *  from the page. */
  | 'app-only'
  /** find() only: the source's lists are not downloaded yet (its first sync is running, was stopped or failed). Never
   *  "not found": nothing was searched. */
  | 'not-ready';

/** How stream() builds a link. */
export interface StreamOptions {
  /** A past programme of the channel (catch-up). */
  catchup?: Programme;
  /** This device plays MPEG-TS (the player's support('ts') is 'yes'): a panel's live link, which serves both, is asked
   *  as MPEG-TS (a panel keeps counting an HLS session for seconds after the player stops), else as HLS. */
  ts?: boolean;
}

export class SourceError extends Error {
  readonly reason: SourceErrorReason;
  constructor(reason: SourceErrorReason, detail: string) {
    super(detail);
    this.name = 'SourceError';
    this.reason = reason;
  }
}

/** A title from the public catalog, as the sources see it. */
export interface TitleQuery {
  type: 'movie' | 'series';
  tmdb?: number;
  imdb?: string;
  /** Localized, original and alternative titles. */
  titles: string[];
  year?: number;
  season?: number;
  episode?: number;
  /** The episode's number counted from the series' first (seasons before it added up): anime add-ons number them so. */
  absolute?: number;
  /** A title of an add-on's own (an id the public catalogs do not know): the add-on whose list gave it, the type and
   *  the id it names it by. Add-ons that take such ids are asked by it (an episode by its video's id). */
  own?: OwnId;
  /** The file about to play, for subtitles made for it: its OpenSubtitles hash and size (Candidate.videoHash). */
  video?: { hash: string; size?: number };
}

/** An add-on's own name for a title. */
export interface OwnId {
  /** The source whose list gave it. */
  source: string;
  /** The add-on's type ('movie', 'series', 'channel', 'tv', 'anime'…). */
  type: string;
  id: string;
}

/** What is known of a candidate's video without opening it: read from its name and from the metadata its source sends
 *  (Xtream get_vod_info and episode info, Jellyfin MediaSources, an add-on's lines). Never a link or a credential. */
export interface MediaInfo {
  /** Lines, at a usual step: 2160 (4K), 1440, 1080, 720 or 480 (SD). */
  resolution?: number;
  release?: 'REMUX' | 'BluRay' | 'WEB-DL' | 'WEBRip' | 'HDTV' | 'CAM';
  /** 'HEVC', 'H264', 'AV1', 'VP9', 'MPEG2'. */
  videoCodec?: string;
  hdr?: 'DV' | 'HDR10+' | 'HDR10' | 'HLG' | 'HDR';
  /** The main audio track: 'Atmos', 'TrueHD Atmos', 'TrueHD','DTS-HD MA', 'DTS', 'EAC3', 'AC3', 'AAC'… */
  audio?: string;
  /** Its channels (6 for 5.1). */
  channels?: number;
  /** Audio languages, upper-case codes as named ('ITA', 'ENG', 'MULTI'). */
  languages?: string[];
  /** Subtitle languages. */
  subtitles?: string[];
  sizeBytes?: number;
  /** kbit/s. */
  bitrate?: number;
  /** File type: 'MKV', 'MP4', 'TS', 'AVI', 'HLS'. */
  container?: string;
}

export interface Candidate extends MediaInfo {
  /** Opaque and stable across syncs for the same release (never built from a URL). Never contains a credential. */
  key: string;
  /** Full release or stream name. */
  label: string;
  /** Display chips of the fields above in a fixed order (core/media chipsOf), e.g. ['4K', 'HDR10', 'HEVC', 'EAC3 5.1',
   *  'ITA', 'MKV', '12.3 GB']. */
  tags?: string[];
  format?: Format;
  /** Same release family for the next episode (Stremio bingeGroup, provider series id). */
  group?: string;
  /** The file's OpenSubtitles hash, when its add-on gives it: subtitles made for this very file are asked by it. */
  videoHash?: string;
  /** Ready at once on the user's download service (a debrid service's cache). */
  ready?: boolean;
  /** The user's download service must fetch it first: playing it starts that download. Listed last, never played on
   *  its own. */
  waits?: boolean;
  /** A torrent's seeders, as its add-on counted them. */
  seeders?: number;
  /** Matched by id with an equal title or an equal year (providers mis-tag ids), or by exact title and year. Only sure
   *  candidates are played automatically. */
  sure: boolean;
}

export interface Channel {
  /** Stable across syncs and across the Xtream → M3U fallback. User state uses `live:<source>:<id>`. */
  id: string;
  name: string;
  number?: number;
  logo?: string;
  group?: string;
  /** Days of catch-up the provider keeps. */
  catchupDays?: number;
  adult?: boolean;
  /** Where it is in its source's list as read (ChannelList); another sync may move it. */
  pos?: number;
}

/** A source's channels as its last sync stored them: counts, categories, numbers and runs
 *  in memory, the channels themselves read from storage page by page (a few pages kept). A sync gives a new one. */
export interface ChannelList {
  /** Channels, in the provider's order: positions 0 … count − 1. */
  readonly count: number;
  /** Category names in the order their first channel comes; 0 is '' (no category). */
  readonly groups: readonly string[];
  /** Per bucket (category index * 2, + 1 for its adult channels): how many channels, how many keep catch-up, the
   *  first one's position (−1 none), and the provider tag every one of them has ('' when not all have the same). */
  readonly buckets: {
    readonly count: Int32Array;
    readonly catchup: Int32Array;
    readonly first: Int32Array;
    readonly tag: readonly string[];
  };
  /** The list as runs of one bucket: [bucket, length] pairs in position order. */
  readonly runs: Int32Array;
  bucketAt(pos: number): number;
  /** Positions of the channels with this number (the provider's, else position + 1), in order. */
  withNumber(n: number): number[];
  /** The channel at a position when its page is in memory; undefined until `read`. */
  peek(pos: number): Channel | undefined;
  /** Reads the page that holds a position (a few are kept); undefined when the list was replaced since. */
  read(pos: number): Promise<Channel | undefined>;
  /** Positions of these channel ids (−1 absent), from a small index: no page is read. */
  find(ids: readonly string[]): Promise<number[]>;
  /**
   * Channels whose number is `text`, or whose name has every word of it (foldText): rank 0 the number, 1 the name (or
   * the name without its provider tag) is the text, 2 starts with it, 3 a word starts with each word, 4 contains each.
   * Best rank first, list order inside a rank, at most `limit` (each rank capped at `limit` too); `keep` filters
   * positions. Scans a folded copy of the names, kept until a minute after the last search. Throws AbortError.
   */
  search(text: string, limit: number, keep: (pos: number) => boolean, signal: AbortSignal): Promise<ChannelMatch[]>;
}

export interface ChannelMatch {
  channel: Channel;
  rank: number;
}

export interface Programme {
  /** Epoch seconds. */
  start: number;
  end: number;
  title: string;
}

/** A programme found by Guide.search. */
export interface GuideHit {
  /** This source's channels that air it (they share one guide block and shift), in list order. */
  channelIds: string[];
  programme: Programme;
  /** 0 the title equals the text; 1 starts with it; 2 a word starts with each word of it; 3 contains every word. */
  rank: 0 | 1 | 2 | 3;
}

/** A source's saved guide. Programmes stay in storage: a channel's are read with the page that holds them (a few pages
 *  kept), so `nowNext` and `window` answer undefined until `load` has read them. */
export interface Guide {
  /** Reads the programmes of these channels into memory; resolves once they are, or once their page is found gone (a
   *  sync replaced the guide: they stay unread). */
  load(channelIds: readonly string[]): Promise<void>;
  /** On air at `at` (epoch seconds), and the next one; undefined until loaded. */
  nowNext(channelId: string, at: number): [Programme | undefined, Programme | undefined] | undefined;
  /** Programmes overlapping [from, to), in order; undefined until loaded. */
  window(channelId: string, from: number, to: number): Programme[] | undefined;
  /**
   * Programmes overlapping [from, to) whose title has every word of `text` (foldText: no case, accents or punctuation;
   * every script kept). Best rank first, then on air at `from`, then start; at most `limit`. Text under 2 folded
   * characters: []. `keep`, if given, drops a programme before the limit counts it. The first call reads the stored guide once, yielding as it goes, and keeps the programmes of the
   * window with their folded titles until a minute after the last search; at most 300 000 programmes are kept (the
   * rest is left out). Throws AbortError when `signal` aborts.
   */
  search(
    text: string,
    from: number,
    to: number,
    limit: number,
    signal: AbortSignal,
    keep?: (p: Programme) => boolean,
  ): Promise<GuideHit[]>;
  /** The description of the channel's programme that starts at `start` (as nowNext and window give it), read from
   *  storage: the guide keeps none in memory. Undefined when it has none. */
  description(channelId: string, start: number): Promise<string | undefined>;
}

/** What the provider counts on an account right now. */
export interface InUse {
  /** Streams it counts as open, one closed seconds ago included: nothing tells ours from someone else's. */
  active: number;
  /** Streams it allows at once. */
  max: number;
}

/** The account behind a source, as its last sync or Play saw it. Holds no credential. */
export interface Account {
  /** Epoch seconds when the subscription ends. */
  expires?: number;
  /** Streams the account allows at once. */
  connections?: number;
}

export interface Source {
  readonly entry: SourceEntry;
  /** The account allows a fixed number of streams at once (IPTV): a refusal may mean it is in use elsewhere. */
  readonly limited?: boolean;
  /** Candidates for a movie or an episode, best first (core/media best: sure, resolution, release, size, the provider's
   *  order; an aggregator add-on's own order). Opens no stream. Throws SourceError 'not-ready' at once while a
   *  source that keeps lists has none stored yet. */
  find(query: TitleQuery, signal: AbortSignal): Promise<Candidate[]>;
  /** Whether it has anything to ask for this title (an add-on: an id it takes); absent: always. */
  asks?(query: TitleQuery, signal: AbortSignal): Promise<boolean>;
  /** Whether it holds the film or series (no episode), from what is stored on the device: its lists' index by TMDB id
   *  and by the query's names. True may be another title of the same name; false is sure. Undefined while no list is
   *  stored. Never a request, never a stream: kinds that could tell only over the network leave it out (unknown). */
  has?(query: TitleQuery): Promise<boolean | undefined>;
  /** The same for kinds that must ask their server (an add-on's list of streams, a server's items): metadata only, never
   *  a stream, so only for the one title the user rests on. A series is asked as its first episode where that is all
   *  the server answers for (an add-on): none there is undefined, and so is a title without the id it is asked by.
   *  Kinds with `has` leave it out. */
  lookup?(query: TitleQuery, signal: AbortSignal): Promise<boolean | undefined>;
  /**
   * Builds the stream for a candidate key or a channel id, now. Call it only inside the `resolve` given to
   * `playback.open`, so the previous stream is already closed (Stalker creates its single-use link here). Asks nothing
   * about the account. Throws StreamError ('refused', 'not-found', ...); in every kind a refused or expired login is
   * 'refused', and any other source error ends the open as 'network' (the Play walk's next source). Opens no stream.
   */
  stream(key: string, signal: AbortSignal, opts?: StreamOptions): Promise<Stream>;
  /**
   * How many streams the account has open, as the provider counts them: one API call, never a stream. Call it only
   * inside `resolve`, before `stream()`, so this device's own stream is already closed (a provider may still count it
   * for seconds). Undefined when the provider does not say. Throws StreamError 'refused' for a rejected or expired
   * login; anything else ends the open as 'network'. Only kinds whose API reports it offer it (Xtream).
   */
  inUse?(signal: AbortSignal): Promise<InUse | undefined>;
  /** Live channels from the local index; undefined when no list is stored. */
  channels?(signal: AbortSignal): Promise<ChannelList | undefined>;
  /** The guide saved by the last sync. */
  guide?(signal: AbortSignal): Promise<Guide | undefined>;
  /** What the last sync found of the guide: where it came from, whether it loaded, how much it covers. Undefined
   *  before a sync that recorded it, or when the source has no channels. Only kinds that offer `setGuide`. */
  guideStatus?(): Promise<GuideStatus | undefined>;
  /** Sets the XMLTV link used instead of the source's own guide ('' goes back to its own). Stored as a secret; the next
   *  sync reads it. Only kinds that have a guide offer it. */
  setGuide?(url: string): Promise<void>;
  /** Minutes added to every programme of this source's guide (a guide in the wrong time zone); 0 by default. Kinds
   *  with a guide offer it. Catch-up uses the shifted times. */
  guideShift?(): Promise<number>;
  /** Saved at once, rounded to 30 minutes, at most 12 hours either way; `guide()` then returns the shifted guide. No
   *  sync needed. */
  setGuideShift?(minutes: number): Promise<void>;
  account?(): Promise<Account | undefined>;
  /** Everything this source offers is for adults (a Stremio add-on that says so): hidden with adult content. */
  adult?(): Promise<boolean>;
  /** Subtitle files for a film or an episode, whichever source plays it (a Stremio add-on with subtitles). One request
   *  to the add-on, never a stream; [] when it has none for this title. */
  subtitles?(query: TitleQuery, signal: AbortSignal): Promise<Subtitle[]>;
  /** What it gives, as its stored data says (for entries saved without `offers`). */
  offers?(): Promise<Offers>;
  /** Reads what it gives again from its stored link (an add-on's manifest: one request, never a stream) and keeps it.
   *  Only kinds without a sync offer it. */
  update?(signal: AbortSignal): Promise<Offers>;
  /** The page that sets it up (a Stremio add-on's configure page). It may hold the user's keys: open it on this
   *  device or show it as a code, never send it elsewhere. Undefined when it has none. */
  configure?(): Promise<string | undefined>;
  /** The lists it offers (a Stremio add-on's catalogs). */
  catalogs?(): Promise<AddonCatalog[]>;
  /** A page of a list, from `skip`. */
  catalog?(key: string, skip: number, signal: AbortSignal): Promise<CatalogItem[]>;
  /** Its lists' answers to a search (the lists that take one), [] when none does. */
  search?(query: string, signal: AbortSignal): Promise<CatalogItem[]>;
  /** The page of one of its own titles (`own.type`, `own.id`). Throws SourceError 'not-a-source' when it has none. */
  meta?(type: string, id: string, signal: AbortSignal): Promise<AddonMeta>;
  /** Refreshes lists, the VOD match index and the guide. Never opens a stream. `progress` hears how far it is, at most
   *  4 times a second. */
  sync?(signal: AbortSignal, progress?: (p: SyncProgress) => void): Promise<void>;
}

/** Where a source's guide links came from: the user's own link, the panel's (Xtream's xmltv.php), the playlist's
 *  header (url-tvg, x-tvg-url), or none at all. */
export type GuideFrom = 'user' | 'panel' | 'playlist' | 'none';

/** Why a sync got no guide from its links: the server said there is none (404), refused it (401/403), could not be
 *  reached or failed, did not answer in time, is not reachable from this browser, sent something that is not XMLTV,
 *  an XMLTV with no programmes, programmes only for other channels, or only programmes that are over. */
export type GuideError =
  | 'not-found'
  | 'refused'
  | 'unreachable'
  | 'timeout'
  | 'blocked'
  | 'format'
  | 'empty'
  | 'unmatched'
  | 'old';

/** What the last sync found of a source's guide. Never holds a link. */
export interface GuideStatus {
  from: GuideFrom;
  /** The source has a guide of its own (what it goes back to when the user's link is removed). */
  own: boolean;
  /** Why this sync got no guide from its links (absent when it got one, or had none to try). */
  error?: GuideError;
  /** The guide in use: this sync's, else the one an earlier sync stored. Channels with programmes, of the channels in
   *  the list then; the day most of them reach (epoch seconds); when it was stored (ms). */
  guide?: { matched: number; channels: number; until: number; at: number };
}

/** What a sync works on: the account, a playlist holding every list (M3U), one list, or the guide. */
export type SyncList = 'account' | 'playlist' | 'live' | 'movies' | 'series' | 'guide';

/** How far a sync is. Never holds a link or a credential. */
export interface SyncProgress {
  list: SyncList;
  /** Storing what downloaded (else downloading it). */
  saving: boolean;
  /** Items found so far (channels, films, series, playlist entries, programmes); rows stored while saving. */
  count: number;
  /** Their total, when known (always while saving). */
  total?: number;
  /** Bytes received of the download at hand. */
  bytes: number;
  /** Its length, when the server gave one that can be trusted. */
  size?: number;
  /** 0–1 over the whole sync; never goes back. */
  ratio: number;
}

/** A list an add-on offers: a Home row of its own. */
export interface AddonCatalog {
  /** Opaque, stable for the add-on. */
  key: string;
  name: string;
  /** How its titles show: a film (one video, also a live channel) or a series (episodes, also a channel's videos). */
  type: 'movie' | 'series';
}

/** A title of an add-on's list or search: one the public catalogs know by its IMDb id (`imdb`), or one of the
 *  add-on's own (`own`), whose page comes from the add-on (`Source.meta`). */
export interface CatalogItem {
  imdb?: string;
  own?: OwnId;
  type: 'movie' | 'series';
  name: string;
  poster?: string;
  year?: number;
}

/** An add-on the Stremio community lists (`communityAddons`), to add with its link. */
export interface CommunityAddon {
  name: string;
  /** Its manifest link (no settings of the user's: the add-on's public one). */
  url: string;
  description?: string;
  logo?: string;
  /** Its types as it names them ('movie', 'series', 'channel', 'tv'…). */
  types: string[];
  /** It must be set up on its own page first. */
  setup?: boolean;
}

/** An add-on's page of one of its own titles. */
export interface AddonMeta {
  name: string;
  type: 'movie' | 'series';
  poster?: string;
  background?: string;
  logo?: string;
  description?: string;
  year?: number;
  genres?: string[];
  /** Minutes. */
  runtime?: number;
  /** 0..10. */
  rating?: number;
  /** Its episodes or videos in order, numbered: by the add-on's season and episode, else one season in its order. */
  videos: AddonVideo[];
}

export interface AddonVideo {
  /** What add-ons are asked by for this episode. */
  id: string;
  season: number;
  episode: number;
  name: string;
  overview?: string;
  still?: string;
  /** ISO date. */
  released?: string;
}

/** `unasked`: the source has nothing to ask for this title (an add-on that takes none of its ids). */
export type FindResult = { candidates: Candidate[]; unasked?: true } | { error: SourceError };

/** Called by findAll exactly once per source: candidates, an error, or a timeout ('unreachable'). */
export type FindListener = (source: Source, result: FindResult) => void;
