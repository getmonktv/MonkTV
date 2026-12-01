# R-srt: SRT (and text-subtitle) parser for @monktv/player

Date: 2026-11-28. Scope: replace media-captions, which failed the Q2 maintenance gate (`docs/research/media-captions.md`).
Targets: web, TV web (Tizen 2020+ / webOS 5+, Chromium 68-69), and RN.
Workbench (untouched by the repo): `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/w1-srt`
(`harness/corpus.mjs`, `harness/run.mjs`, `harness/ass.mjs`, `harness/conv.mjs`, `harness/perf2.mjs`, `harness/bundle/*.mjs`). Everything was installed with `npm i --ignore-scripts`.
Node 26.13.1, esbuild (`--bundle --minify --format=esm --platform=browser --target=es2017`), es-check 9.9.0 (`es2017 --module --checkFeatures`), `gzip -9`.

## Verdict

**Adopt `subsrt-ts@2.1.3` (exact pin) in a separate lazy plugin package (`@monktv/player-subs-srt`).** It is the only candidate that is both
maintained and free of Node built-ins. Our integration code converts its parsed captions to WebVTT text, and that text goes through
the **existing `<track>` + blob-URL path** unchanged. Use `ass-compiler` for an ASS-to-plain-text fallback, not subsrt-ts.
`subtitle` is out because it imports Node `stream`. `srt-parser-2` and `@plussub/srt-vtt-parser` fail the same maintenance gate as media-captions.

## Scored table

Weights: maintenance 25, browser/RN without Node polyfills 20, corpus correctness 25, gzip size 10, ES2017 after bundling 10, API fit 10.

