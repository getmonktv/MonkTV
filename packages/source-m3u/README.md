# @monktv/source-m3u

Streaming M3U / M3U_plus source plugin for @monktv/source-core: one download, one pass, every kind.

Status: **implemented** (w2-source-m3u). Contract types come from `@monktv/source-core` (DESIGN §2.1, §2.3, §2.7, §2.8).
The tokenizer is own integration code (judges' ruling J1), tested against an own edge corpus and every-byte-offset chunk splits.

## Entry points

- `@monktv/source-m3u/descriptor`: `m3uDescriptor`, `M3uCfg`. Pure, imported by every build.
- `@monktv/source-m3u`: `m3uSource` (`SourcePlugin`: descriptor + `probe` + `open`), worker side only. Also `looksLikeM3u`,
  `MAX_LINE`, `PROBE_MAX_BYTES`.
- `@monktv/source-m3u/resolver`: `m3uResolver` (`PlayResolver`, UI thread, never touches the network), `expandCatchup`.

## Descriptor

| | |
|---|---|
| id / label / priority | `m3u` / `M3U playlist` / 10 |
| capabilities | kinds all; detail none; epg `['xmltv-url']`; catchup true; account false; ids `derived` |
| form | `url` (kind url) or `text` (kind file) |
| secrets | `['url', 'text']` (see Deviations) |
| detect | text starting `#EXTM3U` (BOM and leading whitespace allowed) → 60; http(s) URL whose path ends `.m3u`/`.m3u8` → 50; any other http(s) URL → 10. Inputs go through source-core `prepareInput` (`&amp;`, legacy base64); `xtream://` prefixes, triplets and non-http schemes → null |

## Sync (`m3uSource.open(cfg, ctx).sync(kinds, sinks, opts)`)

- **One GET** (background lane) → `reader.read()` loop → `TextDecoder#decode(u8, { stream: true })` → line splitter (`\n`, `\r\n`
  and bare `\r`; BOM stripped; lines longer than 64 KiB, measured in UTF-16 units, are skipped and counted). A file source (`cfg.text`)
  goes through the same splitter in 64 KiB slices. No request starts and no local slice is read while `opts.paused()` (polled every 50 ms);
  a download already in progress finishes, so a pause never keeps its API slot taken. Abort cancels the body and rejects with
  `HttpError('aborted')` at once.
- The `#EXTINF` line is kept as a raw string until its URL line. `#EXTVLCOPT`, `#KODIPROP`, `#EXTHTTP` and `#EXTGRP` seen since the
  previous URL line (before or after the `#EXTINF`) belong to the entry. `#EXTINF` without a URL is dropped and counted.
- **Classification**, cheapest first: URL path `/series/`, `/movie/`, `/live/`; otherwise the title (`SxxEyy` → series episode,
  `(19xx|20xx)` → movie, else live). The attribute scanner runs only for rows that are kept; an episode without an episode sink costs one
  name scan (series grouping) and, without a series sink either, nothing.
- **Attributes** (one left-to-right scan, no regex per attribute): `tvg-id` → `epgId` and rid; `tvg-name` (name fallback); `tvg-logo`
  → `logo`/`poster`/`cover`; `group-title` (else `#EXTGRP`) → categories in first-seen order (`Category.rid` = the group name, row
  `cats` = its index); `tvg-chno` → `num`; `tvg-shift` (hours) → `epgShiftMin`; `catchup-days` > `tvg-rec` > `timeshift` → `archiveDays`
  (+`RowFlag.archive`); `catchup` / `catchup-source` / `catchup-correction` → `PlayExtras.catchup`; `radio="true"` → `RowFlag.radio`;
  separator names (source-core `isSeparatorName`) → `RowFlag.separator`.
- **Extras** (`PlayExtras`, side map per batch, `RowFlag.hasExtras`): `#EXTVLCOPT:http-user-agent|http-referrer|http-origin`,
  `url|Header=v&…` (values URI-decoded), `#EXTHTTP:{json}`, `#KODIPROP:…stream_headers|common_headers` → `headers` / `userAgent`;
  other `#KODIPROP` pairs → `drm: { kodiprop: { key: value } }` (raw).
- **Header**: `url-tvg` / `x-tvg-url` (comma lists, deduped) → `session.epg.xmltvUrls()`; `cfg.epgUrl` overrides.
- **rids** (§2.1, source-core `ridFromM3uEntry`): Xtream-shaped or short `/U/P/ID` URL → numeric id (equal to the Xtream stream_id /
  episode id); else `tvg-id`; else FNV-1a of the credential-stripped URL; `#n` only on ties (one map per kind and sync).
  Series rows: rid = FNV-1a of the series name (text before `SxxEyy`, trailing separators removed, whitespace collapsed, lowercased).
- **Locators**: Xtream-shaped URLs → `{ k: 'tpl', tpl, id, ext }` through source-core `templateOf`; templates (`{ id, pattern, base,
  secret: 'xtream-pair', pair }`) are listed once, on the **first** `SyncReport` of the call. Panel junk extensions that `templateOf`
  refuses (`.null]`) get a template with the literal suffix, so no credential stays in a row. Other URLs → `{ k: 'url', url }`
  (relative entries resolved against the playlist URL). Known Xtream pairs inside a `catchup-source` are replaced by `{u}`/`{p}`.
- **Sinks**: batches ≤ `min(1000, limits.batchRows)`, each awaited (backpressure). `categories()` appends: before a batch
  that references new categories it is called with those only, so every category is sent once, in index order. Kinds absent from the file leave their sink
  untouched (their report says `rows: 0`). Episodes go to `sinks.episodes` (per series, ≤ batch size per call) only when that sink is
  given and `series` is among the kinds.
- **Admission caps** (`limits.maxRows`, `limits.maxTotalRows`): rows beyond are not built; the report gets `partial: true` and
  `capped: { cap, seen }`. Episodes of a series beyond the cap are dropped.
- **Log**: one `info` line per sync with counts only (entries, episodes, skipped long lines, missing URLs, ...). No URL is logged.

## Probe

One GET in the background lane. The body is read until the first line (at most 64 KiB), then cancelled. `#EXTM3U` (or a header-less
list starting with `#EXTINF`) → ok; 401/403 → `auth-rejected`; other non-2xx → `network`; anything else → `not-this-protocol`. Router
`cors` / `timeout` / `mixed-content` map to the same reason; `cooldown` / `aborted` propagate (source-core rule). A file source makes
no request.

## Resolver

`row.loc` → URL: `tpl` locators need `cfg.templates` with the pair merged back by the app from the credential record (UI side); `url`
locators are used as stored. `PlayExtras.headers` / `userAgent` (and `cfg.userAgent`) are set only when `target.canSetForbiddenHeaders`.
Catch-up for `default` / `append` (`catchup-source` with `{utc}` `{utcend}` `{start}` `{end}` `{lutc}` `{now}` `{duration}` `{offset}`
`${…}` and UTC `{Y}{m}{d}{H}{M}{S}`; `{u}`/`{p}` from the template pair) and `shift` (`?utc=&lutc=`).

## Tests

`pnpm vitest run packages/source-m3u` (52 tests): own edge corpus (`test/corpus/`, 18 files, synthetic `.test` hosts) with the
expected rows; the w1 fixture corpus parses; every byte offset of a 5 kB file (BOM, CRLF, multi-byte UTF-8) in 2 chunks plus 300 random
3-7 chunk splits give identical output; rid rule table incl. the short form and ties; descriptor detect table; scanner; resolver;
against the mock: probe, **1 get.php request for a 3-kind sync** (`/__stats`), credential scan, identity with the Xtream ids
(live and VOD sets, the episodes of series 1 and 2), `runSourceConformance` with 0 failures, user scale and the huge stream.

## Budgets (measured, first build: report only)

| Entry | Measured | Target |
|---|---|---|
| `./descriptor` (min + gz, excl. source-core) | 492 B | ≤ 1 kB |
| `.` root (min + gz, excl. source-core, player-core) | 6.39 kB | ≤ 2.5 kB (over, see Deviations) |
| `./resolver` | 956 B | n/a |
| user-scale get.php (35 MB, 133k entries, 40,417 kept rows, episodes skipped) | 347 ms, RSS peak delta 5 MB (Node, dev machine, mock cache warm) | ≤ 1.5 s |
| huge get.php (≈ 68 MB, 264k entries), tv-low caps, Xtream mode | 1.1 s, RSS peak delta 26 MB, series capped 20,000 / 22,661 | RSS delta < 150 MB |
| same, m3u-only (205k episodes to the episode sink) | 1.6 s, RSS peak delta 19 MB | RSS delta < 150 MB |

## Deviations

- `secrets` is `['url', 'text']`, not `['url']`: a picked file (`cfg.text`, form kind `file`) is an exported playlist that embeds the
  same credentials as the get.php URL, so it must live in the credential record too.
- `M3uCfg` adds `text` (file content) and `templates` (UI side only: the last report's templates with their pair, for the resolver).
- Probe `maxBytes` (64 KiB) is enforced by the probe's own read loop, not by `HttpClient.get({ maxBytes })`: the router rejects any
  response whose `Content-Length` exceeds `maxBytes` before the body is read, and every real playlist is larger than 64 KiB.
- The probe also accepts a header-less list that starts with `#EXTINF` (the corpus has such files; the sync parses them too).
- Root size is 6.39 kB gz against the 2.5 kB target (report-only row). The target assumed a ~100-line tokenizer; the unit also carries
  the series derivation, extras, catch-up scrubbing, junk-extension templates, relative URLs, caps and the pause/abort driver. The root
  is worker-only (never in a UI bundle). Needs an architect decision before the budget freezes.
- Credential scan against the default mock (`u1` / `p@ss/1`): the password is scanned as raw, URI-encoded and JSON-escaped substrings;
  `u1` is scanned as a delimited token (path segment or query value) because the fixture's random logo and poster ids contain the bare
  substring `u1` (e.g. `…/cf6h585wu1.png`). The conformance kit runs against a second mock with a distinctive username, where its exact
  substring scan of both secrets applies.
- `SyncReport.changed` equals `rows` (an M3U has no per-row change signal; generation diffing is the store's job).
- `checkpoint()` is never called: an M3U cannot resume mid-file.

## Not yet / known limits

- Series rows are derived per cleaned name: two different series with the same name merge (user scale: 6,336 derived vs 7,463 Xtream
  series; documented limit of §2.1). A series' categories and cover come from its first episode.
- A `{ k: 'url' }` locator keeps credentials that are not Xtream-shaped (userinfo, `?token=`) as given; moving such secret prefixes to
  the credential record is the catalog store's packing step (`isSecretPrefix`, §2.1). `epg.xmltvUrls()` returns header URLs as given
  (they may carry credentials): treat the value as secret.
- Resolver: Xtream / flussonic catch-up types are not built here (they need the server-local time from the Xtream account); episode
  playback needs the episode's `loc` in `row.loc`.
- `If-None-Match` / `If-Modified-Since` refresh (§2.7) is not implemented: the HttpClient contract has no response-header-driven
  conditional request yet.
