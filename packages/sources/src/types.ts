// Public contract of @monktv/sources. Every kind implements `Source`; the app never branches on `kind` and never sees a
// credential. Entry points (src/index.ts):
//   addSource(input, signal, replaceId?): Promise<Added>      probes API/playlist endpoints only, saves the secrets
//   removeSource(id): Promise<void>                           wipes the secrets and every stored blob of that source
//   openSource(entry): Promise<Source>                        lazy-loads the kind's module
//   findAll(sources, query, signal, onResult: FindListener): Promise<void>  all in parallel, onResult once per source
import type { Format, Stream } from '@monktv/player/types';

export type SourceKind = 'xtream' | 'm3u' | 'stalker' | 'jellyfin' | 'stremio';

/** What the app persists, in the user's order. Everything else (credentials, config, indexes) the package stores
 *  itself under keys that start with `src:<id>:` (kv) and `source:<id>` (secrets). */
export interface SourceEntry {
  id: string;
  kind: SourceKind;
  /** Shown to the user. Never contains a credential. */
  name: string;
  enabled: boolean;
}

/** What the user typed or pasted: a playlist or panel URL, a Stremio manifest URL, a portal URL, a server URL. */
export interface SourceInput {
  url: string;
  user?: string;
  pass?: string;
  mac?: string;
  /** Optional XMLTV URL for an M3U. Stored as a secret. */
  epg?: string;
}

/** Either a saved source, or what the user still has to type for this kind. */
export type Added = { entry: SourceEntry } | { needs: Array<'user' | 'pass' | 'mac'> };

export type SourceErrorReason =
  /** Wrong credentials. */
  | 'auth'
  /** The account or subscription has expired. */
  | 'expired'
  /** The server did not answer. */
  | 'unreachable'
  /** The URL is not something we can use. */
  | 'not-a-source'
  /** This build cannot talk to this server: CORS, mixed content or required headers on web. */
  | 'blocked-here'
  /** A Stremio add-on without streams (catalog only). */
  | 'no-streams';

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
}

export interface Candidate {
  /** Opaque and stable across syncs for the same release (never built from a URL). Never contains a credential. */
  key: string;
  /** Full release or stream name. */
  label: string;
  /** Display chips in reading order, e.g. ['4K', 'HDR', 'EAC3', 'ITA', '12.3 GB']. */
  tags?: string[];
  format?: Format;
  /** Same release family for the next episode (Stremio bingeGroup, provider series id). */
  group?: string;
  /** Matched by id with an equal title (providers mis-tag ids), or by exact title and year. Only sure candidates are
   *  played automatically. */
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
}

export interface Programme {
  /** Epoch seconds. */
  start: number;
  end: number;
  title: string;
  description?: string;
}

export interface Guide {
  /** On air at `at` (epoch seconds), and the next one. */
  nowNext(channelId: string, at: number): [Programme | undefined, Programme | undefined];
  /** Programmes overlapping [from, to), in order. */
  window(channelId: string, from: number, to: number): Programme[];
}

export interface Source {
  readonly entry: SourceEntry;
  /** Candidates for a movie or an episode, best first. Waits for the first sync if it is still running. Opens no
   *  stream. */
  find(query: TitleQuery, signal: AbortSignal): Promise<Candidate[]>;
  /**
   * Builds the stream for a candidate key or a channel id, now. Call it only inside the `resolve` given to
   * `playback.open`, so the previous stream is already closed (Stalker creates its single-use link here; Xtream checks
   * the account is not full here). Throws StreamError ('refused', 'not-found', ...). Opens no stream.
   */
  stream(key: string, signal: AbortSignal, catchup?: Programme): Promise<Stream>;
  /** Live channels from the local index. */
  channels?(signal: AbortSignal): Promise<Channel[]>;
  /** The guide saved by the last sync. */
  guide?(signal: AbortSignal): Promise<Guide | undefined>;
  /** Refreshes lists, the VOD match index and the guide. Never opens a stream. */
  sync?(signal: AbortSignal, progress?: (done: number, total?: number) => void): Promise<void>;
}

export type FindResult = { candidates: Candidate[] } | { error: SourceError };

/** Called by findAll exactly once per source: candidates, an error, or a timeout ('unreachable'). */
export type FindListener = (source: Source, result: FindResult) => void;
