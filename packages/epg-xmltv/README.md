# @monktv/epg-xmltv

Streaming XMLTV ingest with owned-channel filter, gzip sniff, caps, dedupe and an EPG channel-name matcher
(DESIGN §2.5, §5.6). Worker-side code: no DOM, no UI imports.

## Entry points

- `@monktv/epg-xmltv`: `ingestXmltv`, `buildNameIndex`, `parseXmltvTime`, `XMLTV_LIMITS`, `DEFAULT_FILLERS`, contract types.
  Imports `htmlparser2@12.0.0` (through `src/sax.ts` only, J2) and `@monktv/source-core` (peer). Never references fflate.
- `@monktv/epg-xmltv/gunzip`: `fflateGunzip()`, `nativeGunzip()`, `pickGunzip()`. `fflate@0.8.3` is loaded with `import()`
  on the first read, so a web build that has `DecompressionStream` never fetches it.

## Usage

```ts
import { ingestXmltv, buildNameIndex } from '@monktv/epg-xmltv';
import { pickGunzip } from '@monktv/epg-xmltv/gunzip';

const res = await ingestXmltv(body /* ByteReaderLike, e.g. HttpClient 'bytes' body */, store.epg.writer(source), {
  owned: new Set(epgIdsOfLiveRows),            // trim + lowercase (normalized again inside)
  window: [now - 2 * 3600, now + 3 * 86400],    // UTC epoch seconds
  gunzip: pickGunzip,                            // only called when the body starts with 1F 8B
  shift: (ch) => tvgShiftMinutes(ch),            // optional, minutes
  nameIndex: buildNameIndex((i) => liveName(i), liveCount), // optional: auto matches of unowned channels are ingested
});
// res = { channels, programmes /* delivered */, dropped /* owned but not delivered */, capped }
```

## Behaviour

