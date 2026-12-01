# @monktv/player-subs-srt

SRT to WebVTT converter for @monktv/player. It is a thin layer over
[`subsrt-ts@2.1.3`](https://github.com/rakuzen25/subsrt-ts) (exact pin), which is loaded on demand with `import()` (DESIGN §1.5, judges' verdict J3).
The WebVTT output goes through the player's existing `<track>` + blob-URL path unchanged, so offset, selection, removal and native
rendering work the same as for any VTT sidecar.

## Entry points

- `@monktv/player-subs-srt`: `srtToVtt`, `loadSrtConverter`, `srtConverter`, types `SrtToVttResult`, `SrtToVttOptions`, `SubtitleWarning`, `Subsrt`.

The root entry is about 0.9 kB gzip and does not import `subsrt-ts` statically. The lazy chunk, `subsrt-ts` included, is 5.5 kB gzip
(hard limit 6 kB, size-limit entry "subs-srt lazy chunk incl. subsrt-ts").

## Usage

The player has no converter hook yet (that is user decision U1), so the app converts the file itself and passes the result as a VTT sidecar.
This uses only the player's current public API:

```ts
import { srtToVtt } from '@monktv/player-subs-srt';

const bytes = new Uint8Array(await (await fetch(srtUrl)).arrayBuffer());
const { vtt, warnings } = await srtToVtt(bytes, { encoding: sub.encoding }); // e.g. 'windows-1252'; a BOM always wins
await player.addSubtitle({ content: vtt, format: 'vtt', language: sub.language, label: sub.label }); // or PlayerSource.subtitles
if (warnings.length) console.warn('SRT partially parsed', warnings); // [{ code: 'partial-parse', dropped: n }]
```

Pass the **bytes** when you have them: the converter sniffs the BOM (EF BB BF, FF FE, FE FF) and otherwise decodes with
`o.encoding ?? 'utf-8'`. A string input is used as is (a leftover U+FEFF at the start is dropped).

`srtConverter` (`{ formats: ['srt'], convert(text, sub) }`) is the shape proposed for the U1 `subtitleConverters` hook. It is exported but
not registered anywhere.

### What the converter does

1. Decode (BOM sniff, then `TextDecoder`).
2. Normalise line endings (`\r\n`, `\r` → `\n`) and strip trailing space, tab and NBSP on every line. Trailing whitespace has no meaning in SRT.
   The structure is never repaired: no indexes or blank lines are inserted.
3. `subsrt.parse(text, { format: 'srt' })` with the documented default export.
4. Build every cue from the raw `caption.content` (the library's `.text` has `<i>` and other tags removed): strip ASS override tags
   such as `{\an8}`, replace `-->` inside text with `→` (a literal `-->` breaks a VTT file), collapse blank lines inside a cue, trim.
   Then `subsrt.build(captions, { format: 'vtt' })`. `<i>`, `<b>`, `<u>` and `<font>` are kept; browsers ignore tags they do not know.
5. Drop guard. `expected` counts the lines that look like an SRT timing line, with any hour width and any suffix.
   If a non-empty file yields no cue, the promise rejects. If fewer than 90 % of `expected` become cues, a non-fatal
   `{ code: 'partial-parse', dropped }` warning is returned.

### Errors

The promise rejects with a `PlayerError` from `@monktv/player-core` (`makeError`): `code: 'UNSUPPORTED_SUBTITLE_FORMAT'`, `fatal: false`,
`scope: 'text'`, `params: { format: 'srt', reason }`, where `reason` is:

- `'encoding'`: this runtime's `TextDecoder` does not know the label. The converter never falls back to producing mojibake.
- `'parse'`: the file is not empty but no cue could be read. This covers a file of garbage, such as an HTML error page, and a file where
  every cue hit a known loss.

An empty or whitespace-only file returns an empty WebVTT document (`'WEBVTT\n\n'`, 0 cues).

## Where it is NOT needed

- **Shaka** engines: Shaka takes `text/srt` natively (`addTextTrackAsync`). Pass the SRT as is.
- **Android / Media3** (react-native-video): Media3 parses SRT natively.
- It is needed on web non-Shaka engines (html-video, hls.js, mpegts.js), on Tizen/webOS, and on iOS/tvOS, where AVPlayer accepts only WebVTT sidecars.

## Limitations: known silent losses in subsrt-ts

These come from subsrt-ts 2.1.3. They are reported upstream and **never patched or worked around** here. The drop guard counts them,
so they show up as a `partial-parse` warning, or as a `'parse'` error when nothing is left.

| Input | What subsrt-ts does |
|---|---|
| Missing cue index (timing line directly after a blank line) | the cue is dropped |
| Hours above 99 (`100:00:01,000`) | the cue is dropped |
| Coordinate suffix after the timing (`X1:100 X2:200 Y1:10 Y2:20`) | the cue is dropped |
| Missing blank line between two cues | the next cue's index and timing are merged into the previous cue's text (the merged `-->` becomes `→`) |
| Leading space before the index (` 2`) | the cue is dropped |

Other documented behaviour (no single right answer, recorded by the corpus): `end < start` is kept as is; a negative timestamp drops the cue;
`,50` and `,5` are read as 50 ms and 5 ms; a cue without text is dropped.

## Compatibility

- The package's own code is ES2017 and checked by es-check. It uses `TextDecoder` (Chrome 38+), not `TextDecoderStream`.
- subsrt-ts's VTT **parser**, which this package never calls, uses `String.prototype.matchAll` (ES2020, Chrome 73). Tizen/webOS builds
  rely on the `@vitejs/plugin-legacy` core-js polyfill for it. Because the default export loads every format module, the function is in the
  chunk even though it is never called. The 1 kB deep import `subsrt-ts/dist/format/srt.js` is not a documented entry, so it is not used.

## Performance

10k cues (856 KiB, CRLF, two lines per cue) convert in about 18-30 ms in Node 26 on a desktop at 1x (test `performance`, asserted < 300 ms).
The design budget is < 100 ms at 1x. At 6x CPU throttling and on the device gate, if a conversion takes more than 300 ms, the conversion
moves to the data worker.

## Maintenance gate

The same rule applies to every third-party library (DESIGN §1.3) and is checked again on every bump of `subsrt-ts`, which stays on an exact pin:

- a fix written by a person within the last 12 months **and** a release within the last 24 months;
- at least one active maintainer;
- an MIT, ISC, BSD or Apache license;
- no install scripts.

subsrt-ts has a single maintainer. If it fails the gate, it can be replaced behind `srtToVtt` without changing the API.

## Tests

`test/srt.test.ts` runs the corpus in `test/corpus/`. The files are synthetic and written by `test/corpus/gen.mjs`; the expectations
are in `test/cases.ts`. The corpus has the 24 graded and 4 recorded cases from `docs/research/srt.md`, rewritten by us. It also has
these additions: trailing space, tab and NBSP on index and timing lines; CRLF with trailing spaces; CR-only line endings; UTF-8, UTF-16LE
and UTF-16BE with a BOM; windows-1252; `-->` inside text; a leading space before the index; an empty file; a garbage-only file; and a
partial file. Every case checks the cue count, the first and last cue (times and text), `expected` and the warnings. The output must
pass a strict WebVTT structural check: a `WEBVTT` header, `HH:MM:SS.mmm --> HH:MM:SS.mmm` timing lines, and no `-->` or empty line inside a payload.

## Deviations

- The drop guard also rejects (`reason: 'parse'`) a **non-empty** file that has no timing line at all, such as an HTML error page.
  The DESIGN §1.5 rule only covers `expected > 0`. The unit spec asks for a garbage-only file to produce the parse error, and returning an
  empty track for a non-SRT body would hide the failure.
- A string input that starts with U+FEFF has it removed before parsing. Step 1 sniffs only byte input, and a leftover BOM in a string
  would make subsrt-ts drop cue 1.
- The 10k-cue perf file is generated by the test instead of being committed (it would be 856 KiB).
- `THIRD_PARTY_NOTICES` was generated in the same format as `scripts/notices.mjs`, from the installed `subsrt-ts` package.json and LICENSE.txt.
  `scripts/notices.mjs` does not list `subs-srt` yet, and that script is outside this unit.

## Not yet

- Registration through the player's `subtitleConverters` hook (U1).
- A measurement at 6x CPU throttling and on the device gate.
