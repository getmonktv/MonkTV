# Live, Player and Guide screens (w3-live)

`screens/live`, `screens/player` and `screens/guide` each export `Screen(p: ScreenProps)` and use only
`src/contracts`, `src/services` (`useServices()`), `src/focus` (norigin), react-native(-web), `@legendapp/list/react-native`
3.7.2 and zustand 5.1.0. `@tuo/source-core` is imported for `variantKey` (the "choose feed" groups) and `RowFlag`.

## Live (`screens/live`)

- Rail: Favorites, History, Catch-up (rows with `RowFlag.archive`), All, provider groups in `order` with channel counts
  (separators excluded); hidden/renamed groups from `user.groups(source)`; runs of more than 20 consecutive categories with
  the same `Prefix:` collapse into one entry (OK toggles it). Rail focus applies after 200 ms of rest (`store.ts`).
- List: Legend List, `getFixedItemSize` (64 px rows, 40 px separator headers), `keyExtractor` = index string,
  `data` = `members(cat)` / `order('provider')` as an `Array.from` copy or the `Uint32Array` itself (`params.listData`).
  One focused index in a per-screen zustand store; cells subscribe with `focused === pos`, so a focus move re-renders two cells.
- Now/next: `data.epg.nowNext` for mounted rows only, batched after 60 ms of rest; rows with `noEpg` are never asked.
- Logos: initials placeholder; while keys repeat faster than 8 Hz a cell that is not showing its logo yet keeps the placeholder
  and sets the src after 120 ms of rest.
- Keys (`keys.ts`): a keydown listener on the host node's `ownerDocument` (no browser globals) maps through `services.keys`;
  handled keys are stopped before norigin's window listener. OK (norigin `onEnterPress`) plays, CH± → `playback.zap`,
  digits → number entry (≤ 6 digits, 2 s commit or OK, name preview, `0` = previous channel), Green/Info → choose feed,
  Guide → `nav.push('guide')`, Back: number entry → overlay → list → rail → `nav.back()`.
- Marks: `nav:category-painted` after the list for a committed rail entry painted; `nav:back-focused` when the screen is
  focused again after the player set `useLiveSession.returning`.

Screen params (the shell maps user preferences to them):

| param | values | default |
|---|---|---|
| `numbering` | `provider`, `group`, `sequential` (1..n file order) | `provider`, or `sequential` when the source has no numbers |
| `listData` | `array`, `typed` | `array` |
| `okPreviews` | `1` = "OK previews first" (first OK plays in the preview pane, second OK goes full screen) | off |

## Player (`screens/player`)

Sets the persistent layer to `full`; HUD (number, name, now/next with progress, clock) hides after 5 s and returns on any key.
Up/Down and CH± zap; Left = channel list of the list played from; Right = last channels; Guide = mini-guide; Yellow = audio,
Blue = subtitles (from `PlaybackState.tracks`); Red = catch-up "watch from start" when the row has `archiveDays`; errors
show the category text plus the stable code. Back closes an overlay, else stops (or returns to the preview layout with
`params.preview = 1`), sets `returning` and calls `nav.back()`. Params: `idx`, `preview`, `serverSkewMs`.

## Guide (`screens/guide`, stretch)

Scoped to the rail entry selected in Live, preview band on top, vertical Legend List of rows, a 2 h window snapped to 30 min
with the now-line at ~1/3 on open, programmes by binary search (`grid.ts`), "No information" block for rows without data,
"Earlier" programmes from `data.epg.archive` for archive channels once the window is older than now − 2 h, time-aligned
Up/Down through norigin `onArrowPress`, Left/Right past the window edge (and FF/RW) shift it by 30 min.

## Deviations / not yet

- Legend List 3.7.2 renders no cells when `data` is a `Uint32Array` (checked under jsdom); `listData: 'typed'` is kept for
  w4 to measure in a browser, the default is the `Array.from` copy.
- `SectionView` has no rid column, so Favorites/History map `ItemKey → index` from rows this session resolved
  (`session.ts`) and, for unknown keys, a bounded background scan of `data.row` in chunks of 128 that stops when all keys
  are found. A `SectionView.indexOf(rid)` (or a rid column) in the contract would remove the scan.
- `PlaybackController` has no track-selection method: the pickers call optional `selectAudio(id)` / `selectText(id | null)`
  when the controller provides them (feature-detected).
- The zap order is the controller's: the HUD learns the new channel's index from the two prefetched neighbours of the
  list the user played from.
- Server clock skew comes from `params.serverSkewMs` (the account check); no skew source exists in the row/EPG contract.
- Parental lock of groups is not enforced here (settings unit); hidden and renamed groups are.

## Notes for the merger

- `src/testing/screens.test.tsx` (w0) asserts `textContent === id` for the placeholders; the real Live, Player and Guide
  screens keep `testID="screen-<id>"` but render content, so that assertion must become an existence check for them.
