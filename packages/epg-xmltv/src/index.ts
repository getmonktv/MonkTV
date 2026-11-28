// @tuo/epg-xmltv root entry (DESIGN §2.5, §5.6). Skeleton (w0-scaffold): types are final, functions throw.
// The root never imports fflate; htmlparser2 is imported only by src/sax.ts (added by w2-epg-xmltv).
import type { ByteReaderLike } from '@tuo/source-core';
import type { ChannelNameIndex, EpgSink, GunzipLike, XmltvLimits } from './types';

export * from './types';

export function ingestXmltv(body: ByteReaderLike, sink: EpgSink, o: { owned: ReadonlySet<string>; window: [number, number];
  gunzip?: () => Promise<GunzipLike>; nameIndex?: ChannelNameIndex; limits?: XmltvLimits }): Promise<{ channels: number; programmes: number; dropped: number; capped: boolean }> {
  void body; void sink; void o;
  throw new Error('not implemented: ingestXmltv');
}

/** Builds the EPG name matcher over the source's channel names (DESIGN §5.6). */
export function buildNameIndex(names: (i: number) => string, count: number): ChannelNameIndex {
  void names; void count;
  throw new Error('not implemented: buildNameIndex');
}
