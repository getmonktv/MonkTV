# @monktv/source-xtream

Xtream Codes `player_api.php` source plugin for `@monktv/source-core`: a thin client, normalizers, bounded list ingest with a
per-category fallback, the play/catch-up resolver and the get.php → Xtream upgrade (detect + one-request probe; the
record orchestration itself is `addSource` in source-core).

Status: **implemented** (w2-source-xtream). Normative: `docs/design/iptv-app.md` §2.1-§2.4, §2.6-§2.8, §3, §5.6.

## Entry points

| Entry | Thread | What |
|---|---|---|
| `@monktv/source-xtream/descriptor` | every build | `xtreamDescriptor` (id `xtream`, priority 30), `XtreamCfg`. Pure `detect()`. |
| `@monktv/source-xtream/resolver` | UI thread | `xtreamResolver` (`PlayResolver`), `liveFormat()`. Pure: no network. |
| `@monktv/source-xtream` | worker / RN JS thread | `xtreamSource` (`SourcePlugin` = descriptor + `probe` + `open`), `apiUrl`, `xmltvUrl`. Lazily imports `@monktv/source-core/json-stream` for bodies above the parse cap. |

## Descriptor

- Capabilities: kinds all, detail movie + series, EPG `xmltv-url` / `short-epg` / `archive-table`, catch-up, account, numeric ids,
  `needs.cors` (web: the panel must send CORS headers). Form: server URL, username, password (secret). Settings:
  `formatPreference` (`auto|m3u8|ts`), `userAgent` (native only), `epgUrl` (replaces the provider xmltv.php). Secrets `user`, `pass`.
- `detect()` (DESIGN §3 steps 1-3, 5, via source-core `prepareInput`): trim, `&amp;`, legacy base64, `xtream:// xstream://
  xtreamcodes:// xc://`, default `http://`.

| Input | Score | Notes |
|---|---|---|
| URL whose path ends in `/get.php`, `/player_api.php` or `/xmltv.php` (any case) with non-blank `username\|user\|uname` and `password\|pass\|pwd` | 90 | `fallback = { text: <the get.php URL> }` for get.php only |
| `xtream://host?username=…&password=…` (and the other prefixes) | 90 | |
| `host user pass` triplet, or form fields | 85 | |
| Stream URL with embedded credentials `/live\|movie\|series/U/P/ID.ext` | 70 | "use this account?" |

  The base is scheme + authority + path prefix before the `.php` file, exactly as typed (sub-path, scheme and port kept).
  `output=m3u8|hls` → `formatHint: 'm3u8'`, `output=ts|mpegts` → `'ts'` (on the detection and in `cfg`). A Stalker get.php export
  is also matched here (90), but `@monktv/source-stalker/descriptor` claims it with 95.

## Root (worker side)

- **probe**: exactly one `GET {base}/player_api.php?username=…&password=…` (encodeURIComponent), foreground lane, 15 s.
  `auth == 1` (number or string) → `{ ok: true, cfg, account }`; `auth != 1` → `auth-rejected`; no `user_info` / non-JSON →
  `not-this-protocol`; HTTP 4xx/5xx / network → `network`; `timeout`, `cors`, `mixed-content` as classified by the router;
  router `cooldown` / `aborted` are re-thrown (source-core maps them to `retry-later`). `AccountInfo`: `status` (lower case),
  `expiresAt` and `serverNow` (epoch **seconds**, as Xtream sends them), `maxConnections`, `activeConnections`, `outputs`,
  `serverTz`, `serverOffsetMin`. The returned `cfg` carries the public facts the resolver needs: `outputs`, `serverTz`,
  `serverOffsetMin`, `skewMs` (server epoch − device clock at probe time).
- **sync(kinds, sinks, opts)**: kinds in the order live → movie → series, sequentially, background lane, categories first. Lists are
  read as counted bytes through `readJsonBounded` (`opts.limits`: JSON.parse under `jsonParseMaxBytes`, streaming parser above,
  hard stop at `hardMaxBytes`). Bulk errors (non-2xx incl. 512, timeout, network, invalid JSON) or truncation → `&category_id=`
  one category at a time (the `firstCategory` first), keeping the bulk rows (dedupe by rid; a row that names no category gets
  the requested one). Loop guard: more than half of a category's rows name other categories (the panel ignores `category_id`;
  also works when the bulk delivered nothing), or, as in OwnTV, a category that itself truncates after ≥ 90 % of the bulk count,
  or 3 consecutive failing categories → stop, `partial: true`. A complete category answer is never compared with the count of a
  truncated bulk (that count is only the part that arrived). Rows are emitted once every request of the kind is done, so a
  category found later for a stream reaches the sink with the row. Admission caps (`maxRows[kind]`,
  `maxTotalRows`) stop packing and set `SyncReport.capped = { cap, seen }`; after the cap no further category is requested.
  Batches ≤ min(1000, `limits.batchRows`), each `rows()` awaited; no request starts while `paused()` (polled every 50 ms);
  abort is honoured within one poll / one batch. Checkpoints (progress markers; rows follow at the end): `<kind>:bulk` (bulk
  failed), `<kind>:<category rid>` after each fallback category, `<kind>:done`.
- **Normalizers** (R-data §3): numbers from numbers or strings; `0`, `"0"`, `""`, `null` → undefined; `rating10` = rating × 10
  (or `rating_5based` × 20); junk extensions → `Ext.other`; separator names → `RowFlag.separator`; `tv_archive=1` →
  `RowFlag.archive` + `archiveDays`; `is_adult=1` → `RowFlag.adult`; `radio_streams` → `RowFlag.radio`; VOD
  one-row-per-(stream, category) → one row whose `cats` holds every category; raw names, provider order.
