// Kinds of source. `detect` is pure and light (no request, no heavy import); everything else of a kind is loaded with
// import() only when a source of that kind is added or opened.
import type { Need, Offers, SavedInput, Source, SourceEntry, SourceInput, SourceKind } from '../types';
import { detectJellyfin } from '../jellyfin/detect';
import { detectM3u } from '../m3u/detect';
import { detectPlex } from '../plex/detect';
import { platform } from '@monktv/platform';
import { detectStalker } from '../stalker/detect';
import { detectStremio } from '../stremio/detect';
import { detectXtream } from '../xtream/detect';

/** What a kind recognized in the input, without any request. */
export interface Claim {
  kind: SourceKind;
  /** Claims are tried from the highest score down. */
  score: number;
  /** Fields the user still has to type before this kind can be tried. */
  needs?: Need[];
  /** Kind-specific; holds credentials, so it is never logged. */
  data: Record<string, string>;
}

export interface Probed {
  /** What the server turned out to be, when not the claim's kind (Emby answers Jellyfin's probe). */
  kind?: SourceKind;
  /** Display name (never a credential). */
  name: string;
  /** false: kept switched off (a Stremio add-on that must be configured first). */
  enabled?: false;
  /** What it gives, when it depends on the source (else the kind's). */
  offers?: Offers;
  /** SourceEntry.key: the same source behind another link. */
  key?: string;
  /** Stores what the source needs under `id`. Called only after the probe passed. */
  save(id: string): Promise<void>;
}

interface KindModule {
  /** Checks the claim with API or playlist requests only (never a stream). Throws SourceError. */
  probe(claim: Claim, signal: AbortSignal): Promise<Probed>;
  open(entry: SourceEntry): Source;
  /** What addSource() took for the saved source `id` (sourceInput). */
  input(id: string): Promise<SavedInput>;
}

export interface Kind {
  detect(input: SourceInput, url: string): Claim[];
  /** What every source of this kind gives; absent when each says (its probe, Source.offers). */
  offers?: Offers;
  /** Whether this build can add and use it (addSource refuses it as 'app-only' where not, before any request or
   *  import); absent: always. */
  available?(): boolean;
  load(): Promise<KindModule>;
}

/** A server of the user's own films and series. */
const LIBRARY: Offers = { video: true, films: true, series: true };
const IPTV: Offers = { video: true, channels: true, films: true, series: true };

export const kinds: Record<SourceKind, Kind | undefined> = {
  xtream: { detect: detectXtream, load: () => import('../xtream'), offers: IPTV },
  m3u: { detect: detectM3u, load: () => import('../m3u'), offers: { video: true, channels: true } },
  stalker: {
    detect: detectStalker,
    load: () => import('../stalker'),
    offers: IPTV,
    // Portals need request headers that the browser-based builds cannot send.
    available: () => !platform.webSecurity,
  },
  jellyfin: {
    detect: detectJellyfin,
    load: () => import('../jellyfin'),
    offers: LIBRARY,
  },
  // Found by Jellyfin's probe, and opened by the same code.
  emby: { detect: () => [], load: () => import('../jellyfin'), offers: LIBRARY },
  plex: { detect: detectPlex, load: () => import('../plex'), offers: LIBRARY },
  stremio: { detect: detectStremio, load: () => import('../stremio') },
};
