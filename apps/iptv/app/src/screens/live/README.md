# Live, Player and Guide screens (w3-live)

`screens/live`, `screens/player` and `screens/guide` each export `Screen(p: ScreenProps)` and use only
`src/contracts`, the small pure helpers of `src/data`, `src/services` (`useServices()`), `src/focus` (norigin),
react-native(-web), `@legendapp/list/react-native` 3.7.2 and zustand 5.1.0. `RowFlag` comes through the contracts; the "choose feed" groups are the worker's (`data.groupOf`).

## Live (`screens/live`)

- Rail: Favorites, History, Catch-up (rows with `RowFlag.archive`), All, provider groups in `order` with channel counts
  (separators excluded); hidden/renamed groups from `user.groups(source)`; runs of more than 20 consecutive categories with
  the same `Prefix:` collapse into one entry (OK toggles it). Rail focus applies after 200 ms of rest (`store.ts`).
- Layout (`look.ts`, design B with design A colours): categories, list and info pane below the app's menu; on a small
  screen a row of category chips, the preview box when there is one, and the list. `sizes(u)` are the fixed cell sizes that
  `getFixedItemSize` returns. `styles.ts` is the older look that other screens may still import.
- List: Legend List, `keyExtractor` = index string,
  `data` = `members(cat)` / `order('provider')` as an `Array.from` copy or the `Uint32Array` itself (`params.listData`).
  One focused index in a per-screen zustand store; cells subscribe with `focused === pos`, so a focus move re-renders two cells.
- Now/next: `data.epg.nowNext` for mounted rows only, batched after 60 ms of rest; rows with `noEpg` are never asked. When a
  programme ends, the known next one takes its place and the stored guide (`data.epg.window`, never the provider) is read
  once for all the rows that ended together.
- Info pane (`InfoPane.tsx`): text follows focus; after 300 ms of rest it reads the row and 12 h of the stored guide (both
  local). The preview box exists only in "OK previews first" or while a preview plays, and always says something unless
  the video shows.
- Logos (`LogoPlate`): while keys repeat faster than 8 Hz a cell that is not showing its logo yet keeps the channel name
  and sets the src after 120 ms of rest.
- Refreshes (`session.ts`): a row index belongs to one `SectionView`. Played channels are kept by key; the CH± list, the
  open category and the focused channel move to the new section, or are dropped.
- '0' and the recent channels include every live channel that starts after Live first mounted, also from Home, Search
  and CH± (`followPlayback`).
- Keys (`keys.ts`): a keydown listener on the host node's `ownerDocument` (no browser globals) maps through `services.keys`;
  handled keys are stopped before norigin's window listener. OK (norigin `onEnterPress`) plays, CH± → `playback.zap`,
  digits → number entry (≤ 6 digits, 2 s commit or OK, name preview, `0` = previous channel), Green/Info → choose feed,
  Guide → `nav.push('guide')`, Back: number entry → overlay → list → rail → `nav.back()`.
- Marks: `nav:category-painted` after the list for a newly committed rail entry painted (sync and user-state events do not
  rebuild the list or emit it, except for the Favorites/History entries); `nav:back-focused` when the screen is focused
  again after the player set `useLiveSession.returning`.
- Parental locks: the one rule of `data/access.ts`. Hidden rows are left out of the rail, every list and count, '0',
  number entry and the feed picker. The "Locked" rail entry shows the shared `screens/access/PinPrompt.tsx`
  (`screens/settings/pin.ts` gate: 5 wrong tries → 5 min lockout, one counter for the app); the unlock opens every screen
  until "Lock again" or the end of the session.
- Live history is recorded by the PlaybackController (one write per play). The zap list (separators excluded) is stored in
  `useLiveSession.list`; the shell hands it to the controller, so CH± walks the list on screen.
- "OK previews first": the preview box is measured in viewport coordinates (`measureInWindow`), because the player layer is
  `position: fixed`; the screen root and the preview pane are transparent so the layer below shows through.

Screen params (the shell maps `player:previews` from Settings to `okPreviews`; there is no numbering setting yet):

| param | values | default |
|---|---|---|
| `numbering` | `provider`, `group`, `sequential` (1..n file order) | `provider`, or `sequential` when the source has no numbers |
| `listData` | `array`, `typed` | `LIST_PROBE.liveData` (`array`; `?listprobe=` overrides it, `src/listProbe.ts`) |
| `okPreviews` | `1` = "OK previews first" (first OK plays in the preview pane, second OK goes full screen) | off |

## Player (`screens/player`)

Sets the persistent layer to `full` (the layer sits below the screen stack, so HUD, overlays, pickers and errors draw over the
video); HUD (number, name, now/next with progress, clock) hides after 5 s and returns on any key or a tap.
Live: Up/Down and CH± zap; Left = channel list of the list played from; Right = last channels; Guide = mini-guide;
Red = catch-up "watch from start" when the row has `archiveDays`. VOD, episodes and catch-up: OK / Play-Pause pause and
resume, Left/Right seek 10 s, RW/FF 30 s, the HUD shows position / duration. Both: Yellow = audio, Blue = subtitles (from
`PlaybackState.tracks`), Stop = Back, on-screen Back and Play/Pause controls for mouse and touch; errors show the category text plus the stable code. Back closes an overlay,
else sets the layer to `hidden` and stops (or returns to the preview layout with `params.preview = 1`), sets `returning`
and calls `nav.back()`. Params: `idx`, `preview`, `serverSkewMs`.

## Guide (`screens/guide`, stretch)

Scoped to the rail entry selected in Live, preview band on top, vertical Legend List of rows, a 2 h window snapped to 30 min
with the now-line at ~1/3 on open, programmes by binary search (`grid.ts`), "No information" block for rows without data,
"Earlier" programmes from `data.epg.archive` for archive channels once the window is older than now − 2 h, time-aligned
Up/Down through norigin `onArrowPress`, Left/Right past the window edge (and FF/RW) shift it by 30 min.

## Deviations / not yet

- Legend List 3.7.2 renders no cells when `data` is a `Uint32Array` under jsdom; in Chromium it does. The w4 list probe
  (`?listprobe=liveData:typed`, perf.json `listProbe`) measured it as no faster than the `Array.from` copy, so the default
  stays the copy (§5.5: the typed array is kept only if it works and is not slower).
- `SectionView` has no rid column, so Favorites/History map `ItemKey → index` from rows this session resolved
  (`session.ts`) and, for unknown keys, the DataClient's optional `indexOf(ref)` (the app's client answers from the worker's
  rid → index map); without it, a bounded background scan of `data.row` in chunks of 128.
- The zap order is the controller's: the HUD learns the new channel's index from the two prefetched neighbours of the
  list the user played from.
- Server clock skew comes from `params.serverSkewMs` (the account check); no skew source exists in the row/EPG contract.

## Notes for the merger

- `src/testing/screens.test.tsx` (w0) asserts `textContent === id` for the placeholders; the real Live, Player and Guide
  screens keep `testID="screen-<id>"` but render content, so that assertion must become an existence check for them.
