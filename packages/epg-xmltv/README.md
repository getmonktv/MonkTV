# @tuo/epg-xmltv

Streaming XMLTV ingest with owned-channel filter, gzip sniff, caps, dedupe and an EPG channel-name matcher.

Status: **skeleton** (w0-scaffold). Every exported function throws `not implemented: <name>` until its build unit lands.
Contract types are transcribed from `pkg-design/w3/DESIGN.md`.

## Entry points

- `@tuo/epg-xmltv`
- `@tuo/epg-xmltv/gunzip`

## Deviations

- Helper types chosen by w0: `GunzipLike` is a reader transform (`(compressed: ByteReaderLike) => ByteReaderLike`); `ChannelNameIndex.match()` returns `{ idx, score, kind }`. `IngestXmltvOptions` / `IngestXmltvResult` name the inline types of `ingestXmltv`.

## Not yet
