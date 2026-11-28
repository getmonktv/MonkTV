# @tuo/catalog-store

Columnar catalog snapshot store (hot/warm/cold columns), derive pass, search, EPG arrays, caches and user state, with ./memory and ./idb backends.

Status: **skeleton** (w0-scaffold). Every exported function throws `not implemented: <name>` until its build unit lands.
Contract types are transcribed from `pkg-design/w3/DESIGN.md`.

## Entry points

- `@tuo/catalog-store`
- `@tuo/catalog-store/memory`
- `@tuo/catalog-store/idb`

## Deviations

- `CatalogStore<MetaRec>`: the `meta` cache record type is a type parameter (DESIGN: `TtlCache<MetaId, Partial<MetaRecord>>`), because meta records are a `@tuo/meta-core` type and the store must not depend on the metadata layer. `MetaId` and `EpgSink` are structural copies of the meta-core / epg-xmltv types.
- Helper types chosen by w0: `TtlCache`, `SortKey`, `SearchOptions`, `SearchHit`, `SearchToken`, `OpenReport`, `ProgressEntry`, `GroupPrefs`, `UserState`. `EpgWindow` layout used by the app fakes: `ch[i]` is the i-th requested channel and its programmes are `[offsets[i], offsets[i+1])` in `start`/`stop`/`title`.

## Not yet