| | **subsrt-ts** | subtitle | srt-parser-2 | @plussub/srt-vtt-parser | media-captions (ref) | ass-compiler (ASS only) |
|---|---|---|---|---|---|---|
| Version / latest date | 2.1.3 / 2026-10-28 | 4.2.2 / 2025-11-16 (4.2.1 was 2022-07-02) | 1.2.3 / 2023-05-14 | 2.0.5 / 2024-07-29 | 1.0.4 on `next`; `latest`=0.0.18 | 0.1.16 / 2025-11-09 |
| Cadence | 6 releases since 2022-10; 23 commits since 2025-01 (fixes 2026-10-27/28, renovate) | 3 commits since 2025, all CI chores | last commit 2023-09-25 | burst of releases 2024-07, nothing since | stalled since 2024-07 | ~2 releases/yr |
| Weekly downloads (11-20..26) | 7,759 | 73,259 | 156,330 | 38,534 | 701,755 | 7,680 |
| License / runtime deps | MIT / 0 | MIT / multipipe, split2, strip-bom, @types/multipipe | MIT / 0 | MIT / 0 | MIT / 0 | MIT / 0 |
| Open issues+PRs / maintainers | 5 (2 real: #373 SRT build numbering, #374 MicroDVD PR) / 1 | 8 (bug #103: formatTimestamp wraps at 24h; rest dependabot) / 1 | 0 / 1 | 1 / 1 | 4 / vidstack | 0 / 1 |
| API | sync `parse(string, {format})`, `build`, `convert`, `resync`, `detect`; strings only | `parse()` = Node Duplex stream; `parseSync(string)`; `stringifySync` | sync `fromSrt(string)` | sync `parse(string)` | async `parseText`/`parseResponse` | sync `parse`/`compile` |
| Node streams / Buffer | none | **top-level `import {Transform,Duplex} from 'stream'`** (dist/subtitle.esm.js:1) | none | none | none | none |
| Browser/RN bundle without polyfills | OK | **build FAIL: `Could not resolve "stream"`**. With stream-browserify: 145.8 kB min / 38.2 kB gz, and it still needs `process`/`Buffer` globals | OK | OK | OK | OK |
| gzip, minimal parse import | **5.23 kB** documented default import (all 9 formats, no tree-shaking); 1.03 kB deep `dist/format/srt.js` (undocumented, no `exports` map) | n/a | 0.79 kB | 1.25 kB | 4.95 kB | 2.43 kB |
| ES2017 (es-check on the esbuild bundle) | srt deep import: pass. Default import: syntax lowered, but `--checkFeatures` flags **`String.prototype.matchAll`** (ES2020, Chrome 73) in the VTT parser (dist/format/vtt.js:45); polyfillable by core-js (TV build uses `--ignorePolyfillable=core-js`) | n/a | pass (raw dist has class fields; lowered) | pass (raw dist has spread; lowered) | pass | pass, raw dist too |
| Corpus (24 graded cases) | 17/24 | 20/24, but throws on the **whole file** for one bad timing line | 16/24 | 18/24, plus **silently wrong times** with dot ms | 20/24 | n/a |
| 10k cues (757 kB), median | 9.2 ms (parse + VTT build 15.6 ms) | 11.2 ms | 15.7 ms | 10.4 ms | 12.2 ms | n/a |
| **Score /100** | **84** (maint 22, compat 20, corr 18, size 7, es 8, api 9) | 38 (12, 0, 18, 0, 3, 5) | 62 (4, 20, 15, 10, 9, 4) | 57 (7, 20, 10, 9, 9, 2) | gate failed (Q2) | ASS fallback only (see below) |
| Gate | **PASS** | FAIL (Node built-in; maintenance borderline) | FAIL (maintenance: 3.5 yr) | FAIL (maintenance: 2.3 yr; correctness) | FAIL | PASS |

Others checked and rejected: `subsrt` 1.1.1 (2022, the original; subsrt-ts is its maintained TS fork), `srt-webvtt` 2.0.0 (2022), `subtitles-parser-vtt` 0.1.0 (2022),
`@qgustavor/srt-parser` 2.0.0 (2023, 419/wk), `srt2vtt` (2022, codepage deps), `srt-to-vtt` (2022, Node streams), `subtitle-converter` (2022, chai/xml2js as runtime deps),
`webvtt-parser` (w3c, VTT only, last 2022-08).

## Corpus results (`harness/run.mjs`)

Graded cases are PASS/FAIL. DOC cases have no single right answer and are recorded only.

| Case | subsrt-ts | subtitle | srt-parser-2 | @plussub | media-captions |
|---|---|---|---|---|---|
| LF, CRLF, 1-digit hour, 25h, overlap, HTML `<i><b><u><font>` raw, `{\an8}` raw, multi-line, index gaps, numeric text line, extra blank/space lines, no trailing NL | PASS all | PASS all | PASS all | PASS all | PASS all |
| UTF-8 BOM (string input) | **FAIL: drops cue 1** | PASS | PASS | PASS | PASS |
| CR-only line endings | FAIL (0 cues) | THROW | FAIL | FAIL | PASS |
| missing blank line between cues | **FAIL: next index and timing merged into text** | PASS | PASS | FAIL (merged) | FAIL (merged) |
| dot ms `00:00:01.500` | PASS | PASS | PASS | **FAIL: 1 ms instead of 1000** | PASS |
| mixed comma/dot in one file | PASS | PASS | FAIL (merged) | FAIL (3 ms) | PASS |
| >99 h (`100:00:01,000`) | FAIL (dropped) | PASS | FAIL | PASS | FAIL |
| missing index | **FAIL (all dropped)** | PASS | FAIL | PASS | PASS |
| trailing garbage / garbage block | PASS (block skipped) | FAIL (appended to text) | FAIL | THROW | PASS |
| coordinates `X1:.. Y2:..` after timing | FAIL (cue dropped) | PASS | FAIL (in text) | PASS | FAIL (in text) |
| `-->` without spaces | PASS | THROW | FAIL | PASS | FAIL |
| DOC end<start | kept | kept | kept | kept | dropped |
| DOC negative time | cue dropped | **THROW (whole file)** | dropped | clamped to 1000 | dropped |
| DOC `,50` / `,5` ms | 1050/2005 | 1050/2005 | 1500/2500 | 150/25 | 1500/2500 |
| DOC empty cue text | dropped | kept "" | kept "" | kept "" | kept "" |

UTF-16 and legacy code pages: every library takes a JS string, so decoding is the caller's job. `TextDecoder('utf-8')` and `Response.text()` both strip the
UTF-8 BOM (verified in `harness/conv.mjs`), which removes subsrt-ts's BOM failure when we decode the bytes ourselves. UTF-16LE with a BOM, decoded with
`TextDecoder('utf-16le')`, parses correctly in subsrt-ts. `TextDecoder` does not sniff the BOM. Integration code checks the first bytes (FF FE / FE FF)
and otherwise uses `SubtitleInput.encoding` (core/src/types.ts:73-74), e.g. windows-1250/1251 for OpenSubtitles files. Hermes `TextDecoder` label coverage on RN
must be verified on the RN target; Android does not need JS decoding (see below).

Known subsrt-ts gaps to document (and report upstream, never patch): missing blank line, missing index, >99 h, coordinates suffix, CR-only.
All are rare in real-world SRT. The common cases (CRLF, BOM after decoding, dot/comma, tags, gaps, garbage) pass. The worst gap is the missing index:
those cues are dropped silently.

## Lossy paths in subsrt-ts (avoid them)

- `subsrt.convert(srt, {format:'vtt'})` and `build` serialize `caption.text`, which is the **tag-stripped** text (srt.js parse: `<...>`, `{...}` and `>> NAME:` are removed).
  `<i>` is lost and the 100 h cue disappears. Fix in our integration: map `text = content.trim()` before `subsrt.build(caps, {format:'vtt'})`. That is the documented
  build API, and it then keeps `<i>`/`<font>` raw (`harness/conv.mjs`). The builder also turns blank lines inside a cue into a space, which is correct for VTT.
- Integration must still: replace `-->` inside cue text (fatal in a VTT file), strip `{\anN}`/`{\...}` ASS tags (optionally mapping an8 to `line:0`), and trim trailing CRLF.
  The browser WebVTT cue-text parser ignores unknown tags such as `<font>`.
- Its VTT timestamp writer handles 100 h correctly (`"100:00:01.000"`). subtitle's `formatTimestamp` wraps at 24 h (`new Date(0,0,0,0,0,0,ms)`, open #103).

## ASS to plain text fallback

`harness/ass.mjs`, sample with `{\an8}`, `\N`, `{\i1}`, a Comment line, a `{\p1}` drawing, `\h`/`\n`, and 10 h.
- **subsrt-ts** `parse(ass,{format:'ass'})`: it supports a fallback. It strips override tags, turns `\N` into a newline, skips Comment lines and handles commas in text.
  It leaks drawings as text (`"m 0 0 l 100 0 ..."`) and leaves `\h`/`\n` raw. `convert(ass→vtt)` writes a literal `undefined` block (meta) and wrong cue numbers. Usable, not good.
- **ass-compiler 0.1.16** (MIT, 0 deps, 2.4 kB gz, ES2017 clean): `compile()` exposes `alignment` (8 for `\an8`), marks drawings as `drawing` fragments (skippable) and gives
  plain text per fragment. It is used by peer libmedia (`peers/libmedia/package.json:85`, `packages/avplayer/src/subtitle/AssRender.ts`).
  **Recommended** for the "ASS without JASSUB" text fallback (TV, where `assRendererAvailable()` is false, subs-ass/src/index.ts:20-26). Our code maps `\N` and `\h`.
- Pointer (out of scope): `assjs` 0.1.10 (2026-08-15, MIT, 6.9k/wk, 667★) from the same author is a DOM/CSS ASS renderer with no WASM or OffscreenCanvas. It is worth a TV-device evaluation
  as a styled ASS path on Tizen/webOS.

## Delivering cues (existing design)

- The current path: `VideoInstanceBase.addSubtitle` accepts only `format:'vtt'` (packages/player-web/src/engines/common.ts:179-186). Content becomes a `Blob` and a blob URL
  (common.ts:192-195) on a `<track>` element. The browser parses it, the cue times are kept for offset shifting (common.ts:209-213, 222-233), and destroy removes the element and revokes the URL (common.ts:243-247).
  The code deliberately has **no `addTextTrack()`** because a script-created track can never be removed (common.ts:215).
- **Recommended: SRT → (subsrt-ts parse) → WebVTT string → existing `<track>` blob path, unchanged.** Offset, select, removal and native rendering on every engine and TV
  come for free. The cost is a second parse by the browser, which is negligible (parse + build of 10k cues takes 15.6 ms on desktop; expect roughly 10-20x that on a low-end TV, once per load).
- Rejected: `video.addTextTrack()` + `new VTTCue()`. It is documented and works, but the tracks cannot be removed. Jellyfin works around this with one reused "manualTrack" whose cues it clears
  (peers/jellyfin-web/src/plugins/htmlVideoPlayer/plugin.js:1655-1687). That would duplicate our offset and removal logic. Stremio converts SRT→VTT with ~60 lines of hand-written code
  (peers/stremio-video/src/withHTMLSubtitles/subtitlesConverter.js:3-60) and renders with vtt.js in its own DOM layer. We use a library instead.
- Hook: `player.addSidecar` only knows `SubtitleRenderer` (packages/player-web/src/player.ts:603-616), which takes over rendering. The smallest change is a new optional
  `subtitleConverters: [{ formats:['srt'], convert(text) → vtt }]` applied before the engine path. **This adds to the public API and needs a user decision.** The alternative is a SubtitleRenderer
  that builds its own `<track>`, which duplicates common.ts.
- Skip the conversion when the engine is Shaka: it already takes SRT natively via `addTextTrackAsync` (packages/player-web/src/engines/shaka-shared.ts:35, 171-184).
- RN: react-native-video `externalSubtitles` lets Android/Media3 parse SRT natively. **iOS/tvOS accept only WebVTT sidecars** (react-native-video v7 docs, `externalSubtitles`: "iOS supports WebVTT only").
  The same converter is reused on iOS, and the VTT has to be served as a file or URL (separate task).
- Packaging: `@monktv/player-subs-srt` loads `subsrt-ts` with a lazy `import()` and uses the documented default import (5.2 kB gz, only when an SRT sidecar exists). Add it to `tests/no-peer-imports.mjs`
  so it never reaches the root entries. The 1.0 kB deep import is tempting, but `dist/format/srt.js` is not a documented entry and the package has no `exports` map that promises it.
  The TV build polyfills `matchAll` through plugin-legacy/core-js (docs/decisions.md:16, 20), or we accept that the VTT parser is not used on that path.