- **Pipeline**: bytes → gzip sniff (magic `1F 8B`, not the URL; HTTP `Content-Encoding` is the platform's job) →
  `TextDecoder#decode(u8, { stream: true })` (UTF-8 default, BOM stripped; UTF-16 BOM and the XML declaration's
  `encoding` are honoured when the host's TextDecoder knows the label) → SAX → sink.
- **SAX** (`src/sax.ts`): `new Parser(handlers, { xmlMode: true, decodeEntities: true })` with `write()`/`end()`. xmlMode
  recognizes CDATA and self-closing tags; `&eacute;`-style HTML entities stay literal (correct XML behaviour).
- **Channels**: every `<channel>` → `sink.channel(id, displayNames, firstIcon, match?)`; id is trim + lowercase.
- **Programmes**: filtered by the owned set **while parsing** (unowned programmes buffer nothing). `start`/`stop` parsed
  from `YYYYMMDDhhmmss ±hhmm` (8-14 digits, `±hh:mm`, `Z`; no offset = UTC per the XMLTV DTD) without `Date` or the host
  time zone. A missing `stop` becomes the next programme's start (dropped when there is none). First `<title>` and first
  `<desc>` win; `desc` is cold for the store. Programmes that do not intersect `window` are dropped (times are not trimmed).
  `shift(ch)` minutes are added before the window check, asked once per channel.
- **Dedupe per channel**: sort by start (stable via an explicit tie-break; a sorted block skips the sort), drop fillers
  (`DEFAULT_FILLERS`: `EPG non disponibile`, `No information`, `Nessuna informazione`; `fillers` option, case-insensitive),
  drop exact duplicates, merge same-title overlaps (the first entry's times are kept so a shifted copy never pushes into
  the next programme; a missing `desc` is taken from the copy), keep-first for different-title overlaps.
  Channels are buffered until ~4k programmes are pending, then flushed; a channel that reappears later (interleaved
  documents) is deduped against its last delivered programme.
- **Batches**: `sink.programmes()` gets ≤ 1,000 programmes per call and is awaited between chunks.
- **Caps** (`XMLTV_LIMITS`, override with `limits`): `channels` 100k, `programmes` 2M (accepted), `depth` 32 → stop
  (body cancelled, buffered programmes still delivered, `capped: true`); `perChannel` 400 → the rest of that channel is
  dropped, ingest goes on (`capped: true`); `fieldBytes` 64 KiB (UTF-16 code units) → the field is cut (`capped: true`).
- **Truncated documents**: everything complete before the cut is delivered; elements closed only by `end()` are dropped.
- **Errors**: gzip without a `gunzip` option, corrupt gzip and reader errors reject; the body is cancelled.

### Name matcher (`buildNameIndex`)

`buildNameIndex(names: (i) => string, count)` normalizes with source-core `normalizeChannelName` (ASCII folding via
`foldAscii`, country prefixes, `[..]`/`(..)` tags, quality tokens), splits letter/digit runs (`Rai1` → `rai 1`), maps number
words (`uno`/`one` … `dieci`/`ten`) to digits, and drops a country code at either end when a word remains. Separator rows
are skipped. `match(xmltvNames)` → `{ idx, score, kind }` with `auto` ≥ 0.92 and `suggest` ≥ 0.74 (OwnTV thresholds):

- exact normalized key → 1; same words without spaces → 0.98; else the mean of the best per-word Jaro-Winkler both ways;
- the channel-number signature (all digit runs, `+1` distinct from `1`) must be identical, so a number mismatch never
  matches (`+1` vs none, `Rai 1` vs `Rai 2`) and quality variants (RAW/HEVC/FHD) resolve to their base name, returning the
  lowest index of the group;
- candidates come from a token map keyed by signature + the first three letters of each word.

## Measured (Node 26, Apple Silicon, `pnpm vitest run packages/epg-xmltv`)

| What | Result | Budget |
|---|---|---|
| 13.7 MB plain / 1.28 MB gz synthetic XMLTV (user scale, 3 days), owned = 992 live epg ids, fflate | median ~190 ms | ≤ 500 ms (asserted ≤ 1.5 s) |
| same, native `DecompressionStream` | median ~155 ms | same |
| same, fflate + name index over 9,086 live names | ~205 ms ingest, 25 ms index build | report |
| peak RSS / heap delta during ingest | ~7-19 MB / ~8-18 MB | worker peak ≤ 64 MB (§6) |
| name index: 9,086 names build / 4,448 queries | ~27 ms / ~18 ms | report |
| size-limit root `.` (excl. source-core, htmlparser2, fflate) | 3.67 kB gz; `ingestXmltv` alone ≈ 2.9 kB, `buildNameIndex` alone ≈ 1.1 kB | ≤ 3 kB (report-only, §1.3) |
| size-limit `./gunzip` (excl. fflate) | 0.5 kB gz | report |

## Tests (`test/`)

- `fixture.test.ts`: user-scale XMLTV from `fixtures/iptv/gen.mjs`, plain, gz/fflate, gz/native: 4,448 channels, 435 with
  programmes when all ids are owned, 356 with the live epg ids; every delivered row exists in the generator, no overlaps,
  no fillers, batches ≤ 1,000. Generated DST weeks (October and March) equal the generator's UTC epochs. Chunk boundaries:
  a ~20 kB sample split every 97th byte (plain and gz), inside every multibyte UTF-8 sequence, and one byte per chunk →
  identical output.
- `ingest.test.ts`: time parser table, the `fixtures/iptv/corpus/xmltv` edge files (entities/CDATA, BOM/DOCTYPE/multi-lang,
  mixed offsets, both DST transitions, duplicates/overlaps, empty, truncated), attribute order, self-closing tags, window,
  shift, fillers, interleaved channel blocks, every cap with tiny limits, gzip sniff/split magic/errors, name index during ingest.
- `names.test.ts`: 67-row matcher table (+1/+2, HD/FHD/RAW/HEVC, flags, country prefixes, number words, fuzzy).
- `no-peer.test.ts`: the root graph never references fflate (src and dist); only `sax.ts` imports htmlparser2.
- `perf.test.ts`: the budget rows above (`[report]` lines).

## Deviations

- Helper types chosen by w0: `GunzipLike` is a reader transform (`(compressed: ByteReaderLike) => ByteReaderLike`);
  `ChannelNameIndex.match()` returns `{ idx, score, kind }`. `IngestXmltvOptions` / `IngestXmltvResult` name the inline types.
- `XmltvLimits` fields are `number` (DESIGN writes the defaults as literal types) and `limits` is `Partial<XmltvLimits>`, so
  callers and tests can pass smaller caps; defaults are `XMLTV_LIMITS`.
- Options added beyond DESIGN §2.5: `shift(ch)` (§5.6 per-channel offsets, named in the unit spec) and `fillers`.
- `EpgSink.channel` has an optional 4th parameter `match?: ChannelNameMatch` (existing 3-parameter sinks stay assignable).
- Cap semantics: only `channels`, `programmes` and `depth` stop the ingest; `perChannel` drops the rest of that channel and
  `fieldBytes` cuts the field (both set `capped`), because stopping a whole EPG for one long description is worse for users.
- `fieldBytes` is measured in UTF-16 code units, not encoded bytes.
- `pickGunzip()` stays `Promise<GunzipLike>`; the fflate module itself is loaded lazily on the first read.
- Root size 3.67 kB gz is over the 3 kB target; `ingestXmltv` alone is within it, and the name matcher (~1.1 kB) is in the
  root because the scaffold exports `buildNameIndex` there. The size-limit entry is report-only.
- `THIRD_PARTY_NOTICES` was generated with a one-off script in the `scripts/notices.mjs` format, because
  `scripts/notices.mjs` (outside this unit) only covers core, web, subs-ass and subs-srt and lists direct dependencies
  only. It lists htmlparser2 (MIT), its dependencies domelementtype, domhandler, domutils, entities (BSD-2-Clause) and
  dom-serializer (MIT), and fflate (MIT).

## Not yet

- Non-Latin channel names do not match by name (`normalizeChannelName` keeps a–z/0–9 only).
- Names that share no three-letter word start are not candidates (e.g. abbreviations like `TSI` vs `RSI LA 1`).
- `TextDecoder` labels other than UTF-8 depend on the host (full ICU in Node, browsers; Hermes may only know UTF-8).
