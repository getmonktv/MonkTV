# @monktv/catalog-store

Columnar catalog snapshot store (hot/warm/cold columns), derive pass, search, EPG arrays, caches and user state, with
`./memory`, `./idb` and `./sqlite` backends (DESIGN `docs/design/iptv-app.md` §2.2, §2.5, §2.7, §2.8).

## Entry points

- `@monktv/catalog-store`: `createCatalogStore(backend, { deviceClass, now, exclude?, onWarning? })`, `readHotDirect`,
  `sectionFromExport`, `openBackendWithFallback`, `KvTtlCache`, user-state helpers, contract types. Never imports `idb`.
- `@monktv/catalog-store/memory`: `createMemoryBackend()` (Maps; fault injection: `inject(op, err, times)`, `plantOrphan`,
  `plantManifest`, `stats`).
- `@monktv/catalog-store/idb`: `createIdbBackend({ name? })` over `idb@8.0.4`. DB `tuo-catalog` v1, stores `chunks`,
  `manifests`, `cache`, `user`, `secrets`. `putGeneration` is one readwrite transaction over `chunks` + `manifests`;
  `QuotaExceededError` becomes `StoreError('STORAGE_QUOTA')`.
- `@monktv/catalog-store/sqlite` (React Native): `createSqliteBackend(db, { secrets })` over an opened expo-sqlite database, and
  `createSecureStoreSecrets(SecureStore, options?)` over expo-secure-store. Both are passed in, so the entry has no Expo import:

  ```ts
  import * as SecureStore from 'expo-secure-store';
  import { openDatabaseAsync } from 'expo-sqlite';
  const backend = await createSqliteBackend(await openDatabaseAsync('tuo-catalog.db'), { secrets: createSecureStoreSecrets(SecureStore) });
  ```

## `./sqlite`

- **The database file must be used by nothing else**, not even to read: expo-sqlite gives every opener of a file the same
  connection, and overlapping reads of one connection share the first one's snapshot. It must support WAL (`:memory:` is
  refused). `user_version` is the schema version; an unknown one is refused, not deleted.
- **Transactions.** Queries started elsewhere on the connection join `withTransactionAsync`, so generation commits use
  `withExclusiveTransactionAsync` (a connection of its own). As in IndexedDB, calls also keep their order: a write waits for
  every earlier call, a read for the earlier writes. So our own writes never meet `database is locked`, and a read
  always sees the last commit. Reads wait while a commit runs, kv reads included.
- **kv** is JSON text plus one blob with the numbers of every `Uint32Array`. What is really stored, by the store and the app:
  JSON values (caches, `user`, `epgd:*`, `epg:#`, `app:sync`), `undefined` fields (`app:sources` with no active source, details)
  and `Uint32Array` (`epg:*`). Every number is kept (`NaN`, `-0`). Everything else (`Map`, `Set`, `Date`, other typed arrays,
  buffers, classes, cycles, lists with holes) is refused with `STORAGE_FAILED`, as are keys with a NUL or a lone surrogate.
  An object used twice in one value comes back as two.