- **detail**: `get_vod_info` → `MovieDetail` (incl. `containerExt`), `get_series_info` → `SeriesDetail` (episodes sorted by
  season/episode; `seasons` derived from the episode keys when `seasons[]` is empty). Foreground lane.
- **epg**: `xmltvUrls()` → `[cfg.epgUrl || {base}/xmltv.php?username=…&password=…]` (secret-bearing: in memory only; the
  redacting logger masks it). `shortEpg` → never a request for rows without `epgId`; base64 titles/descriptions,
  `start_timestamp`/`stop_timestamp` only. `archive` → `get_simple_data_table`, entries with `has_archive=1` only. Both on the
  foreground lane (they serve the focused channel; prefetch policy belongs to the caller).

## Resolver (UI thread, pure)

- Live `{base}/live/{u}/{p}/{id}.{m3u8|ts}`, movie `{base}/movie/{u}/{p}/{id}.{containerExt || row ext}`, episode
  `{base}/series/{u}/{p}/{episode}.{ext}`; credentials path-encoded (`p@ss/1` → `p%40ss%2F1`).
- Live format: lesson `nohls:{source}:{rid}` / `nots:{source}:{rid}` (7 d) > `formatPreference` > `formatHint` > `target.liveFormats`
  order; only formats the target lists are chosen. `cfg.outputs` is never a gate and only breaks the tie when the target lists no
  order. `alternate: true` swaps to the other format once (if the target has it) and stores the lesson (clearing the opposite one).
- Catch-up: `/timeshift/{u}/{p}/{durMin}/{YYYY-MM-DD:HH-MM}/{id}.{ext}`, start in server-local time (source-core
  `serverLocalParts`: IANA `serverTz`, else `serverOffsetMin`). `alternate: true` advances to `/streaming/timeshift.php?…`, then
  `/timeshift.php?…` (at most 2 more), remembered per source as `tshape:{source}` for 30 d; a further alternate throws and resets.
- Returns `PlayerSource { id: ItemKey (EpisodeKey for episodes), url, live, hints.filename, metadata { title, artworkUrl },
  meta.tuo: ItemRef, refresh → same URL }`.

## Budgets (measured, report only)

| Entry | Size (min + gzip, excl. @monktv/source-core, @monktv/player-core) | Target |
|---|---|---|
| `./descriptor` | 871 B | ≤ 1 kB |
| `./resolver` | 1.14 kB | ≤ 1.5 kB |
| `.` (includes the descriptor it extends) | 5.49 kB | ≤ 3.5 kB (over, see Deviations) |

Node ingest of the user-scale fixture (9,086 live + 30,809 VOD rows + 7,463 series; parse + normalize + emit over an in-memory
transport): **≈ 80 ms** (budget 1.5 s; `test/normalize.test.ts` prints a `[report]` line). Full user-scale sync against the local
mock (HTTP + brotli): well under 1 s.

## Tests

`test/detect.test.ts` (detection table incl. the stray `mac=` and the Stalker conjunction through `detectInput`),
`test/normalize.test.ts` (user-scale fixture: counts, 161 separators, cats merge, ext mapping, details, EPG; ingest budget),
`test/integration.test.ts` (local mock: probe = 1 request, auth=0, Expired, ttfb timeout, user-scale sync, bulk=512/truncate,
ignorecat loop guard, 3-failure guard, streaming = JSON.parse rows, caps, paused/abort, redacted logs, detail/EPG, conformance kit
with 0 failures), `test/resolver.test.ts` (zero network, precedence table, lesson flow, Europe/Rome DST catch-up, shapes, encoding).

## Deviations

- **Root size** 5.49 kB vs the 3.5 kB target: the root re-exports the descriptor it extends (0.87 kB) and holds the normalizers for
  three lists, two details, account and EPG plus the fallback engine. Budgets are report-only for the first build; the architect
  should restate the target (≈ 6 kB with +10 %) or accept a split (e.g. `./detail`) before freezing.
- An inactive account (auth 1 + Expired/Banned/Disabled) is returned as `{ ok: true, account: { status } }`, not
  `{ ok: false, reason: 'account-inactive' }`: `ProbeResult`'s failure variant carries no `AccountInfo`, and DESIGN §3 wants the
  account screen to show `exp_date`. `addSource` already maps this to `status: 'account-inactive'` (no list download).
- `XtreamCfg` gains public fields: `formatPreference`, `outputs`, `serverTz`, `serverOffsetMin`, `skewMs` (filled by `probe`).
- Row `cats` are indices into the `Category[]` passed to `sink.categories()` (= `Category.order`); category ids unknown to the
  category list are dropped from `cats`.
- Catch-up "+ clock skew": the programme start is already a server epoch, so the skew is applied to the catch-up window check
  (a start in the future on the server clock is rejected), not to the start itself.
- A movie whose container extension is junk or outside the `Ext` enum (`Ext.other`) plays as `.mp4`: `RowView` does not carry the
  literal extension.
- `account()` on the session throws `HttpError('parse')` when the panel rejects the credentials or does not answer as Xtream.

## Not yet

- `SyncOptions.cursor` is accepted but not used for resumption: a sync always starts from the first kind (checkpoints are
  emitted as described above).
- Per-row FNV-1a change hashing (`SyncReport.changed` = `rows`); the store decides about skipping unchanged commits.
