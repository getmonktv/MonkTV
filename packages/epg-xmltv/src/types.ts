// Contract types of @monktv/epg-xmltv, transcribed from docs/design/iptv-app.md §2.5 (EPG part). The function signature
// `ingestXmltv` is in src/ingest.ts. Helper types named by DESIGN but not spelled out (GunzipLike, ChannelNameIndex)
// are small structural types below.
import type { ByteReaderLike, EpgProgram } from '@monktv/source-core';

export type { ByteReaderLike, EpgProgram };

// ── §2.5 (SAX through src/sax.ts so the XML parser can be swapped for sax, J2) ──

/** Ingest caps (R-iptvapps §2). DESIGN writes the defaults as literal types; here they are numbers so tests and
 *  device classes can pass smaller caps. The defaults live in `XMLTV_LIMITS`. */
export interface XmltvLimits {
  /** `<channel>` elements; above it the ingest stops (`capped`). */
  channels: number;
  /** Accepted programmes (owned and inside the window); above it the ingest stops (`capped`). */
  programmes: number;
  /** Longest kept text field (display-name, title, desc, icon src) in UTF-16 code units; longer ones are cut (`capped`). */
  fieldBytes: number;
  /** Element nesting depth; deeper documents stop the ingest (`capped`). */
  depth: number;
  /** Accepted programmes per channel; further ones are dropped (`capped`), the ingest goes on. */
  perChannel: number;
}

export interface EpgSink {
  /** Every `<channel>`: normalized id (trim + lowercase), display names in document order, first icon. `match` is
   *  set when `nameIndex` was given and the channel is not owned (auto matches are ingested like owned ids). */
  channel(id: string, names: readonly string[], icon?: string, match?: ChannelNameMatch): void;
  /** Batches of at most 1,000 programmes, deduped per channel, sorted by start within a channel. `desc` is cold:
   *  the store keeps it apart from the hot window arrays. */
  programmes(batch: readonly EpgProgram[]): void | Promise<void>;
}

// ── Helper types (named by DESIGN, shapes chosen by w0-scaffold) ────────────

/** Options of ingestXmltv (DESIGN §2.5 inline type, named, plus the §5.6 per-channel shift and the filler list). */
export interface IngestXmltvOptions {
  /** Owned epg ids (normalized trim + lowercase; normalized again here). Other channels' programmes are skipped while parsing. */
  owned: ReadonlySet<string>;
  /** [from, to) in UTC epoch seconds; programmes that do not intersect it are dropped (times are never trimmed). */
  window: [number, number];
  /** Called once when the body starts with the gzip magic 1F 8B. */
  gunzip?: () => Promise<GunzipLike>;
  /** EPG name matcher over the source's channels: auto matches of unowned channels are ingested too. */
  nameIndex?: ChannelNameIndex;
  limits?: Partial<XmltvLimits>;
  /** Per-channel shift in minutes (tvg-shift, per-source offset), added to start and stop. Called once per channel. */
  shift?: (ch: string) => number;
  /** Filler titles to drop (case-insensitive, trimmed). Default `DEFAULT_FILLERS`. */
  fillers?: readonly string[];
}
/** Result of ingestXmltv (DESIGN §2.5 inline type, named). `programmes` = delivered to the sink; `dropped` = owned
 *  programmes that were not delivered (bad time, no title, outside the window, duplicate, overlap, filler, per-channel cap). */
export interface IngestXmltvResult { channels: number; programmes: number; dropped: number; capped: boolean }

/** Streaming gunzip as a reader transform: compressed bytes in, decompressed bytes out.
 *  Implemented over fflate's streaming `Gunzip` or the native `DecompressionStream('gzip')` (./gunzip). */
export interface GunzipLike { (compressed: ByteReaderLike): ByteReaderLike }

/** Result of matching XMLTV display names against the source's channel names (§5.6 thresholds). */
export interface ChannelNameMatch { idx: number; score: number; kind: 'auto' | 'suggest' }
/** Name index over the source's live channels: auto ≥ 0.92, suggest ≥ 0.74, a number mismatch never matches. */
export interface ChannelNameIndex { match(xmltvNames: readonly string[]): ChannelNameMatch | undefined }
