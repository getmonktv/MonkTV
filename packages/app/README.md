# @monktv/app

The whole app as one React component: screens, navigation, focus, state, settings and the Play walk, drawn with React
Native primitives (react-native-web on the DOM). A shell (apps/web, apps/native, apps/vega) configures it and mounts
it. It never knows which device it runs on: what differs comes from `@monktv/platform`, `@monktv/player`,
`@monktv/sources` and `@monktv/catalog`, imported by their root or `/types` only, never their files, engines, Expo
modules or `react-dom` (oxlint enforces it). It never reads `process.env` or `import.meta.env`, and only `src/play/`
opens a stream: no other file imports the player's `playback` (oxlint), and the one `src/play/` gives screens has no
`open`.

Layout and mechanisms: [docs/architecture.md](../../docs/architecture.md#app); how every screen looks and behaves:
[docs/design.md](../../docs/design.md).

## API

From `@monktv/app`:

- `App`: the app, as a component with no props
- `configure(config)`: what the shell knows at build time; call it before the first render
- `AppConfig`: `version`, `tmdbKey`, `appLink` (browsers), `font` (Allo's face for a weight), `fontsReady`

A key left out turns its feature off: no TMDB key means Cinemeta.

## Usage

```tsx
// Before the first render: what the shell knows at build time. Absent keys turn their features off.
export function setUp(tmdbKey: string): void {
  configure({
    version: '0.1.0',
    tmdbKey, // '' or undefined: Cinemeta. Never logged.
  });
}

// A DOM shell (apps/web) renders it into the page.
export const mountDom = (root: HTMLElement): void => createRoot(root).render(<App />);

// A React Native shell (apps/native, apps/vega) registers it.
export const mountNative = (): string => AppRegistry.registerComponent('MonkTV', () => App);
```

With its imports: [examples/usage.tsx](examples/usage.tsx). The real shells:
[apps/web/src/main.tsx](../../apps/web/src/main.tsx), [apps/native/index.ts](../../apps/native/index.ts),
[apps/vega/main.ts](../../apps/vega/main.ts).

## UI kit

`src/ui` (`../../ui` in a screen) is the design system of [docs/design.md](../../docs/design.md): tokens and one
component per pattern, each deterministic (it draws only from its props, the theme and the platform) with its states
per input. Screens only compose them.

- Tokens (`ui/theme.ts`): `color` and `media` (the roles: page `ink`, surface `stone`, raised `card`, text `bone`, text2
  `ash`, `glyph`, `solid` / `onSolid`, `ring`, `hairline`, `line2`, `wash`, washHi `cardFocus`, `scrim`, `cover`,
  `accent`, pressed `accentHi`, …; over media text2 is the text colour), `useUi()` (sizes, `type`, `radius`, `ring`),
  `font(weight)`, `motion`; grounds `GROUND` and pigments `PIGMENT`, `setTheme`. A colour at an alpha of its own
  (`scrim()`, `fade()`, `veil()`) stays inside the kit: screens use the roles and `Fade`
- `Button` (`play`, `primary`, secondary, `selected`, `disabled`, `stays`), `IconButton`, `ActionButton` /
  `ActionPill` / `ActionTile`, `Chip` (`outline`, `strong`, `live`, `behind`, `note`) and `FilterChip` (a
  chip row's), `Segmented` (`hug`: each option its label's width, in a chip row), `WordSwitch` and its `WordPage` (pages told by their names: Browse), `Line` and `Switch`, `SettingSwitch` (a Line bound to an on/off setting), `Group` (a Settings section's rows in one block with hairlines between them; a row of a screen's own joins through `useRowFrame` and `Rule`) and `Section` (the caption over one, `note`: a line on what applies to all of them), `TextField` (`next`: Return reads Next; `then`:
  the last field's Done gives the remote's focus to the main button; `onSearch`; Return never submits; a `url` field
  cleans and wraps a link; `big`: a page's one answer in the display type over the brush rule), `Card` / `Poster` (`CardFocus`: the ring, tvOS's shadow), `WideCell` (a wide card in a grid), `Row` (`count` beside its title; `onTitle`: the title opens the whole row), `Sheet` / `Dialog`
  (`mark`: the monk in its head; `actions`: buttons kept under the scroll, above the keyboard; a sheet's `onBack`: a
  page inside it, Back and a ‹ before its title go back; a sheet slides up from below the screen and off it),
  `MenuOverlay` (a menu or a choice: a sheet on phones, a centred dialog elsewhere), in `Portal` (the layer; `exitMs`: the overlay plays its own exit; `KeyboardRoom`: the room the keyboard leaves, above
  the home-indicator strip), the dialogs on them (`ChoiceLine`: a setting's line,
  its value as `shown`, that opens a sheet of one option among several; `Confirm`: before what cannot be undone, the focus on Cancel; `NameDialog`: a name, trimmed, `saveLabel`;
  `DialogActions`: the buttons they end with, written main one first; `Actions`: a row of buttons), `FocusList` (`footer`: controls after the rows, brought into view by the remote; `end`: the room a phone's bar takes under them), `AvatarArt` (a profile
  avatar by id, from `ui/avatars/`), `Toast` (`info`, `success`,
  `error`, `still`; a one-time tip, `wantTip`, goes when closed or after `TIP_S` on screen: the shell's `useHintToast`), `EmptyState` (a `mood` or a list's `icon`; `small` in a sheet) and `Notice` (one line with the
  small monk), `PageTitle` (the brush rule under it), `Fade` (a picture's fade into the page, or the scrim over
  video), `Progress` and `ProgressRing` (a button's `progress` draws it round the icon; a `Line`'s is a bar), `SyncLine` / `SyncNote`, `Brush`, `Img` and `Grain`, `Icon` and `LiveBars`, `SealNumber` (a number in a square, `sealed`: the Seal box for what plays or is pressed; `on="art"`, `bare`), `ReorderList`, `Focusable` and `Ring`;
  a pressable under a mouse shows a wash
- `Mark` (`mood`: `still`, `drawing`, `one-eye-open`, `trying-next`, `awake`; `size` only scales the one drawing; `drawn`: the first run's ensō by thirds, 1 to 3, no Play; `bare`: the ring
  alone) and `Busy` (work running: the bare ring after 400 ms, on a scrim disc over a picture): the monk, from
  [docs/design/mark/](../../docs/design/mark); `scripts/mark.ts` writes its paths (`ui/markPaths.ts`)
- Motion (`ui/motion.tsx`): `useTo`, `useFrom` with a named curve, `useSpin`, `useSweep` (the wipe and the first run's thirds), `useLift`,
  `useAfter` (true once a state has lasted a time: work shows only when it is slow), `moves()` (movement may play:
  animations on and no reduced motion; opacity fades follow `animation.on` alone)

```tsx
// A screen composes the kit: no colour, size, radius, font or spacing of its own.
export function NoSources({ onAdd }: { onAdd(): void }): ReactElement {
  return (
    <EmptyState
      mood="still" // not an error: the monk sleeps, his Play red
      title="No live channels yet"
      body="Add a source with live channels to watch TV here."
      action={{ label: 'Add a source', icon: 'plus', focusKey: 'live-add', onPress: onAdd }}
    />
  );
}

// A row of buttons: `Actions` spaces them with margins (the TV builds' Chromium 68 has no flex gap).
export function TitleActions({ play, saved }: { play(): void; saved: boolean }): ReactElement {
  const u = useUi();
  return (
    <Actions>
      <Button play label="Resume S1 E3" focusKey="title-play" onPress={play} />
      <Button
        label={saved ? 'Saved' : 'Save'}
        icon="bookmark"
        selected={saved}
        stays
        focusKey="title-list"
        onPress={() => toast('Saved', 'success')}
      />
      <Chip label="LIVE" tone="live" />
      <Mark mood="drawing" size={u.size(24, 40)} />
      <Text variant="caption" tone="ash">
        One stream at a time.
      </Text>
    </Actions>
  );
}
// A Settings section: its rows in one block, a hairline between them (a row left out is no row).
export function Playback({ trailers, toggle }: { trailers: boolean; toggle(id: string): void }): ReactElement {
  return (
    <Group>
      <Line label="Next episode automatically" checked focusKey="autoplay" onPress={() => toggle('autoplay')} />
      <Line label="Skip intros automatically" checked={false} focusKey="skip" onPress={() => toggle('skip')} />
      {trailers ? (
        <Line label="Automatic trailers" checked focusKey="trailers" onPress={() => toggle('trailers')} />
      ) : null}
    </Group>
  );
}
```

With its imports: [examples/ui.tsx](examples/ui.tsx).

## Platforms

One source for every build: the shell's bundler picks the packages' entries by export condition
([@monktv/platform](../platform/README.md#platforms)), and `react-native` is react-native-web in Vite builds.

## Tests

```sh
pnpm vitest run packages/app   # logic: state, navigation, keys, themes, strings (Node, memory platform)
pnpm e2e                       # the app like a user, in the web build, against the mocks
```

Where a unit test goes: a pure module's test sits beside it in `src/` (a screen's `model.ts`, also `title/logic.ts`,
`search` and `player/tracks.ts`; `shell/scope.ts`, `state/available.ts`, `ui/rowWindow.ts`); the tests of the layers
(state, play, nav, i18n, live, the kit's mechanisms) and whatever needs the memory platform or several modules go in
`test/`, with their helpers (`kv.ts`).

`pnpm e2e` and its variants are described in [docs/architecture.md](../../docs/architecture.md#tooling-and-tests).
Screens are checked by looking at screenshots, not by tests.
