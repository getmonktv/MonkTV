# @monktv/source-core

Domain model and plugin contracts for @monktv IPTV sources: descriptors, sync sessions, play resolvers, HTTP lanes, connection guard, names, bounded JSON ingest. No DOM, no runtime deps on the root entry.

Status: **implemented** (w1-source-core). Contract types are transcribed from `docs/design/iptv-app.md` (§2.1-§2.6, §2.8, §3).
`@monktv/player-core` is a peer dependency: types plus `redactUrl` / `redactHeaders` at runtime.

## Entry points

- `@monktv/source-core`: types, and the helpers below. Every module is side-effect free, so a consumer pays only for what it imports.
- `@monktv/source-core/json-stream`: `createJsonItemStream(onItem)`, a thin wrapper of `@streamparser/json@0.0.26`
  (`new JSONParser({ paths: ['$.*'], keepStack: false })`, `onValue` / `write` / `end` / `isEnded`). Worker side only.
- `@monktv/source-core/testing`: `runSourceConformance(o)`, the plugin conformance kit. Framework-agnostic: returns `ConformanceFailure[]`.

## Modules (root)

| Module | Exports |
|---|---|
| names | `cleanTitle` (→ `{ title, year?, tags, lang? }`), `foldAscii`, `normalizeChannelName`, `isSeparatorName`, `variantKey`, `jaroWinkler`, `tokenDice`, `titlesAgree` (Dice ≥ 0.8 or JW ≥ 0.92) |
| input | `prepareInput` (trim, `&amp;`, legacy base64, triplet, `xtream://` `xstream://` `xtreamcodes://` `xc://`, default `http://`), `parseUrl`, `parseQuery`, `queryValue`, `normalizeHost`, `splitTriplet`, `parseXtreamStreamPath` |
| detect | `detectInput(input, descriptors, target, { inBuild? })`: score desc, then priority desc; `transport-unsupported` / `plugin-not-in-build` |
| http | `createHttpRouter(transport, { policy?, now?, setTimeout?, clearTimeout?, paused?, meterFor?, pageProtocol?, timeoutMs? })`, `classifyFinalUrl`, `HttpError` (`kind`: cors, network, timeout, aborted, too-large, parse, cooldown, mixed-content) |
| guard | `createAccountMeter(maxConnections)`, `createConnectionGuard(meter \| (account) => meter)`, `NoSpareSlotError` |
| record | `addSource`, `resolveSourceRecord`, `loadActiveCfg`, `noteLiveSync`, `reprobeSourceRecord`, `wipeSourceSecrets` |
| json | `readJsonBounded(body, o)`, `INGEST_LIMITS`, `ingestLimitsFor(target)` |
| rid / url | `fnv1a32`, `ridFromM3uEntry`, `ridFromSeriesName`, `stripCredentials`, `hasCredentials`, `isSecretPrefix`, `buildFromTemplate`, `templateOf`, `locatorUrl`, `extFromString`, `extName`, `TEMPLATE_PATTERNS` |
| time | `serverLocalParts(epochSec, { tz?, offsetMin })`, `supportsTimeZone`, `clockSkewMs`, `formatTimeshiftStart` (`YYYY-MM-DD:HH-MM`), `serverOffsetMin(time_now, timestamp_now)` |
| log | `createRedactingLogger(sink, () => secrets)`, `maskSecrets`, `redactForLog` |
| lessons | `createLessonStore(kv, now?)`, `createMemoryKv`, `LESSON_TTL` |

### Behaviour notes

- **Lanes.** One client per `scheme://host[:port]`. Foreground and background lanes, one request in flight each, 250 ms between starts.
  The background lane waits while `paused()` is true (re-checked every 500 ms; `router.resume()` wakes it at once). 401/403 block the
  host for 300 s; 429/503/513 for `Retry-After` clamped to [30 s, 900 s] (60 s without the header). Requests during a cooldown reject
  with `kind: 'cooldown'` and `retryAt`; the response that starts one has the same `retryAt` (callers that retry use it). Non-2xx
  responses resolve with their status and no body. `paused()` and the cooldown are checked again when a request gets its meter slot: it
  gives the slot back and stays first in its lane (pause), or is rejected (cooldown).
- **`as: 'bytes'`** returns `body`, a counted `ByteReaderLike` (`bytesRead`). The lane stays occupied until the body ends, errors or
  is cancelled, so callers must read to the end or `cancel()`. `timeoutMs` covers the response head in this mode; `maxBytes`, the
  caller's signal and `bodyIdleMs` bound the body. In `json` / `text` mode `timeoutMs` covers the whole body.
- **Stalled bodies.** When one body read gets no data for `policy.bodyIdleMs` (default 30 s, `0` = no limit), the body is cancelled, the
  lane and the meter slot are free again and the read rejects with `kind: 'timeout'`. Each chunk starts the time again, and it only runs
  during a `read()`, never while the caller is not reading. A response without a body stream arrives as one chunk, so there it bounds
  the whole download: raise it on such a transport if downloads take longer. Abort and timeout end these reads too.
