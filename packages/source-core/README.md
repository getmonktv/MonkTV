# @tuo/source-core

Domain model and plugin contracts for @tuo IPTV sources: descriptors, sync sessions, play resolvers, HTTP lanes, connection guard, names, bounded JSON ingest. No DOM, no runtime deps on the root entry.

Status: **skeleton** (w0-scaffold). Every exported function throws `not implemented: <name>` until its build unit lands.
Contract types are transcribed from `pkg-design/w3/DESIGN.md`.

## Entry points

- `@tuo/source-core`
- `@tuo/source-core/json-stream`
- `@tuo/source-core/testing`

## Deviations

- `AppPluginsUi` takes the meta/subtitle entry types as type parameters (`AppPluginsUi<MetaEntry, SubtitleEntry>`): `MetaProviderEntry` lives in `@tuo/meta-core`, which depends on this package. The app binds them in `apps/iptv/app/src/contracts`.
- Helper types chosen by w0 (DESIGN names them without a shape): `DeviceClass`, `Logger` (= player-core `Logger`), `ByteChunk`/`ByteReaderLike`, `ResponseLike`, `IngestLimits`, `SecretStore`, `SourceDeps`, `AddSourceResult` (one variant per §3 outcome), `ActiveSource`, `CleanTitle`.

## Not yet