- **Full disk.** expo-sqlite has no error code for it, only SQLite's text: `Error code 13: …` from a statement, `database or
  disk is full` from `COMMIT`. Both become `StoreError('STORAGE_QUOTA')`; other errors are passed on as they are.
- **Secrets** never enter the database. SecureStore documents no size limit, but says that some iOS releases refused values
  "above roughly 2048 bytes", so entries are ASCII and at most 2,000 bytes. A larger value is split: its parts go into the one
  of two slots that is not in use, and one last write of a small head entry makes them the value. A crash leaves the whole old
  or the whole new value. The head also counts the parts that may exist (SecureStore cannot list them), so the next write or
  delete of that key removes what was left. A missing or wrong part is an error (`open()` then drops that source's snapshot and
  it syncs again). Make one instance per app: it runs its calls one at a time. Cost (synthetic, 9,086 live rows):
  1 entry for a shared login or token (about 50 characters), but 380,506 characters and 210 entries when every row has its own
  token. Android's SecureStore rewrites its whole file on each write, so the second case must be timed on a device.

## How it works

- **Writer** (`store.writer(source, kinds, { pairs })` → `CatalogSinks & { commit, abort, templates, capped }`): batches are packed
  into growable typed arrays; names are one UTF-8 blob + Uint32 offsets; icons and URL locators share a per-source prefix table
  (prefix = scheme + authority + path up to the last `/`), ids Uint16 (Uint32 above 65,535 prefixes). Secret prefixes
  (`isSecretPrefix`, or a path pair equal to a template / writer pair) and secret values are `null` in the persisted table
  and live in ONE `backend.secrets` record per source (`secrets:<source>`, written once per commit, read once per section
  load). A secret value is a credential-like query value (`SECRET_PARAM_RE`) of a URL, or a credential inside the play
  extras: userinfo, an Xtream-shaped `/live|movie|series|timeshift/U/P/` pair or a secret query value in a catch-up source
  or header, and the whole value of an `Authorization` / `Cookie` / token-like header or DRM key property. It is interned once
  per distinct value and replaced in the stored suffix or extras by a `\0<id>\0` reference, so a playlist-wide `?token=`
  costs one secret entry, not one per row, and no credential ever enters a chunk. Readers (`icon`, `locator`, `extras`,
  `episodes`) restore the references from the resolved table.
  Categories are CSR (`members`); `added` / `rating` orders are precomputed; per-section widths: `epgIdx` u16 → u32 above
  65,534 ids, `rid` i32 → f64 (an id ≥ 2^31) → string table (a string id). Every row gets an FNV-1a hash; an unchanged refresh
  skips the commit (`changed: 0`, no `putGeneration`), otherwise `changed` counts the rows whose hash is new. Admission caps
  (`INGEST_LIMITS[deviceClass]`, per kind and total) end in `manifest.sections[kind].partial = { cap, seen }`. Columns are
  stored as chunks (numeric ≤ 64k elements, blobs/JSON ≤ 1 MiB) under `<source>:<gen>.<rev>:<kind>:<column>:<n>`;
  `putGeneration` swaps atomically and drops the previous generation's unreferenced chunks. Readers keep gen N until N+1
  has committed.
- **Tiers.** hot: `name.*`, `icon.*`, `pfx`, `flags`, `ext`, `num`, `cat.*`, `ord.*`, `reps.*`; warm: `year`, `rating10`,
  `tmdb`, `added` (series: `updated`), `archiveDays`, `epgIdx` + `epg.j`, `group`; cold: `rid.*` (loaded with the worker
  snapshot because `Section.rid` is synchronous); lazy: `hash`, `loc.*`, `xtr.j` (extras), `ep.*` (episodes).
- **Derive** (`store.derive(source)`, gen x.1 = rev + 1): `cleanTitle`; movie version groups = same TMDB id AND
  `titlesAgree`, or identical cleaned title + year without TMDB id; live variant groups by `variantKey`; series are not grouped;
  `reps(cat)` = first member of each group per category; `ord.name` sorted with plain `<` on the cleaned (VOD) / folded (live)
  key; the folded haystack stays in memory. Only the four new columns are written.
- **Search** (worker only): uFuzzy `{ intraMode: 1 }`, needle folded + `uFuzzy.latinize`; the focused kind is searched first;
  ≤ 50 hits per section; an all-digit query matches the live channel `num` first; adult rows (flag or adult category) are
  excluded unless `includeAdult`, locked categories (`user.groups(source).locked`) always, plus `CatalogStoreOptions.exclude`.
  `prev` tokens reuse `uf.filter(haystack, needle, prevIdxs)` only where uFuzzy's per-term error rules cannot widen (previous
  last term ≥ 5 chars with a non-digit, or a new term starts), so results equal a fresh search (tested).
- **EPG** (`store.epg.writer(source)`): programmes are packed per source as CSR by channel (normalized id), start/stop
  Uint32 epoch seconds, title string table; `desc` is a separate kv record read on demand. `window`/`nowNext` take live row
  indices of the source and map them through `user.epgMatch(source, rid)` (persisted matches are keyed by the channel's rid,
  so they survive refreshes and the M3U/Xtream fallback) or the row's epg id; binary search per channel.
- **Episodes** (`EpisodeSink`): JSON chunks of ≤ 64k episodes keyed by series, locators prefix-compressed like rows.
- **Caches**: `details` and `meta` are `KvTtlCache`s (7 d, LRU cap 3k on `tv`/`tv-low`, else 20k). `set()` refuses
  `Error` instances: error responses are never cached by contract.
- **User state**: favorites, history (200), progress `{pos, dur, at}` per ItemKey / EpisodeKey, watched rule
  (`pos ≥ 0.9 × dur` or `< 120 s` left, explicit marks win), group prefs, EPG matches, PIN. `USER_FORMAT = 3` with migrations
  from the unversioned record (3 drops the format-2 EPG matches, which were keyed by row index). The PIN is salted SHA-256 through `crypto.subtle`; without it (insecure origins on old TVs) a
  documented weak fallback (1,000 FNV-1a rounds) is used. The parental PIN is a UI lock, not a security boundary.
- **Recovery** (§2.2): `open()` discards sources whose `format` differs (`resync`), deletes orphan chunks, requests
  `navigator.storage.persist()` once on IDB without awaiting it (Firefox can hold it on a prompt). Quota: evict half of the
  meta/details LRU, retry once, else keep the generation in memory (`memory-only` warning via `onWarning`).
  `openBackendWithFallback(() => createIdbBackend(), () => createMemoryBackend())` covers an IDB that fails to open.
- **UI thread**: `readHotDirect(backend, source, kind)` reads the manifest and hot columns only (§5.8);
  `store.exportHot(source, kind, only?)` returns `buf.slice(0)` copies plus a `transfer` list, and
  `sectionFromExport(x, base?)` rebuilds or updates the Section on the UI side (e.g. only the derived columns after derive).

## Measured (synthetic user scale: 9,086 live / 24,985 VOD / 7,463 series)

| | measured | budget |
|---|---|---|
| Node pack (sinks → columns) | ≈ 80 ms | ≤ 400 ms (test asserts ≤ 2x) |
| Node derive | ≈ 100 ms | ≤ 600 ms (asserts ≤ 2x) |
| Search keystroke p90 | ≈ 3-5 ms | ≤ 30 ms (asserts ≤ 2x) |
| Snapshot bytes | 3.82 MB | ≤ 6 MB (asserted) |
| IDB write / read, Chromium | ≈ 6 / 4 ms | ≤ 60 / 40 ms (asserted) |
| IDB write / read, Firefox | ≈ 13 / 5 ms | report |
| IDB write / read, WebKit | ≈ 4 / 4 ms | report |
| Root entry, min+gz excl. deps | 13.9 kB | target 7 kB (report) |
| `./idb` / `./memory`, min+gz excl. deps | 979 B / 666 B | ≤ 1.5 kB (report) |
| `./sqlite`, min+gz excl. deps | 3.59 kB | report |

## Tests

- `pnpm vitest run packages/catalog-store`: contract suite against `./memory`, `./idb` (fake-indexeddb) and `./sqlite`
  (`node:sqlite` behind `test/expo-sqlite-shim.ts`: real SQLite, but not expo-sqlite's native side), user-scale round
  trip with the w1 generator (`fixtures/iptv/gen.mjs`), widths, secrets scan of every chunk, unchanged refresh, caps, derive,
  search, export, TtlCache, user state, quota and fallback.
- `pnpm exec playwright test -c packages/catalog-store/test/browser/playwright.config.ts`: the same contract suite on real
  IndexedDB in Chromium, Firefox and WebKit (root Vite serves `test/browser/index.html`, which imports `src`), plus the
  user-scale write/read benchmark (median of 3).

## Deviations

- `CatalogStore<MetaRec>`: the `meta` cache record type is a type parameter (DESIGN: `TtlCache<MetaId, Partial<MetaRecord>>`),
  because meta records are a `@monktv/meta-core` type and the store must not depend on the metadata layer. `MetaId` and `EpgSink`
  are structural copies of the meta-core / epg-xmltv types.
- `Backend` gained `kind`, `manifests()` and `deleteSource()` (open, readHotDirect, format discard, remove source), and
  `putGeneration` also deletes the previous generation's unreferenced chunks in the same transaction.
- `ManifestSection` (named) gained `hash` (section FNV-1a) for the unchanged-refresh skip.
- `epg.window` / `nowNext` / `desc` take an optional trailing `source` (DESIGN has no source argument; the app's DataClient
  passes one). `ch` are live row indices of that source. `epg.writer()` also has `abort()`.
- `writer()` takes an optional third argument `{ pairs }` and the returned writer has `templates(t)`: the store needs the
  credential pairs to recognise short `/U/P/ID` prefixes as secret.
- The writer also has `capped(kind, { cap, seen })`: a source that applied an admission cap itself (`SyncReport.capped`)
  declares it before `commit()`, so the section is committed with `manifest.partial` (DESIGN §2.8).
- `SearchOptions.includeAdult` added; `CatalogStoreOptions` gained `exclude` and `onWarning`; the store also exposes
  `exportHot`, `removeSource` (it waits for the source's writes in progress; they and older writers are rejected with
  `StoreError('REMOVED')` and leave nothing), `groupOf` (rows of one derived group), `userRecord` (a copy), `warnings`.
- `LiveRow.cats` etc. are read as indices into the categories array given to the sink.
- `imdb` and `epgShiftMin` are part of the row hash but not stored as columns (no Section/RowView field carries them).
- `order('name')` before gen x.1 returns provider order.
- Helper types chosen by w0: `TtlCache`, `SortKey`, `SearchOptions`, `SearchHit`, `SearchToken`, `OpenReport`, `ProgressEntry`,
  `GroupPrefs`, `UserState`. `EpgWindow` layout: `ch[i]` is the i-th requested row and its programmes are
  `[offsets[i], offsets[i+1])` in `start`/`stop`/`title`.

## Not yet

- Root entry size: 13.9 kB min+gz excluding deps against the 7 kB target (report-only budget). The packing, search, EPG,
  cache and user-state code all live in the root entry; splitting the writer/derive (worker-only) from the read path into a
  subpath is the obvious next step once the app's import graph is known.
- `./sqlite` on real devices: the Node tests do not run expo-sqlite or expo-secure-store.
- `TtlCache` LRU recency after a restart is approximate: touches on `get()` are persisted with the next write.