- **Simple GETs.** `method: 'GET'`, `credentials: 'omit'`, never `Content-Type`; when `transport.corsApplies` no headers at all.
  Status 0 / opaque → `cors`; a fetch `TypeError` → `cors` where CORS applies, `network` on native; an `http:` request or final URL
  from an https page (`pageProtocol: 'https:'`) → `mixed-content`.
- **Combined ceiling** (`AccountMeter`). `max ≥ 2`: streams + API ≤ max, and the background lane only starts when a slot stays free
  for the foreground. `max = 1`: one API slot for both lanes (foreground first), the foreground may run beside the single stream, the
  background never does. Waiters are served stream → foreground → background. Unknown max = 1.
  A background request already in flight when a stream starts finishes first (it is not cancelled).
- **Guard.** `main` / `probe` revoke this device's previews first, then its oldest main leases, calling `onRevoke` callbacks
  (subscribing after a revoke fires at once). `preview` is granted only with a spare slot (`NoSpareSlotError`, `code: 'no-spare-slot'`).
- **Records.** Credential-record layout (all JSON values in `deps.secrets`): `<secretsKey>` secret cfg fields of `record.plugin`;
  `<secretsKey>:fallback` the original input (`fallback.inputKey`); `<secretsKey>:upgrade` the full cfg of the upgrade candidate of a
  kept-M3U record; `<secretsKey>:degraded` the fallback plugin's secret fields while degraded. `secretsKey = 'source:<SourceId>'`.
  `record.cfg` never holds a secret. `noteLiveSync` implements the runtime fallback (2 failures, or an empty live list after the
  account check → `degraded`, same `SourceId`); `reprobeSourceRecord` makes at most one probe per 24 h.
- **Names.** `variantKey` keeps the country prefix (`us:cnn` ≠ `au:cnn`) and keeps `+1`/`+2` timeshift channels as their own group
  (other content); separators and empty names give `''`. `cleanTitle` never returns an empty title for non-empty input
  (`"Raw (2016)"` → `raw`). Tags are canonical upper case (`FHD`, `4K`, `SUB ITA`, `HEVC`, `K`, ...).
- **rids.** FNV-1a runs over UTF-8 bytes and yields a number; `#n` tie-breaks need one `seen` map per kind and sync.
- **Time.** One `Intl.DateTimeFormat` per zone (cached; an unsupported zone is detected once with try/catch and falls back to the fixed
  offset). Midnight rendered as `24` by older engines is mapped to `0`.

## Conformance kit

