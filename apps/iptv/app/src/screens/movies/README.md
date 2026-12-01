# VOD screens: Home, Movies, Series, Detail, Search (unit w3-vod)

The five screens in `screens/{home,movies,series,detail,search}` code against `src/contracts` through `useServices()` and
`src/focus`. They never import `player/` or `platform/`, and from `data/` only its small pure helpers.
`@monktv/meta-core` is used for `imageUrl()` only, and `@monktv/source-core` for `cleanTitle`/`titlesAgree` (the helpers the store's derive pass uses).

## Layout

| File | What it holds |
|---|---|
| `movies/model.ts` | Pure grid model: `gridView(section, cat, sort)` (reps only, cached per section), `gridRows` (row start offsets as a `Uint32Array` or an `Array`), cell sizes, `posterUrl` (w185 on tv-low, §4.5), `hotRow` for the canPlay badge. The list choices the perf list probe measures are in `src/listProbe.ts` (`?listprobe=` sets them at start) |
| `movies/store.ts` | Per-list zustand store: the focused position (cleared when the remote leaves the posters), the scroll hook of the mounted grid (remote focus only) and the held-key detector (> 8 Hz → placeholders, `src` after 120 ms of rest) |
| `movies/grid.tsx` | `PosterCell`, `PosterGrid` (LegendList of rows of N posters, `getFixedItemSize`, index keys, `drawDistance` = one row on TV), `CategoryRail` (200 ms focus rest; names and order: `settings/categories.ts`), `SortBar` |
| `movies/catalog.tsx` | Categories (a button that opens the list on a small screen) + header with the sorts + grid, shared by Movies and Series; emits `nav:category-painted` |
| `movies/hooks.ts` | `useUserTick`, `useSyncStatus` (subscriptions to `user.on` / `sync.on`) |
| `movies/testkit.tsx` | Test-only: layout stubs for jsdom (ResizeObserver, `getBoundingClientRect`, `clientWidth/Height`), norigin `init`, the `harness()` around the w0 fakes |
| `detail/progress.ts` | §2.1 rules: next episode, next-up for Continue watching (keys and the resume rule: `data/item-key.ts`) |
| `detail/versions.ts` | Version group of a movie, rebuilt from `reps`/`members` |
| `home/model.ts` | Continue watching and favorite channels |
| `search/model.ts` | Debounce, prev-token reuse, stale-response drop, grouping |

## Deviations

- **canPlay on grid cells** (only a 'no' shows anything) uses a `RowView` built from the hot columns (`name`, `ext`, `containerExt`). `rid` is not a
  hot column, so the badge row's `ref.rid` is the row index. The alternative was one `data.row()` RPC per visible poster. The
  detail screen uses real rows from `data.row()`.
- **Versions picker**: `SectionView` (§5.18) does not expose the derive pass's `group` column. The group is rebuilt on the UI
  thread from what it does expose: the non-representative members of the row's categories whose `cleanTitle` (and year)
  agree with the representative's, checked with `titlesAgree`. The TMDB-id condition cannot be checked without the cold
  `tmdb` column. Suggested contract addition: `SectionView.group?(i)` or `versions(i)`.
- **Resume / start over**: `PlayRequest` has no start offset. "Start over" writes `pos: 0` to `user.progress` before
  `playback.play()`, and "Resume" leaves it as it is. This assumes the PlaybackController resumes from `user.progress` on load.
  Detail also calls `user.pushHistory(ItemKey)` on play, because Home's Continue watching reads its candidates from history.
- **Home rid → index**: `DataClient` has no reverse lookup from an `ItemRef` to a row index. Home feature-detects
  `data.indexOf(ref)`, which FakeDataClient has. Without it, Continue watching and favorite channels stay empty, but the
  recently-added rows still work. Suggested contract addition: `DataClient.indexOf(ref)` (or `rows(refs)`).
- **Images** use RNW `Image` with explicit style width/height and `source.{width,height}`. They have no `loading="lazy"`.
  RNW renders a background image plus a hidden `<img>`, so a raw `<img decoding="async">` would need a `.web.tsx` file, and
  bundler extension resolution for that is not set up for screens yet.
- **Perf marks**: `nav:category-painted` and `search:results` fire from the passive effect of the commit that painted the
  change, not from a `requestAnimationFrame` (rAF was unreliable under jsdom). w4 can move them to a rAF if it measures a gap.
- **React Query** is not used. Provider detail is cached by the store (`details` TTL cache), and no `QueryClientProvider` is
  part of the contracts.
- **Non-TV search debounce** is 60 ms. The spec only fixes TV, at 150 ms.

## Not yet

- Focus-rest 300 ms metadata prefetch on grids (stretch).
- m3u-only series episodes: there is no `DataClient.episodes()`, so the detail relies on `data.detail()` returning
  `SeriesDetail.episodes` in both modes.
- Auto-next countdown (stretch, player-side).
- Parental lock UI: hidden and locked categories are left off the rail. PIN entry belongs to Settings.
