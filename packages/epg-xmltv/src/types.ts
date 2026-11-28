// Contract types of @tuo/epg-xmltv, transcribed from pkg-design/w3/DESIGN.md §2.5 (EPG part). The function signature
// `ingestXmltv` is transcribed in src/index.ts. Helper types named by DESIGN but not spelled out (GunzipLike,
// ChannelNameIndex) are small structural types below.
import type { ByteReaderLike, EpgProgram } from '@tuo/source-core';

export type { ByteReaderLike, EpgProgram };

// ── §2.5 (SAX through src/sax.ts so htmlparser2 can be swapped for sax, J2) ──

export interface XmltvLimits { channels: 100_000; programmes: 2_000_000; fieldBytes: 65_536; depth: 32; perChannel: 400 } // R-iptvapps §2
export interface EpgSink { channel(id: string, names: readonly string[], icon?: string): void;
                           programmes(batch: readonly EpgProgram[]): void | Promise<void> }

// ── Helper types (named by DESIGN, shapes chosen by w0-scaffold) ────────────

/** Options of ingestXmltv (DESIGN §2.5 inline type, named). */
export interface IngestXmltvOptions { owned: ReadonlySet<string>; window: [number, number];
  gunzip?: () => Promise<GunzipLike>; nameIndex?: ChannelNameIndex; limits?: XmltvLimits }
/** Result of ingestXmltv (DESIGN §2.5 inline type, named). */
export interface IngestXmltvResult { channels: number; programmes: number; dropped: number; capped: boolean }

/** Streaming gunzip as a reader transform: compressed bytes in, decompressed bytes out.
 *  Implemented over fflate's streaming `Gunzip` or the native `DecompressionStream('gzip')` (./gunzip). */
export interface GunzipLike { (compressed: ByteReaderLike): ByteReaderLike }

/** Result of matching XMLTV display names against the source's channel names (§5.6 thresholds). */
export interface ChannelNameMatch { idx: number; score: number; kind: 'auto' | 'suggest' }
/** Name index over the source's live channels: auto ≥ 0.92, suggest ≥ 0.74, a number mismatch never matches. */
export interface ChannelNameIndex { match(xmltvNames: readonly string[]): ChannelNameMatch | undefined }