`runSourceConformance({ plugin, resolver?, cfg, secrets, fetch, mockStats?, detectInputs?, kinds?, target? })` runs the plugin
through a router over the given `fetch` (spacing 0, no router-side pause, so the plugin's own behaviour is measured) and reports:

| check | rule |
|---|---|
| `probe-requests` | probe ≤ `capabilities.probeRequests` requests (default 1) |
| `batch-size` | every `rows()` batch ≤ 1000 (and ≤ `limits.batchRows`) |
| `paused` | no request starts while `paused()` is true (a 120 ms paused window before sync) |
| `abort` | sync settles < 100 ms after abort (abort at the first batch or 20 ms) |
| `secret-leak` | the redacted log, every emitted row, category, extras, episode, locator, checkpoint and SyncReport (template `pair` excluded) contain no secret value (JSON scan, raw / URI-encoded / JSON-escaped) |
| `detect-pure` | detect is synchronous, deterministic, and makes no request |
| `resolve-network` | resolve makes no network call (ctx.http over a fetch that throws, plus the counted fetch) |
| `limits` | with caps at half of what the plugin delivers: rows ≤ `maxRows`, `SyncReport.capped` set, batches ≤ `batchRows` |
| `categories` | `categories()` appends: no category of a kind is sent twice, and a row only refers to categories already sent |
| `mock-concurrency` | with `mockStats`: `maxApiConcurrent` ≤ 2 (one per lane) |

The self-test (`test/conformance.test.ts`) has a conforming fake plugin (0 failures) and a deliberately bad one that breaks every rule;
all checks above are reported for it.

## Budgets (measured, first build: report only)

| Entry | Size (min + gzip, excl. @monktv/player-core, @streamparser/json) |
|---|---|
| `.` whole root | 13.41 kB (size-limit) |
| `./json-stream` | 433 B |
| `./testing` | 6.63 kB |
| tree-shaken: `prepareInput, parseQuery, queryValue` (descriptor helpers; size-limit row) | 1.57 kB |
| tree-shaken: names (`cleanTitle, titlesAgree, variantKey, ...`) | 2.22 kB |
| tree-shaken: `createHttpRouter, createAccountMeter, createConnectionGuard` (size-limit row) | 4.56 kB |
| tree-shaken: record orchestration (`addSource, resolveSourceRecord, reprobeSourceRecord, noteLiveSync`; size-limit row) | 2.51 kB |
| tree-shaken: `readJsonBounded, INGEST_LIMITS` | 1.24 kB |

The whole root is over the 5 kB target (see Deviations). Ingest: 12.2 MB / 31k rows, `JSON.parse` mode 32 ms, streaming mode
≈ 200 ms in Node on the dev machine (perf judge bench: 21-29 ms / 181-218 ms); both modes yield identical items.

## Deviations

- `AppPluginsUi` takes the meta/subtitle entry types as type parameters (`AppPluginsUi<MetaEntry, SubtitleEntry>`): `MetaProviderEntry` lives in `@monktv/meta-core`, which depends on this package. The app binds them in `apps/iptv/app/src/contracts`.
- Helper types chosen by w0 (DESIGN names them without a shape): `DeviceClass`, `Logger` (= player-core `Logger`), `ByteChunk`/`ByteReaderLike`, `ResponseLike`, `IngestLimits`, `SecretStore`, `SourceDeps`, `AddSourceResult` (one variant per §3 outcome), `ActiveSource`, `CleanTitle`.
- `readJsonBounded` does **not** `import('./json-stream')` itself: the caller injects `loadStream: () => import('@monktv/source-core/json-stream')`.
  A dynamic import in the root would put `@streamparser/json` into every UI-thread bundle that imports the root (descriptors do), which
  DESIGN §1.4 forbids and `tests/no-peer-imports.mjs` rejects. Without `loadStream`, a body above the cap rejects with
  `JsonBoundedError('no-stream-parser')`. JSON.parse failures below the cap are re-fed to the streaming parser to salvage the items
  before a truncation (`truncated: true`); malformed input rejects with `kind: 'invalid'`. The result adds `hardStop?: true`.
- `detectInput` takes a 4th optional argument `{ inBuild }` (as the unit spec says; DESIGN shows three).
- `SourceRecord` gains optional `health?: { liveFailures; degradedAt?; nextProbeAt? }` (runtime-fallback bookkeeping), and
  `ActiveSource` gains `secretsKey` (where this mode's secret fields live; merge with `loadActiveCfg`).
- `ConnectionGuard` from `createConnectionGuard` also exposes `leases(account)` for diagnostics.
- A probe that returns `{ ok: false, reason: 'account-inactive' }` (no AccountInfo) yields `account: { status: 'inactive' }`.
- `createHttpRouter` returns `HttpRouterExt` (`resume()`, `hosts()`); the default lane is `background`; the default timeout is 30 s.
- A fetch `TypeError` maps to `network` (not `cors`) when the transport has `corsApplies: false` (native: no CORS exists there).
- Size: the root measures 13.41 kB gz against the 5 kB target. It bundles the router, meter/guard, record orchestration, names, input,
  rid/url, JSON, time, log and lessons; consumers tree-shake (numbers above, tracked as size-limit report rows). **Open architect
  decision, required before the budgets freeze (+10 %):** either split the root into subpaths (e.g. `./http`, `./record`), which changes
  the package layout of DESIGN §1.1 and the unit spec's "exported from '.'", or restate the source-core budget per tree-shaken consumer
  and freeze those rows instead of the whole root. Until then the whole-root number must not be frozen.
- `AccountMeter.acquireApi(lane, signal?)` / `acquireStream(signal?)` take an optional signal: an abort while waiting drops the waiter
  and rejects with `MeterAbortError`. The router passes the request's signal, so a request waiting for a meter slot honours abort at once.
- `ConnectionGuard.acquire('main' | 'probe')` registers the lease as pending before the meter grants it, so overlapping acquires (fast
  zaps, React StrictMode double effects) see each other: the older pending acquire is revoked, its meter wait cancelled, and its promise
  rejects with `LeaseSupersededError` (`code: 'superseded'`). `leases()` lists granted leases only.
- `AddSourceResult` gains `{ status: 'retry-later'; reason: 'cooldown' | 'aborted'; retryAt? }`: the probe never reached the provider
  (router auth/Retry-After cooldown, or the caller aborted). It is not a §3 outcome: no record is created and no re-probe is scheduled;
  `reprobeSourceRecord` returns `probed: false` with the record unchanged. Plugins must let `HttpError` kinds `cooldown`/`aborted`
  propagate (throw) instead of mapping them to `reason: 'network'`.
- `HttpClient.get` and `FetchLike` take `redirect?: 'follow' | 'manual'` (default: not passed on, so the transport follows). With
  `'manual'` the 3xx is the result and its target gets nothing. Native fetch forwards a hand-set `Cookie` and `X-*` headers on a
  followed redirect, so every request with identity needs it (source-stalker).
- `SourceCapabilities.probeRequests` (default 1), and the probe reasons `device-rejected` and `moved`. `moved` carries `origin`
  (scheme, host and port only), which `addSource` copies to its `failed` result.
- `templateOf(url)` is lossless: an extension outside the `Ext` enum (mov, flv, wmv, m4v, mpg, webm, 3gp, ...) or not in lower case is
  kept literally in the pattern (`{base}/movie/{u}/{p}/{id}.mov`, `ext: Ext.other`); a URL with a query, fragment, userinfo, trailing
  slash or a non-literal junk extension (`.null]`) returns null, and the caller keeps a `{ k: 'url' }` locator (secret prefix moved to the
  credential record per §2.1).

## Not yet

- Nothing in this unit's scope. The kit's `mockStats` check reads only `maxApiConcurrent` (the mock's `/__stats` shape from w1-fixtures-mock).
