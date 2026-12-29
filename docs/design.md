# Design

How MonkTV looks and behaves, on every screen and platform. Check a screen against this before it ships. The UX is
minimal: never add extras that stray from it. How each device's ecosystem bends these rules (back, exit, long press,
haptics, focus, safe areas) is in `docs/platforms.md`: the app feels native on every device.

The look is **Ink & seal**. How it moves is in `docs/motion.md`. The visual spec to open in a browser is
`docs/design/ink.html`; the mark's files are `docs/design/mark/*.svg`, the brush images `docs/design/brush/*.svg`.
This page is the source: where the spec differs, the spec is fixed.

## Look

### Principles

- **Ink on paper.** Two grounds: **Paper** by day, **Night** after dark. Phones, tablets, web and desktop follow the
  system (Auto); TVs start in Night and can switch like any device. Flat colour only: no glow, glass, blur or
  gradient drawn by the app (iOS 26's system glass stays: iOS keeps Liquid Glass, below), except a picture's own fades (which end in the page colour), the player's scrims and the focused episode
  still's, tvOS's focus shadow (Components) and the first board's soft light on its brand art (the dark app icon, flat
  on webOS and LG's store, the TV tile, the Night lockup in store art: The mark).
- **One red.** Seal vermilion means three things: **Play, pressed, live**. That covers the focused seek knob (you move
  what plays) and the Seal number (Components): a held reorder row's number and a held Top 10 card's numeral
  (pressed), the number of the channel on air (live) and of the episode that plays or that Play resumes (Play). Never selection, progress, links, errors or a focus ring. At rest
  the only red on a page is the Play glyph inside Play and a LIVE stamp. System-drawn menus and alerts (UIMenu,
  Android's system dialogs) keep their own destructive style; our own dialogs never use red.
- **Errors are never red.** The monk's One eye open, his Play in Stone, and plain words carry them.
- **Content first.** Posters, backdrops and video take the space. The monk speaks only for the app (launching,
  working, empty, failing, done), never on content, and over a picture only his ring is shown.
- **One focus language per input** (Components): ink at rest, the fill flips for focus, Seal-deep while held.
- **Full-strength text.** Text is Paper or Ink; secondary text is Ash or Stone-deep. Stone never sets text under 24 px.
- **Every state has a still frame.** With motion off, on an old TV or with reduced motion, each mood still reads.
- **Tokens only** (`ui/theme.ts`): no colour, alpha, radius or spacing written in a screen.
- **Deterministic components**. Every piece of UI is a reusable component of `ui/` that
  follows this system and renders only from its props, the theme tokens and the platform: no hidden state that
  changes the look, no randomness (brush textures are fixed shapes), so the same props give the same pixels. Screens
  only compose components: no colour, size, radius, font or spacing written in a screen. One component per pattern
  (one `Button` with variants, one `Mark` with mood and size, one `Toast`, one `EmptyState`, one `Chip`, one
  `Card`/`Poster`, one `Sheet`/`Dialog`, …), each with its states (rest, focus, pressed, selected, disabled) per input
  as Components says. The kit is listed in `packages/app/README.md`.
- **iOS keeps Liquid Glass**. On iOS and iPadOS 26 and later every element the system draws
  in glass stays native glass: the system tab bar with its search tab, navigation bars, system sheets, menus and
  alerts where the app uses them, and the controls over video (platform `Surface`). Ink tints them (text colour for
  the selection and glyphs, the surface role as the glass's tint); it colours the content inside and never replaces
  the system's glass with a flat fill. On older iOS and on every other platform the app draws the flat Ink surfaces.

### Colour

Brand colours:

| Name       | Hex       | Role                                                                                   |
| ---------- | --------- | -------------------------------------------------------------------------------------- |
| Night      | `#0F0D0B` | Night page; the player's ground in every theme; text on Seal                           |
| Ink        | `#1B1713` | text and the mark on Paper; Night's surfaces                                           |
| Raised     | `#2A241F` | Night's raised fill: TV controls at rest, disabled, fields, skeletons                  |
| Stone      | `#7A7166` | glyphs at rest, hairline art, text of 24 px and up only                                |
| Ash        | `#A39A8E` | secondary text on Night                                                                |
| Stone-deep | `#6B6359` | secondary text on Paper                                                                |
| Paper      | `#F2EBDD` | Paper page; text, the mark and the focus ring on Night                                 |
| Sheet      | `#FAF6EE` | Paper's surfaces                                                                       |
| Well       | `#E8E0D0` | Paper's raised fill: TV controls at rest, disabled, fields, skeletons                  |
| Seal       | `#E0432A` | the accent: Play, live, focus on what plays, the mark's Play and the wordmark's TV box |
| Seal-deep  | `#B5321B` | pressed fills                                                                          |

Roles (the `ui/theme.ts` field in brackets):

| Role                  | Night         | Paper       | Used for                                                                                           |
| --------------------- | ------------- | ----------- | -------------------------------------------------------------------------------------------------- |
| page (`ink`)          | Night         | Paper       | page background                                                                                    |
| surface (`stone`)     | Ink           | Sheet       | sheets, dialogs, toasts, the dock, Lines, the TV drawer                                            |
| raised (`card`)       | Raised        | Well        | TV controls at rest, disabled fills, text fields, chips at rest on TV, skeletons                   |
| text (`bone`)         | Paper         | Ink         | all text, icons in buttons                                                                         |
| text2 (`ash`)         | Ash           | Stone-deep  | secondary text, never inside a wash or washHi fill                                                 |
| glyph                 | Stone         | Stone       | icons at rest only (the rail), the Stone Play                                                      |
| solid / onSolid       | Paper / Night | Ink / Paper | Play at rest on touch, focus fills on TV, inverted rows                                            |
| accentOnSolid         | Seal-deep     | Seal        | red marks on a solid fill (playing bars on an inverted row): 5.15 / 4.25                           |
| ring                  | Paper         | Ink         | focus rings                                                                                        |
| line (`hairline`)     | Paper 12 %    | Ink 14 %    | hairlines, card and sheet edges                                                                    |
| line2                 | Paper 24 %    | Ink 26 %    | secondary button and quality chip edges; every progress, sync and seek track                       |
| wash                  | Paper 6 %     | Ink 4.5 %   | mouse hover, secondary button fill (touch), past guide cells                                       |
| washHi (`cardFocus`)  | Paper 12 %    | Ink 9 %     | selected chip or segment, the on-air guide cell, ripples, buffered on media                        |
| numeral               | text 50 %     | text 50 %   | Top 10 numerals at rest (large text: 4.67 / 3.26)                                                  |
| scrim                 | Night 80 %    | Night 80 %  | HUD lines, discs over video (icon buttons, buffering), the title note pill, skip and gesture pills |
| accent (`accent`)     | Seal          | Seal        | see "One red"                                                                                      |
| pressed (`accentHi`)  | Seal-deep     | Seal-deep   | every pressed fill                                                                                 |
| onAccent (`onAccent`) | Night         | Night       | labels on Seal                                                                                     |
| onPressed             | Paper         | Paper       | labels and glyphs on a pressed (Seal-deep) fill: 5.15                                              |
| cover (`cover`)       | Night 72 %    | Ink 38 %    | behind dialogs and sheets                                                                          |

- **The player** (`media`) is always Night: Paper text on the scrim, letterbox Night. Buffered on the seek bar is
  Paper 35 % (fill against it 3.59).
- **Link**: text colour with a 1 px underline at a 0.12 em offset, no colour. **Attention value** (a source row that
  needs checking): text colour, weight 600, after the `info` icon in text colour; no colour.
- **`Text` tones**: `bone`, `ash`, `ink`, `onAccent`.
- Fills are flat, live is Seal, errors are words, and no accent tint marks a selection.
- **Brand colours kept outside the palette**: IMDb's badge (`#F5C518` on black), QR codes black on white, avatars
  (Avatars).
- **Pure black** (Settings › Appearance, Night only): the page becomes `#000000`; every other token stays.
- **Grounds and pigments**: 4 grounds and 4 pigments. Mode (Auto, Day, Night) and Pure black stay. Grounds (Night page / surface / raised; Paper page / surface /
  raised; lowest text2 ratio): Warm `#0F0D0B` / `#1B1713` / `#2A241F`, `#F2EBDD` / `#FAF6EE` / `#E8E0D0`, 4.50; Indigo
  `#0C1018` / `#181C24` / `#272B32`, `#E9EDF1` / `#F6F8F9` / `#DFE3E7`, 4.58; Moss `#0D110E` / `#191D19` / `#272B28`,
  `#E6EBE4` / `#F5F7F4` / `#DEE3DD`, 4.54; Graphite `#0E0E0F` / `#1A1A1B` / `#292929`, `#EDEDEB` / `#F8F8F7` /
  `#E3E3E1`, 4.60. Night surface is 5.3 % and raised 12 % of the way to the Paper page; Paper surface 60 % towards
  white, raised 4.5 % (Moss 3.5 %) towards Night. Nothing draws a Stone glyph on raised (disabled uses text2).
  Pigments recolour only the accent role (Play, focus on what plays, pressed, live, NOW): Vermilion `#E0432A` (Night
  label 4.62), Ochre `#D99A2B` (7.95), Pine `#3E9C74` (5.74), Cobalt `#5B7FD6` (5.04). By day a pigment under 3:1 on a
  Paper page or raised fill takes a deeper tone that keeps its Night label ≥ 4.5: Ochre `#A57521`, Pine `#388E6A`,
  Cobalt `#597CD2` (Vermilion stays `#E0432A`). Pressed (Paper on it ≥ 5.15): Vermilion `#B5321B`, Ochre `#805B19`,
  Pine `#2B6D51`, Cobalt `#445FA1`; accentOnSolid is the pressed tone by night and the day tone by day. On every
  ground text is the other mode's page (Night) or surface (Paper), text2 stays Ash / Stone-deep. Mode reads Auto, Day,
  Night in Settings. The mark, the app icon and the splash stay vermilion. Defaults: Warm and Vermilion, Auto on phones, web and desktop, Night on TVs. The first run
  asks nothing about the look; Settings › Appearance changes ground (Background), pigment (Colour), Mode and Pure black on every device.
  Saved choices map without a prompt: Navy → Indigo; Graphite, Nord → Graphite; Forest, Ocean → Moss; Ember, Rosé →
  Warm; gold → Ochre, green → Pine, blue and violet → Cobalt, rose and orange → Vermilion. Per-family corners, glows
  and glass are retired.

Contrast (WCAG 2): `test/theme.test.ts` is the gate, on every ground. Text ≥ 4.5: text and text2 on page, surface
and raised; text on wash and washHi over each of them; onAccent on accent (on an inverted row: its label on accentOnSolid); onPressed on pressed; onSolid on solid;
Paper on the scrim over a white frame (9.07). Shapes ≥ 3: the ring on page, surface and raised; accent on page and
raised; accentOnSolid on solid; glyph (the rail's icons, the Stone Play) on page and surface; the switch's off knob (text2) on washHi over surface and raised; a
progress fill on line2; the seek fill on line2 and on buffered, on the scrim over white; the LIVE frame on Night;
the numeral on page. Never: Seal text on Ink (4.25) or on Paper (3.54); Ink on Seal-deep (2.92); text2 inside a wash
or washHi fill; Ash in the player (3.88 on a scrim over a white frame); Stone text under 24 px; Paper on Seal (3.54)
except icons and labels of 19 px bold and up.

### Which layout

- **Under 900 px wide or 560 high** (phones, a tablet held upright, a small window; never a TV): the phone's page
  (`u.stacked`): the bar at the bottom, one column, 44 pt targets. On a tablet the posters are larger (136 × 204), the
  bar is at most 440 wide in the middle, a sheet 640, a dialog and a tip 480, a title's actions 560 from the left.
- **Everything else**: the TV's layout, scaled (Type). A tablet turned over changes from one to the other where it is.
- **Little room on a wide screen** (under 1080 px of the TV's scale beside the categories): TV opens with its
  categories closed; a title's picture gives way to its text, which keeps 600.
- **A phone on its side**: a title's picture takes two fifths of the height, with no preview in it, so its name and Play
  show without scrolling.

### Type

| Variant | TV px (1080p) | Phone pt | Allo weight  | Line height TV / phone | Tracking   | Notes                                             |
| ------- | ------------- | -------- | ------------ | ---------------------- | ---------- | ------------------------------------------------- |
| display | 64            | 30       | 700 Bold     | 1.1 / 1.12             | −1.5 %     | billboard and title page names                    |
| title   | 40            | 22       | 600 SemiBold | 1.15 / 1.2             | −1 %       | page and dialog titles                            |
| heading | 30            | 17       | 600 SemiBold | 1.25 / 1.3             | 0          | row and section headings                          |
| button  | 24            | 15       | 600 SemiBold | 1.2 / 1.2              | 0          | `Button` and `ActionButton` labels, sentence case |
| body    | 24            | 15       | 400 Regular  | 1.45                   | 0          |                                                   |
| caption | 22            | 13       | 500 Medium   | 1.35                   | 0          | facts, guide cells, notes                         |
| label   | 20            | 11       | 600 SemiBold | 1.3                    | 2 % / 12 % | TV: sentence case. Phone: capitals                |

- **Allo for all text** (Josh Puckett, built on Inter, OFL-1.1), upright, in four weights: 400, 500, 600, 700. Size
  makes the hierarchy and weight only backs it: display is the one Bold, so a billboard name holds over art; title,
  heading, button and label share SemiBold, which reads from 3 m without shouting; body stays Regular, as Allo's tall
  x-height (0.55 em) needs no extra weight at 15 pt or 24 px; caption is Medium, a step heavier than body because it
  is smaller and in text2, so its strokes survive dark grounds and TV sharpening. No Light or Thin (hairlines shimmer
  on TV panels and over the grain); 800 and 900 are not shipped: Top 10 numerals, number entry and the IMDb badge use 700. The wordmark alone is not Allo (Shippori Mincho as outlines, Mark).
- **TV text never goes under 20 px**, except the guide's programme cells, which keep title 20/26 and time 18/22 in
  their 64 px row, and its archive badge at 18 px. **tvOS**: no text under 23 pt (label and caption 23, body 26), as
  `docs/platforms.md` asks. Wide screens other than TVs use the TV scale scaled to the viewport, never under 0.7 (body
  17 px, a button 45: what a hand's distance and a finger need): `WIDE` in
  `ui/theme.ts` is shared by TVs, web and desktop, so the new sizes reach those builds too.
- **Boxes keep their size**: text that does not fit is ellipsised, never grows its container.
- **iOS** has a 15 pt body: a deliberate exception to the 17 pt advice, logged
  in `docs/platforms.md`.
- **Faces, not weights**: `ui/theme.ts` takes the face for a weight from `configure` (`font(weight)`), and every
  `fontWeight` in `packages/app` goes through it. Web builds answer `{ fontFamily: 'Allo', fontWeight }`; native
  builds answer the face's own name, `Allo-Regular`, `Allo-Medium`, `Allo-SemiBold` or `Allo-Bold`, with no
  `fontWeight`: that is each file's name and its PostScript name, so one string works on iOS and Android with no
  `Platform.select`. Allo covers Latin (with Vietnamese) and Cyrillic; Greek and Arabic names fall back to the system
  font (`"Allo", sans-serif` on the web; the system's own fallback on native).
- **Nothing leaves the table**: focus and selection change fill and colour, never weight, so a focused name never
  reflows; the attention value's 600 (Colours) is the one exception. Catalog text (titles, names, synopses) sets
  `fontVariant: ['no-common-ligatures']`, or Allo draws a typed `->`, `<-` or `=>` as an arrow.
- **Files**: the static fonts of the Allo 1.2.4 release (`Allo-1.2.4.zip` on github.com/joshpuckett/allo, the
  four upright weights, unchanged), once in `packages/app/fonts/` with its `OFL.txt`. The npm package `allo-font`
  holds only the variable font and the obliques, so it is not used. `ink.html` loads the same files.
  - Web, desktop, Tizen, webOS, VIDAA: one stylesheet for every web build, `Allo-<Weight>.woff2` for 400 to 700
    (72–84 KB each, 321 KB in all; an engine fetches only the faces it draws), `font-display: swap`. No WOFF, no
    variable font, no `#font` split by build: in the Chromium 38, 53 and 68 snapshots (`scripts/old-engines.ts`'s
    engines) the release's WOFF2 and OTF draw all four weights, Italian accents and Cyrillic, where
    fontsource's WOFF2 fails in 38. No subset or re-encoding: a changed file must pass the three
    snapshots again. Allo has no Chinese, Japanese or Korean: those texts are drawn by the device's own font, and Korean
    breaks lines between words on the web (`apps/web/index.html`). `fontsReady` waits for the four weights, within its 1 s.
  - iOS, Android, Apple TV: the four `Allo-<Weight>.otf` through the `expo-font` config plugin's plain `fonts` list,
    embedded at build (no wait at start). `expo-font` becomes a direct dependency of `apps/native`.
  - Vega: the same four OTFs and `OFL.txt` in `apps/vega/assets/fonts` (`docs/platforms.md`), copied there by its
    build. The release's OTFs are CFF; if Vega refuses CFF, the build makes static TTFs from them (the OFL allows it:
    no Reserved Font Name). Until that is seen on a device, Vega configures no font: the system font at the table's
    weights, tracking 0.
  - Licence: Allo is OFL-1.1. Its `OFL.txt` ships beside the files in every build (`licenses/` on the web builds,
    the native assets, Vega's `assets/fonts`) and is listed in Settings › About › Licences.
- **Numbers**: tabular figures (Allo's `tnum`, `tabular` in `ui/theme`) wherever a time or a number ticks or lines up:
  the clocks (the menu's, the player's, when it ends), the HUD and the scrub, a programme's times in the guide, TV and
  the player, the hour picker, sync lines, scores and the match's minute. Top 10 numerals: Allo 700,
  numeral at rest, text when their card is focused, sealed while it is pressed (Seal number).
- One line of help at most under a title.

### Texture

- **Grain**: one pre-rendered tile under the content, never an overlay above scrolling content and never a live
  filter. Paper ground on phones, tablets, web and desktop; off when `platform.lowEnd`, on every TV (Vega included),
  in Night and Pure black, and in the player. What fades into the page ends in the page's colour with the grain's mean
  (`fade(a, useGrained())`), so no edge shows where a fade covers the tile. `Grain` (`ui/Image.tsx`): on the web an
  absolutely filled `<Image source={grain} resizeMode="repeat" />` (react-native-web draws it as a repeated background
  image), on phones and tablets 240 pt tiles side by side that share one bitmap (a bundled image keeps its own size
  there, so one alone covers only the page's corner). It is the first child of the page wrapper in `shell/Stack.tsx`
  (where `backgroundColor: color.ink` is set) and of `App.tsx`'s
  root; never inside a scroll view. Tiles `ui/grain.png`, `@2x`, `@3x` (240 / 480 / 720 px, so the noise stays 1
  device px; one colour in 11 alphas, palette PNGs of 20 / 80 / 180 KB written by `scripts/icons.ts`), rendered from:
  `feTurbulence` fractalNoise, baseFrequency .85, numOctaves 2, seed 7; `feColorMatrix` `0 0 0 0 .35 / 0 0 0 0 .29 /
  0 0 0 0 .2 / 0 0 0 .09 0`; layer opacity .45, baked in. The TV builds carry the 1× tile (an import of the kit)
  without drawing it.
- **Poster mount** (Paper ground on phones, tablets, web and desktop): the outer poster `View` (`Poster.tsx`'s
  `{ width, height }`) takes `borderWidth: hairline, borderColor: line`; the inner clipped view takes `padding: 3,
  backgroundColor: Sheet`; the image gets `width − 2 × (3 + hairline)` by `height − 2 × (3 + hairline)`, radius
  print − 4. Two existing views, no shadow, elevation or extra layer. Night and every TV: no mount, a 1 px line edge.
  It ships after a fling of 4 Home rows plus the Movies grid in Paper on a ≤ 2 GB Android phone (release build,
  Perfetto FrameTimeline or `adb shell dumpsys gfxinfo <pkg> framestats`): janky frames ≤ 5 % and p90 frame ≤ 16.7 ms,
  mount on versus off.
- **Brush marks are static images** (`docs/design/brush/`, tinted with the text colour): `rule.svg` under page titles
  on phones and desktop (column wide, 12 pt / 10 px tall; a 1 px line on TV; a phone's page with Back has none: its
  name is a plain heading level with the button), `cap.svg` at the end of progress fills
  (bar height, 3 × as wide, the fill's colour), `tab.svg` under the current dock and Android bar tab (18 × 4 pt), `word.svg` under a word switch's
  chosen word,
  `rail.svg` beside the current rail icon (6 × 40 px at 1080p, through `u.px`). No animated path, mask or filter (a word switch slides
  the clip that holds its stroke).
- **The mark's dry brush is drawn, never filtered**: the first board drew its hero through a turbulence filter; the
  mark bakes that bleed into static shapes (traced from the board at 3200 px), so every build draws the same
  rough edges and dry tail and no build runs an SVG filter, mask or stroke animation.

### Icons

- Today's set (`ui/Icon.tsx`, 24 grid, 2-unit round strokes, fills for transport and `-on` states) stays. Icons take
  the text colour of what holds them; on the rail they rest in glyph and the current section is text.
- **The Play glyph** (`mark/seal-glyph.svg`): the mark's Play alone on the 24 grid, the first board's plain triangle
  with softly rounded corners, no square, no tilt. It is the icon of every action that starts watching (Play, Resume,
  Play now, an episode's play) in Seal; on a Seal fill it takes onAccent, on Seal-deep onPressed. The transport's
  play/pause toggle keeps the triangle and bars.
- **Live**: the playing bars (also the icon of Back to live) and the LIVE and NOW stamps are Seal; on a solid fill the
  bars take accentOnSolid. No live square.
- No other coloured icon. Watched is a check in a solid disc (text colour), never red.

### Avatars

The profile avatars are the app's own. 18 brush
subjects in three rows of six, Animals (cat, puppy, bunny, little bird, koi, teddy bear), Cinema (popcorn,
clapperboard, film reel, ticket, television, star) and Nature (bamboo, boat on the sea, mountain, cherry blossom, leaf,
bonsai), in `packages/app/src/ui/avatars/` (SVG files, README, path data) and drawn by `AvatarArt`;
`scripts/avatars.ts` writes them.

- **Friendly**: something a child would happily pick for a
  family profile. Soft round shapes; eyes closed and smiling, or none: never open, slit, glowing or staring; no
  teeth, claws or dark silhouette with a face; nothing that reads as a ghost, skull, demon or wound. Every new
  drawing is checked at 160 and 48 px: could a six-year-old or a grandmother find it scary or odd?
- **Drawing**: the hero mark's dry-brush hand. A light paper body with Ink brush strokes for its edge and features
  (pressed widths, tapered ends, bristled edges, dry tails), soft washes of the ground's other tone, pink cheeks; all
  fixed shapes (Texture): no filter, mask, stroke or randomness at run time. The disc's rim is one stroke running dry,
  as the ensō's. The monk himself is never an avatar (one monk per screen, and he speaks only for the app).
- **Colour**: fixed in every theme, outside the palette. Grounds: ochre `#E4CD9C`, clay `#E0B9A2`, sage `#C7D2BC`,
  indigo wash `#CAD3DF`, stone `#D9D0BF`; night `#211C17`, indigo `#1A2231`, moss `#1C271F`, clay night `#38231C`.
  Body `#FAF5EA`, lines Ink on every ground. Seal only as a small accent (a nose, a beak, a stamp, a sun, stripes).
- **Legible** at 48 pt (the picker on a phone) and 36 round (the menu): one silhouette; what must be seen is at least
  2 units wide (whiskers, mouths and veins may fade).
- **Shape**: the holder clips the square, a rounded square (radius 0.18 of the side) on tiles and in the picker, a
  circle in the menu. An initial (`AVATAR_COLORS`) sits on one of the same grounds (all but stone, light and dark in
  turn): its letter Allo 700 in Ink on a light ground, in the body colour on a dark one, with the tiles' line edge;
  never a stock bright colour or a red.
- **Choosing** (`AvatarRows`, the first run's Avatar step and Settings › a profile › Avatar alike): a captioned row per
  category (six each, so a phone's six fit with no sideways scroll: 48 pt tiles, smaller down to 40 where the room is
  narrower, as the edit dialog's card; on phones the rows are as wide as six and centred, under the centred picture
  and title), then **Yours**: **Initial**, the name's
  first letter on the profile's colour (what you get, never "Aa"), and **Photo**, which picks one each time it is
  pressed and then shows it; any other tile removes the photo. Where the device has no photo picker Photo
  stays, dimmed, and says why.
- **Older avatars** map on load without a prompt (the README beside the files: same category, same place).

### The mark

The first Ink board's mark, as it is: one brush ensō that is a monk's shaved head, its tail running dry in nine
strands; two closed lids; on his forehead a plain vermilion **Play** triangle. Files in `docs/design/mark/`, all in a
200-unit box, Ink `#1B1713` and Seal: on Night swap Ink for Paper; the Play stays Seal. Every texture is a static shape
(Texture). One drawing, the board's hero brush, at every size (One drawing everywhere), never the board's simplified heavy
symbol, kept in `mark/options/retired/symbol/`. The later versions
(spiral ring, square seal, serif wordmark, flat N1 lids) are kept for comparison in `mark/options/v2-n1/` and are not
used; the retired outline (uninked) Play is in `mark/options/retired/`.

- **Eyes**: closed, the board's lids: two short brush strokes curving down, 23 units wide, centres (78.5, 120) /
  (120.5, 120). Open: the lid kept whole with the hollow above it filled by a low dome, a
  drop of ink about 23 × 14, never a round dot.
- **Play**: the board's triangle pointing right, centroid (101, 79), its left corners squarer where the ink bled. Never inside a square, a circle or a border.
- **Layers** (ids in the files): `enso`, `lids` / `eyes` / `lid-left` + `eye-right`, `seal` (the Play: Seal, Stone on
  One eye open), `arc` and `pose` (Drawing). One set of origins: Wake, the open eyes' centres (78.5, 119) / (120.5, 119) (the domes sit just above the lids' 120); Stamp,
  the board's (110, 79), right of the Play's centroid; the arc turns about (100, 100).
- **One drawing everywhere, only scaled**: the files above are the only drawing of the monk,
  used at every size (16 px favicon to 1024 px icon), in every icon, splash and screen, only scaled. Never a cut tuned
  for a size: no heavier outline, no larger Play, no other eyes, no bare ring in place of his face. The size cuts tried
  before are kept in `mark/options/retired/cuts/` and are not used. Files: `still`, `awake`, `one-eye-open`,
  `drawing`, `drawing-pose`, `trying-next`.
- **Play states**: **inked** (Seal): you can watch; **Stone** (`#7A7166` on both grounds, 3.56 or more on every page
  and surface, never on raised or over a picture) every time he has one eye open (`one-eye-open`); **absent** while the ring turns (Drawing and `trying-next`) and while the first run's ring is drawn by thirds, so the
  loader is never the logo and a ring and a triangle never read as replay or record. No outline (uninked) Play.
  `seal.svg` is the Play alone.
- **Ring** (Drawing): the ensō at 20 % under its own first third (the board's draw at 34 %), which turns; still frame:
  the ensō 7/8 drawn from the brush start (`drawing-pose`). Over video the same ring sits on its scrim disc.
- **Wordmark** (`wordmark.svg`, `wordmark-night.svg`): the board's. "Monk" in Shippori Mincho B1 800, tracking
  −1.5 %; **TV** in Zen Kaku Gothic New 700 at 0.4 em, tracking 8 %, Paper letters on a **solid Seal box** (radius
  0.18 of the TV size, padding .3 / .26 / .26 / .34 of it, 0.064 em after the k, raised 0.048 em, −3°), on both
  grounds; only "Monk" changes colour. All outlined (units are px at a 100 px font size): no font file ships for it.
  `tv-seal.svg` is the TV box alone, one drawing at every size. A logo, so the text contrast rules do not apply to
  Paper on Seal there. Below a 20 px font size, the mark alone. Lockup: the mark, Still, 1.83 em tall, 0.3
  em before the word; a lockup's height is the mark's height. The product is spelt MonkTV in words.
- **App icon and assets** (the board's tiles, drawn with the board's hero brush, never its simplified 29–76 px
  symbol: an app icon is rendered at 1024 px and launchers show it large; grounds and splash colours `#0F0D0B`, replacing NAVY `#182E5A` and INK
  `#0A1020` in `app.config.ts`, `index.html` and `theme-color`). The tiles' rounded corners are for previews: stores
  and launchers get the square tile and apply their own mask.

  - **iOS**: `icon.svg`, the board's dark icon: Night tile with a soft light at its top left (radial `#2A241E` →
    `#0F0D0B` from (60, 40), radius 180 of 200), the mark in Paper at 64/76 with its Seal Play: the Any
    appearance icon (the App Store's) and the Dark one; tinted `mono-white.svg` at .82. The light
    `icon-light.svg` (Paper tile, Ink monk) stays a master for store art only
  - **Android**: adaptive: `adaptive.svg` (the mark at .7 about its ensō's centre, inside the 66 dp circle) on
    `icon.svg`'s tile; monochrome `mono.svg` at .74; legacy and Play store `icon.svg`
  - **Small tiles**: `icon.svg` and `icon-light.svg` only scaled; the favicon (16 to 32): `carved.svg`, the same
    drawing at .92 in Paper on a Seal tile, its Play in Ink (as `mono-seal.svg`)
  - **Monochrome**: `mono.svg` (black), `mono-white.svg`, `mono-seal.svg` (Paper ink, Ink Play, on Seal): the mark in
    one colour with its Play solid in that colour
  - **Splash**: the app icon's drawing, off (Paper ink at .4, the Play Stone, eyes closed) on Night, no wordmark:
    118 pt on iOS and Android 12+ (inside its 192 dp circle), 30 vw / 26 vh in the HTML `#splash`; webOS: lit (Still)
    at 40 vh (webOS, below)
  - **tvOS**: icon layers `tvos-back` (Night), `tvos-middle` (ensō), `tvos-front` (lids, Play), one image per layer
    at each size (`@react-native-tvos/config-tv`'s `iconLayers`), so the focused icon moves in parallax; Top Shelf:
    the lockup centred on the TV tile's ground
  - **Android TV**: banner 320 × 180: the board's 16:9 TV tile, the lockup (brush mark) centred on Night with its soft
    light (radial `#221D18` → `#0F0D0B`, 120 % × 90 % at 30 % / 20 %), the same light as the board's Night lockup card
    in store art
  - **Tizen, VIDAA, Vega**: `icon.svg` at each manifest's sizes
  - **webOS and LG's store**: `icon.svg`'s square tile flat `#0F0D0B`, without the soft light: `icon` 80,
    `largeIcon` 130 and the store's 400 (`docs/store/lg-icon-400.png`), as LG rejects an icon whose ground differs
    from its store tile, which is one flat colour (`#0F0D0B`). `splash.png`: the mark lit (Still: Paper ink, Seal Play,
    eyes closed) at 40 vh on Night, as webOS's `#splash` starts (`.still`), since LG rejects a splash that reads as a
    black screen and the off mark at 26 vh did; `bgColor` `#0F0D0B`
  - **Web**: favicon `carved.svg`; the web target's `manifest.webmanifest` (installable): `icon.svg` at 512, maskable
    `adaptive.svg` on `icon.svg`'s tile at 512, Night background and theme colour

  These three are the identity's only gradients (Principles), never on webOS; screens and splashes stay flat. The
  vermilion carved tile is a candidate alternate icon. `scripts/icons.ts` writes every build's images from the masters; the web and TV
  `#splash` is drawn from them by `apps/web/vite.config.ts`.

- **Brand kit** (`docs/design/brand/`, its `README.md` lists every file): standalone SVGs with no filter, no nested
  `<svg>` and no font, and PNGs at 512 and 1024 px wide (the TV tile and the banner larger): the mark in each mood in
  Ink and in Paper ink (Still also at 48 and 96 px), the wordmark, the horizontal and stacked lockups (Day and Night), the app icons
  (dark, light, one colour, on Seal), the 16:9 TV tile, the 3:1 banner and the Play alone, for store pages, press and
  anyone who needs the logo. Social art too, each at its platform's size: one avatar for every profile and community
  (the Paper monk on Night, whole in a circle crop), the link and GitHub preview cards, and the Reddit (desktop and
  app), YouTube and Discord headers (the lockup centred on Night, the faint monk off the right edge); X and Bluesky
  take the 3:1 banner. `node scripts/icons.ts` writes it with the builds' images, from the masters: never edit it by
  hand; a new platform is one line there, never a file made elsewhere.

- **Never**: recolour, glow, shadow or outline the mark; rotate it; put the Play in a square, circle or border; draw
  its texture with a live filter; redraw, thicken or simplify it for a size; put a Play on the Drawing mood, a red Play on One eye open
  or an outline Play; put the monk on content or over a playing picture; more than one monk per screen.

### Moods and states

**Eyes and Play**:

- **Eyes**: closed (**Still**): the app is calm or working and asks nothing of you (launch while loading, no sources
  yet, the exit dialog closing his eyes, About, the app icon). Closed with the ring turning (**Drawing**): working
  (opening a video, syncing a playlist, searching sources, busy lists). **One eye open**: something did not go right
  (a source did not play and the next is tried, catalogue failed, account in use, playback error, error toast,
  crash). Both open (**Awake**): ready, starting, done (end of launch, a video's first frame, success toasts, into
  Home after the first run, profile pick).
- **Play**: vermilion (inked) means you can watch. It is Stone every time he has one eye open, so whenever something
  is wrong. It is absent while the ring turns (Drawing, Trying next). "No sources" and "Nothing found" are
  not errors: Still with the red Play (he just sleeps). There is no outline (uninked) Play.

| Mood             | Drawing                                                                   | Means                                                                                     |
| ---------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Still**        | lids closed, the Play inked                                               | calm or working, nothing is asked of you: idle, no sources yet, the app icon              |
| **Drawing**      | the ensō at 20 % under its own first third, turning; lids closed, no Play | the app is working: opening, syncing, searching, busy lists                               |
| **One eye open** | left lid, right eye open, the Play in Stone                               | something did not go right. With the ring turning: trying the next one. Static: your turn |
| **Awake**        | both eyes open (domed drops of ink), the Play inked                       | ready, starting, done                                                                     |

**The first run's frame** (`Mark drawn={1 | 2 | 3}`) is no new mood: Still's lids, the ensō drawn clockwise from the
brush start to a third, two thirds or whole over its own 20 % ring (the ring Drawing shows), and no Play: you are on
your way and cannot watch yet. The thirds are the hero ensō seen through the wipe's two half-disc clips held at 120°,
240° or whole (no new trace: its rough edges, and the dry tail with the last third). A wrong answer there is One eye
open with its Stone Play. The Play is stamped only as he wakes into Home.

He is Awake at every first frame, every success and the end of launch, so he reads as a player. Over video only the
ring is shown. Sizes are phone pt / TV px (1080p, before `u.px`; `u.size(phone, tv)` picks one); words not quoted are unchanged.

- **Launch** (OS splash (native), `#splash` (web, desktop, TVs)): he is off with his eyes closed,
  then wakes up. The first frame is the app icon's drawing (Still, as the icon) on Night, off: the ink at .4, the Play
  Stone, no words, so tapping the icon flows straight into it (webOS: lit and larger, as its own splash: LG's rule).
  He stays off until the app is ready, however long
- **Boot hand-off** (`platform.ready()`, no fixed wait): he lights up (200 ms), the Play turns vermilion with the
  stamp (webOS starts lit, its Play already vermilion: only the wake), he wakes, then the splash fades over the first screen: 620 ms (`docs/motion.md` › Launch). Native: the first
  screen mounts an in-app copy of the OS splash, hides the OS splash, then the copy runs the same sequence. Reduced
  motion, Animations off and old TVs: a cut from off to Awake, then the fade
- **First run** (`Setup.tsx`): three questions, then in. A new device opens on it, with no
  "Who's watching?", and every profile added later (from the picker or Settings › Profiles) answers the same: **Name**
  ("What should I call you?", an added one "Who's joining?": the big field, Continue), **Avatar** ("Pick an avatar":
  the chosen picture large with the name under it, stamped as it changes, 1.15 → 1; the avatar rows) and
  **List** ("Add a source", with "Already here: {names}" when global sources play:
  the kind chooser's lines as Settings has them, then Later, or Start watching when sources are there). A kids
  profile has no List. One question a page, on the page ground (grain on Paper), no card around the answer, one
  primary button (a phone's in the bar on the keyboard). The monk 88/160 over each question: his ensō drawn by thirds
  (Name ⅓, Avatar ⅔, List whole) with the lids and no Play; One eye open with the Stone Play for a wrong answer (an
  empty name, a photo that would not open) until the next keystroke or choice; into Home the Play is stamped and he
  wakes (520 ms, `docs/motion.md` › First run). The ‹ (✕ on an added profile's Name) in the header row on phones,
  at the top left on wide screens, none on TVs; none on a new device's Name. While the exit dialog shows over it, the
  step's monk hides (one monk per screen)
- **No sources** (TV section, title page's add-a-source sheet, the player's `no-sources`): `EmptyState`'s tile becomes
  Still 88/176 with the red Play (not an error: he just sleeps), [Add a source]
- **Syncing** (`SyncLine`, `SyncNote`): Drawing 16/24 beside the source's name; text-coloured bar on line2
- **Opening** (player `working`): 0–400 ms: only the backdrop and scrim. Then the title's clear logo and its pulse;
  without one, Drawing 64/112, "Opening"
- **Trying the next source** (player, between candidates (`not-found`, `unsupported`, no answer)): One eye open with the
  ring turning, 29/48 (`trying-next`, no Play while the ring turns, so no Stone Play on the backdrop where it would
  fall under 3), "Trying {next}…" (Italian in `strings.ts`). The next candidate opens at once; the line stays up to
  3.5 s and is replaced by the next result.
  After 3.5 s with the next one still opening: "Opening" and Drawing, the Play hidden at once. Never for `refused`,
  `unknown`, `busy` or `offline`: the walk stops there. The play store's `retry` (`{ from, at }`: the candidate that did not play
  and when the next started) says it; a `network` failure (no answer) moves the walk to the next source the same way
- **Searching sources** (title's Sources sheet): the ring 40/64 over "2 of 5" (nothing with one source); a group's own
  Drawing 14/24, no words
- **Nothing found** (Search; Sources sheet; Browse grid): Search: the line only. Sheet: Still 48/72 with the
  red Play (not an error, as No sources) over the line. Grid: the line and [Reset], no mark
- **Catalogue failed** (Home and Browse's `catalogFailed` line, Search's `catalogDown`): One eye open 29/48, Stone Play,
  before the line, then [Try again]. When nothing loaded there is no waiting billboard above it, and the remote's focus
  starts on Try again; pressed, the page waits again
- **Buffering** (player): the ring only, Paper, 40/72, on a scrim disc 1.6 × the ring (64 pt / 116 px), the phone's
  tap target kept; after 3 s "Waiting…" on the scrim
- **MiniPlayer** (TV preview): opening: the ring only, 40/64, on the scrim disc; failed: its short line, no mark
- **Busy lists** (`EpisodesSheet`, the profile being opened and every other wait not named here): the ring (`Busy`:
  the same ensō and arc, no face, as over video) 24/40, after 400 ms
- **Playback error** (player failure card): One eye open 64/112, Stone Play; no red; the focused action fills as
  usual
- **Account in use** (`InUseDialog`): One eye open 48/72, Stone Play, in its head
- **Playing** (first frame): the opening mark (if shown) wakes and the Play stamps as the card fades
- **Up Next** (`UpNext` card): no mark; Play is Seal-filled when focused, with the Play glyph
- **Success toast** ("Source added", "Row added", "PIN saved"): Awake 29/48 beside the text
- **No-sources toast** (Home's Play with no source that can play, `no-sources`): Still 29/48 with the red Play, not
  an error
- **Error toast** (a removed source (`sourceGone`), failures): One eye open 29/48, Stone Play; info toasts
  ("Removed") carry no mark
- **Profile pick** (`Profiles.tsx`): lockup 48/72 tall (font 26/39) above "Who's watching?"; it wakes on a pick; the ring 24/40 under the avatar after 400 ms.
  Only with two profiles or more: a new device has none (its first run opens at once)
- **Exit dialog** (Samsung, LG to webOS 22, Hisense): Still 64/96 above "Leave MonkTV?" (he closes his eyes as it opens); [Cancel]
  focused, [Exit] on its right
- **About** (Settings › About): the lockup 40/44, Still; under the version, when a newer one is out, New version as the
  first line, its number as the value (the phone's list of settings says New version beside About, as a source that needs
  attention does); under Community, who makes MonkTV, each GitHub name a line to
  its profile (a QR code on a TV)
- **Crash** (`Crash` boundary): One eye open 88/176, Stone Play (brush on TV)
- **No mark** (tips, PIN, the player lock, skeletons, NoGuide, a list's own empty state (Library), cards, rows, the
  guide, the HUD): a list's empty state keeps its icon disc: raised fill, line edge, text-coloured icon

### Components

Focus by input:

- **Remote (TVs)**. Rest: raised fill + line edge; never solid-filled. Focus: fill flips to solid with an onSolid
  label; on what plays, Seal with onAccent; controls ×1.03, cards ×1.05; dense rows invert. Pressed: Seal-deep +
  onPressed while OK is held, only on controls with a long press or whose action stays on the page (toggles, chips,
  segmented, Lines that open a dialog); an action that navigates shows no pressed frame. Ring: 3 px at a 4 px gap,
  ring colour; cards: ring + lift, no flip.
- **Siri Remote (tvOS)**. Rest: as remote. Focus: cards and posters ×1.05 with one soft Night shadow and no ring;
  buttons as remote. Pressed: as remote. Ring: buttons only.
- **Keyboard (web, desktop)**. Rest: as touch. Focus: ring only, on `:focus-visible`. Pressed: as remote. Ring: 2 px
  at a 2 px gap.
- **Touch, iOS**. Rest: solid Play with the Play glyph; others as below. Focus: none. Pressed: after `pressDelay` (80
  ms) while held: buttons Seal-deep, other pressables wash; ×0.97; a hold sinks 0.95 + impact haptic. A quick tap
  shows nothing. Ring: none.
- **Touch, Android**. Rest: as iOS. Focus: none. Pressed: a bounded ripple (washHi) on every press; buttons Seal-deep
  after `pressDelay` while held; no scale. Ring: none.
- **Pointer on a TV (webOS, Tizen, VIDAA)**. Rest: as remote. Focus: hover moves the focus, so the focused control is
  the one under the pointer, with the remote's look (LG's own apps do the same, and its QA wants every pointed object
  to show it). Pressed: as remote. Ring: as remote. A row shows arrows at its ends while the pointer shows.

- Mouse hover (`(hover: hover) and (pointer: fine)`) is a wash, never a ring.
- **Paper on a TV** inverts the remote model: rest Well, focus Ink with Paper text and an Ink ring.
- **On TVs** every surface and raised fill carries the line edge (Night, Ink and Raised are 1.09–1.27 apart).
- **Disabled** controls stay focusable and readable: raised fill, text2 label and glyph (≥ 3:1, measured 4.50–5.52).
  Focused: the fill stays raised, the label text2, the ring shows, no growth, so OK visibly does nothing.
- **Shape**: one for every theme. Radii: print (posters, stills) 6 px TV / 4 pt phone; controls 22 % of their height;
  stamps 1–2; panels 16 px / 12 pt; chips 6; sheets 24. Spacing unchanged: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64
  (gutter 64 px TV / 16 pt phone). TV ring 3, `ringGap` 4; `ringRoom` = ring + gap + the growth of the largest
  focusable in that list (cards ×1.05: ceil(0.025 × card height), 8 px on a 300 px poster) = 15 px at 1080p.
  Phones and keyboard: ring 2, gap 2. Rows that need `ringRoom`: ScrollPage's
  `RingSpace`, `RowList`, `FocusList`, `PosterGrid`, and the title page's action row (ring + ×1.05).
- **Surfaces without blur**: page, surface, raised, the cover and the scrims are flat fills that the app draws. The
  exception is iOS and iPadOS 26+ (Principles › iOS keeps Liquid Glass): the system tab bar and its search tab,
  navigation bars, system sheets, menus and alerts, and the controls over video (platform `Surface`) stay the
  system's glass, tinted with the surface role (Ink by night, Sheet by day), with text-coloured glyphs and selection.
  Our own sheets and dialogs on iOS 26 are glass through the same `Surface` (radius 34); before iOS 26, and on every
  other platform, they are the flat surface with its line edge.

What each component adds to that model (rest · focus · selected; pressed and disabled as above unless said):

- **Play** (`Button` primary with the Play glyph, `ActionPill` Play): touch solid, Play glyph Seal; TV raised, line
  edge, text label, Play glyph Seal · Seal fill, onAccent label and glyph, ring, ×1.03.
- **Primary / Secondary** (`Button`): touch solid / surface + line2 edge; TV raised + line2 / line edge · solid,
  ring, ×1.03 · selected (the title page's season pills; a lone season is its name as a heading): as a selected chip.
- **Danger** (`Confirm`): its action is a primary, never red; its words say what is lost. What cannot be undone in one press asks first (a source, a
  profile, a list, a PIN, a filter, the order of Home's rows).
- **Icon button**: touch surface disc + line edge; over video a scrim disc · solid disc, ring · on: text glyph on
  washHi (the player's button whose panel is open). A player button's label says what plays: "Audio · Italiano 5.1".
- **Header Back and buttons over art**: iOS glass disc, Material a scrim disc; text-coloured glyph.
- **Title page action** (`ActionButton`, keys): the icon alone, text colour · a filled rounded rectangle with the
  name: Seal for what plays, solid for the rest; ring; ×1.05. Sources says how many of the user's sources have the
  title once every one answered ("Sources · 3"; nothing while one cannot tell). **Action tile** (touch): wash disc + caption · on:
  solid disc, onSolid icon.
- **Chip / filter**: wash, raised on wide screens and TVs (it may lie over art) · solid, ring · selected: 1.5 px text edge + washHi, its value as label ("Top
  rated"). **Quality / certification chip**: line2 edge, caption, text2; the player's title shows the
  quality of the picture that plays (measured, not what a name says: 4K, 1080p, 720p, SD) and what else the chosen
  release says (H264, AAC 2.0, ENG) as these chips, on phones without the container and the size. Paused, the
  synopsis shows too, but not on a phone on its side, where it would lie over the picture. **Schedule day chip**: as a
  chip.
- **LIVE and NOW stamps**: label variant at 700, tracking 8 %, padding 0.32 em 0.45 em, radius 2, −2°. LIVE at the
  live edge: Seal, Night "LIVE". Behind live: an opaque Night fill, a 0.12 em Seal frame (4.62), Paper label, beside
  "−0:42" (just paused: alone). NOW: Seal, Night numerals (the clock on the guide's ruler, the start time of the programme on air in a channel's day); the now-line 2 px Seal; off-window, the Ruler's chevron in text colour.
- **Card / poster**: art, radius print, line edge (mount on Paper) · ring + ×1.05; TV opens at rest into its 16:9 card
  as today · watched: check disc. **Title note** ("12 mar", "No source"): scrim pill, Paper caption, bottom left.
- **Avatar and Add tiles**, the avatar rows' tiles: card rules (ring + ×1.05), the ring round the picture alone, the
  name outside it; the Add tile has a line2 edge; the chosen one a 1.5 px text edge. **Photo**: raised fill, line2 edge, the `upload` glyph in text colour at 0.36 of
  the side (text2 where there is no picker) · once chosen, the photo itself. **Initial**: the name's first letter, Allo
  700 white, on its colour.
- **Episode row**: still + title · ring + ×1.05 and the Play glyph 24 px / 16 pt at the still's bottom left, 8 inset,
  on the still's bottom scrim (Night 0 → 80 %, its lower 40 %) (OK plays) · progress. The episode's number is a Seal
  number on the still's top left, 8 inset (22 pt / 40 px, on art), sealed on the episode Play resumes (one in
  progress); the title line has no number of its own. Wide screens: Sources and Watched (an eye, a check once watched)
  as icon buttons at its end; phones: the whole width is the episode's, and a held row opens both as a sheet titled
  "S1 E2 · its name" (told once). Under the name its length; still to air, a calendar and the day instead ("10 Jan",
  with the year when it is not this one), never a sentence. The player's Episodes panel: Line-like rows, the number
  (28 pt / 44 px) before the name, sealed on the episode that plays (no check).
- **Row end tile** ("View all"): raised + line edge, text label · solid, ring, ×1.05.
- **Line** (settings row): surface + line edge, radius panel · solid fill, onSolid text, ring, no lift · check in text
  colour; Switch. Its note: caption, text2, under the name, wrapping (the value keeps at most half the row). Inside a
  Group it is a band of the block (below). **Section** (`Section`, settings): the caption in label type, text2; its
  note, when the whole group shares one, a caption in text2 right under it; then its rows as one Group.
  **Wide Settings category list**: each category's icon before its name (the phone list's), text2 at rest; selected
  washHi + text.
- **Group** (`Group`, Settings' sections): one block, surface + line edge, radius panel, the rows' gap under it; its rows draw no
  fill, edge, corners or gap of their own, the same size as alone. Between them a hairline (line, 1 px) from the row's
  own padding (its text's start, or a leading icon's or number's) to the block's right edge; none at its edges. A
  focused row keeps its look, clipped to the block's corners at the first and last row (square between them), its
  ring round it at the usual gap; it lies over the rows under it, so no hairline touches it (focus only on rows that
  fill or ring as a whole: a Reorder or Extras row, whose body and switch take the focus apart, keeps them). Nothing
  moves between rest, focus and press. Every Settings page: the root's categories, each section's Lines, Play order
  and Home's rows (a Reorder list is one block), Extras, a profile's page, the subtitle look's size, colour,
  background and position (the player's Appearance page too, the same component). A lone row is a block of one, which
  looks as a Line alone. Tiles (Appearance's grounds, colours, layouts), the Mode Segmented, the subtitle sample, text
  fields, sheets and dialogs, the player's panels and Live TV's lists stay as they are.
- **Dense row** (guide, channel and category lists): flat, no edge · inverted: solid fill, onSolid text, playing bars
  accentOnSolid; snaps while a key is held · current category: washHi. Pressed: none, OK acts at once. A channel's
  number is a Seal number (24 pt / 44 px in the channel lists, 36 px in the guide's channel cell; a phone's guide has
  no room for it and shows none), sealed on the channel on air, which keeps its playing bars. Its programme lines
  have tabular times: the next programme's start, after the progress bar, reads as a column down the list. A channel
  with no guide has no such line (the guide grid says it, once in the row's empty strip). A phone's lists have no
  button on a row: a favourite shows its star, the held row's menu sets it. A phone's categories part with a hairline
  from the text's start.
- **Guide cell**: past and next wash + line edge; on air washHi, its times in text; the now line runs under the cells ·
  inverted, as dense rows. **Channel logo plate**: raised + line edge; also before the
  channel's number in the player. A channel that keeps past programmes shows ↺ (text2) before its star, in the lists
  and the guide's channel cells. A name's trailing quality marks (FHD, UHD, HEVC…) leave the name for an outline chip,
  as its country prefix does, wherever the name shows (lists, the guide grid; plain text drops them): the quality,
  then the country; a chip that would cut the name is left out. The channel that
  plays shows the picture's own quality there (the player, the preview, its row), also when its name says none.
- **Segmented**: track wash + line edge · option solid, ring · chosen: surface pill + 1.5 px text edge, others text2.
- **Word switch** (`WordSwitch`, Browse's Movies | Series, a phone's TV | Sport):
  the pages' names as big words (title type) side by side at the page's top, the chosen one text with `word.svg` under
  it (its width, 8 pt / 10 px, text colour), the others text2; each a tab, 44 pt tall to touch · ring on TV. They sit
  on a band of page colour from the screen's edge to under the stroke, then the page's own fade (none over a video,
  which starts right under the band), so text and text2 keep their contrast over the billboard's art and over rows
  scrolled under them. The pages under it change in place, never by a sideways slide (`docs/motion.md` › Word switch).
- **Status bar** (phones): its icons are the theme's, so under them there is always the page's colour: a page that
  scrolls to the screen's top (Home, a title, Settings) has a fixed fade there (`StatusFade`), and art that starts at
  the top fades into the page from its top edge too, never into Night.
- **Switch**: on: solid track, onSolid knob; off: washHi track + line2 edge, text2 knob (4.69 / 3.93 / 4.57). iOS:
  system switch tinted Ink / Paper; Android: M3 in the same colours · ring. In an inverted row the same roles are taken
  in the row's colour (onSolid track, solid knob), so on and off still read (`invert`).
- **Stepper and Choice** (the player's panels, Settings' subtitle appearance): as Segmented.
- **Text field**: raised, placeholder text2 · ring; typing: surface fill and a 1.5 px text edge. A link field wraps a
  long link over up to four lines (the box grows; one line on tvOS and Vega, which cannot) and drops every space and
  line break as it is typed or pasted. Return never submits (Interaction › Forms). A search field with something in it has a × that empties it.
  A secret has an eye. The fields of a source already added have a copy button each (not on TVs). **Big** (`big`, a page's one
  answer: the first run's name): no box; what is typed in the display type (30 pt / 64 px, Allo 700, text colour),
  centred on phones and left-aligned on wide screens, the placeholder text2; under it the page title's brush rule
  (`rule.svg`, its width, 12 pt / 10 px), text2 at rest and text while focused or typing; on TVs a 1 px line instead,
  line2 at rest, text focused · the ring round the field and its line, 20 px / 12 pt clear of the type on each side
  and 8 / 4 above and below (the type has no padding of its own), no fill flip (as cards), on TVs and with a
  keyboard; none on touch. Its error is a body line in the text colour under the line, nudged in (Wrong PIN's).
- **Progress** (resume, sync, Up Next, a download): text-coloured fill with `cap.svg` on line2. In a Line, between the
  label and the note. A button whose work has a measure (Download) wears a ring instead: a 2 pt line2 circle round its
  icon, filled in the text colour from the top, and its label is the percent.
- **Seek bar**: on the bottom scrim; Paper on line2, buffered Paper 35 % · the knob (focused only): a round Seal disc,
  4 px Paper edge, no tilt, the time above it. **Live progress**: Paper fill, a 5 px Seal tick at now. **Back to
  live**: raised · solid, ring.
- **SkipPill**: scrim pill, Paper label · solid; countdown fill: the label colour at 24 %.
- **Touch gestures** (seek ripples, 2× pill, brightness and volume bars, scrub preview, "Unlock"): scrim pills,
  Paper text, line2 edges. **Number entry** (`NumberOverlay`): Allo 700 at display size, Paper on the scrim.
- **Sheet / dialog**: surface + line edge, its title after the icon of the button that opens it (text colour; not on a page inside it), radius panel (sheets 24, iOS 26 glass 34), cover behind; under the title, in text2, what it acts on when that is one thing (Sources "For S2 E5 · Pilot", Episodes the series, Add to the title); the player's side
  sheets on wide screens and TVs have none (Sources included), so the picture shows what a choice does (iOS 26's glass keeps it); its channel list is the same panel inside the left edge, glass on iOS 26 too. A list of choices or a menu too long for it is cut through the middle of its last row
  shown (no fade), so a remote's user sees there is more before pressing Down; measured again when the screen's size changes. On phones
  (narrow screens: `u.stacked`, Which layout) a sheet touches the left, right and bottom edges, rounded only at the top, its content
  inside the safe area (the home indicator; the Dynamic Island on either side in landscape); never floating, iOS 26's glass
  too. On wide screens (tablets
  included) and TVs it is a panel inside the right edge
  (the player's panels, a title's sources); a menu or a setting's choices, a centred dialog. **Rail opened to
  labels**: a surface panel over cover.
- **Toast**: surface pill + line edge; success and error carry the small mark; it goes by itself and takes no touch. Over a phone form it stays above the form's bar.
  **Tip** (Told once): a card at the bottom, surface, line2 edge, radius panel (92 % wide on phones): the
  text-coloured bulb, the text, a text2 ✕, and at its foot a 2 px Progress line that drains to the left over its 8 s.
  The whole card is one button ("Tip. …", hint "Close").
- **Rail**: icons in glyph · the item fills solid, ring · current: text colour + `rail.svg`.
- **Dock and Android M3 bar** (app-drawn: Android, the web, desktop, iOS before 26): surface pill + line edge ·
  current: text colour + `tab.svg`; M3's indicator washHi. Pages, grids and lists run under it to the screen's edge, and
  their last row rests above it (a list's `end`, the frame's `bottom`); an empty state is centred above it. **iOS 26+
  system tab bar** (Liquid Glass, with its search tab): native glass, never replaced by the dock; the system draws the selection, tinted with the text colour (Ink by
  day, Paper by night); no stroke, no `tab.svg`, never red.
- **Cards layout top bar**: pills as chips, the active one selected; the clock text2; the gear an icon button. Where the
  words do not all fit (a tablet, a small window), only the active one has its own.
- **Billboard dots**: text current as a capsule three dots wide, line2 others.
- **Days** (Sport): words at heading size with no stroke, the chosen one text 700, the others text2: beside the page's
  title on wide screens, their own row above the chips on phones. Yesterday, Today, Tomorrow by name, the others "Sat 26".
- **Sport row** (dense, as a channel's), three columns. When: the start (bold tabular, "PM" or "night" under it), the
  minute, or in text2 "Final" and how it was won. The two sides one under the other, each crest (20 pt / 32 px, on the
  page, no plate; its version for dark grounds at night and on an inverted row) · name · score, all scores in one
  column; who lost in text2; on wide screens then what each did, in caption text2 (scorers and red cards, or the points
  per period, all of them or, where they do not fit, none). The channel as its logo plate and name, "+2" for the others.
  A race shows its session over the first three. Headings (22 pt / 34 px mark, the name at heading size, how many in text2,
  one LIVE stamp while a game of it is on): Your teams (a star), each competition (its logo with no plate, else its sport's
  icon; in the app's language where it has a name of its own), Next (a calendar). By touch and mouse it opens its
  competition, a small chevron says so. A competition alone has none: its line above names it. Focus inverts the row. The credit "Results: ESPN" under the list.
- **Sport chips**: All · Live and how many · the sports; one is chosen, and none comes or goes with the choice. Under them,
  for a sport with several competitions, a second, lighter row (FilterChip `quiet`: words with no box, as the days; the chosen one
  text 700, the others text2): All · its competitions, each with its logo (18 pt / 26 px) and its count in text2. Under
  that, for one competition, its line: its mark and name as a heading, then a star and Table as chips (at the right edge
  on phones, by the name on wide screens).
- **Competition page** (a pushed page, as a game's): its logo (48 pt / 88 px), name and star are one control; the edition
  in text2; the table, two side by side on wide screens when there are several, each under its name. Names and the
  deciding column in the text colour, that column and the teams followed bold.
- **Game page** (a pushed page, as a person's): centred, the competition and the ground in text2, the sides around the
  score (display, bold tabular; the hour before the start), mirrored: crest (48 pt / 88 px) by the score, then the name,
  its star outside; on phones the name under the crest, each side half the width, the score between the two crests. A
  side is one control: OK or a tap follows it. Under it LIVE and the minute, or Final and its date, how it was won, each
  side's scorers in two columns. The channels as buttons (the first primary, with Play's glyph), else "Find a channel".
  Then the sections, their titles on the column's left edge, each one stop with the ring off its text. Line-ups: a pitch
  drawn in line2 on the surface (lengthways in 55% of the height on wide screens, in the page's width on tablets and phones on
  their side, home on the left; upright on a phone held upright, home at the bottom), each starter a disc with the shirt number (home filled bone, away outlined) and the surname under
  it, each side's name and formation at its goal (outside an upright pitch, clear of its lines). Stats: the two
  values at the ends, the name centred in text2, a track split bone/line2; none for what neither side did. Timeline:
  the minutes down the middle, each side's moments on its half, a goal bold with the score it makes, a hairline between
  periods; no boxes. Table: the two sides in text 700, the others text2.
- **Person page** (a pushed page): the photo (radius poster, line edge; the whole 2:3 portrait on wide screens, a square
  on phones, its initial on stone without one), the name, the job in text colour (Actor, Director, by their department
  and gender), then in text2 the dates and age ("12 Mar 1960 · 66 years old"; for someone who died both dates and
  "aged 80", a date never broken inside) and the place of birth. Wide: the portrait on the left; beside it the name as
  the page's title (display), the job, dates, age and birthplace on one line, then up to 8 lines of the biography with
  no heading; name and photo are there while the rest loads. Phones: stacked and centred, the biography under its
  heading. Its first sentence in text colour, the rest text2. Then Known for and every title, newest first, as wide
  card rows.
- **Saga row**: the title page's collection row's title is its name, then its size and years once its films are known
  ("The Lord of the Rings · 3 films · 2001–2003", no years on a phone; without the catalog's "Collection"); sentence
  case, never spaced capitals.
- **Type on your phone** (TV dialog, `PhoneInput`; beside Save wherever a link or a key is typed): the QR code on white left; on its right three numbered steps (Seal
  numbers at rest: scan, fill in, tap Send), one caption ("Same network as the TV, no VPN. Page address:"), and the
  TV's address as an outline chip to compare with the page's.
- **Code sign-in** (`CodeForm`: Plex): its own page, in a form's place. On a TV the QR code on white left; on its right
  the heading, the page to type the code on in text2, the code (title size, spaced letters), a progress ring with
  "Waiting for your sign-in…", and New code. Elsewhere the filled button that opens the page first, then the same lines.
  Several servers: a list under "Choose a server". A failure or an expired code is one sentence and one button.
- **Sport card** (Home's Sport row, wide in the Cards layout too: a score between two crests needs it): no art; on media stone the score or the start
  big (bold tabular, a quarter of the art's height; "112–108" a size down) between the two crests, and under it the
  minute, the "PM" or the session; Live as the live chip; the caption is the sides over the competition · the channel
  that airs it.
- **Pull-to-search cue**: a washHi disc with a line2 edge, the search icon in text colour.
- **Reorder row**: a band of its list's block (Group), its number a Seal number (28 pt / 48 px) · held: sealed, the row
  washHi with all four corners rounded, over the others (×1.02 and a Seal edge under a finger): it lifts out of the
  block, no hairline beside it; 'select' haptic on drop.
- **Seal number** (`SealNumber`: `n`, `size`, `sealed`): the number (Allo 700, tabular, 0.46 of the side, never under
  the label type) in a square of `size`, wider for a long number. At rest: raised + line edge, radius chip, text (text2
  on a dimmed row); over art (`on="art"`): the scrim + Paper 24 % edge, Paper; on an inverted row: onSolid 12 % + 14 %
  edge, onSolid. Sealed: a solid Seal box over it, −3°, radius 0.18 of the side, the number onAccent, as the
  wordmark's TV box; on an inverted row accentOnSolid with onPressed by night (Night on Seal-deep reads 2.92).
  `bare`: no square at rest (a Top 10 numeral, which its card draws): pressed, the Seal box fills the rank's visible
  part (0.86 of it, 4 pt / 8 px clear of the poster), the numeral hidden. Only for what plays now or what is pressed
  (One red): never for a chosen language, season or filter.
- **Library Spotlight and WideCell**: card rules. **Looks tiles** (ThemePage, LayoutTiles): card rules; chosen: a
  1.5 px text edge.
- **Skeleton**: raised boxes, one pulse per group.

## Layout

- **Centred.** Single-purpose pages (sign-in, dialogs, empty states, forms on wide screens) sit in a centred
  column with a title on top. Phones use the full width. The first run is the exception on wide screens and TVs: two
  columns side by side (the guide's, 720, wide enough for each question on one line in English and Italian: the monk, the question, its help line and subject, standing still with the
  monk at the same place on every step, his foot just over the middle; 96 apart, the answer's, 720, with its button
  under it, centred, the only one that scrolls when it does not fit, inside the TV safe area, 60 top and bottom),
  since the avatar rows and the kind chooser do not fit under the monk in 1080 px; on phones one column, the monk and
  the question in a fixed band over the answer.
- **Content first.** Posters, backdrops and video take the space; chrome stays small and fades while watching.
- **Choices and confirmations are centred dialogs**. A side panel only where what is behind it must stay visible:
  over a playing video (tracks, episodes, sources, the live channel list), or the title page's source list.
- **One primary button** per view, on the right of a secondary one on wide screens, full width at the bottom on
  phones. A dialog's buttons (`DialogActions`): on wide screens a row at the right, the main one last, under the
  field's right corner, where the remote's Down goes (centred when the monk speaks: the account in use, leaving); on
  phones one under the other, full width, the main one on top. The title page puts Play first, then the other actions; on touch Play and Sources
  share a row, half each: Play's is the glyph and the episode's code ("▶ S1 E1"); an episode still to air puts a
  calendar and its day there, with nothing to press.
- **The title page opens complete**. Its first frame draws, in their final places, all that is known: the card's
  backdrop, the logo (or the name, decided once: never a name then a logo), the facts, Play and the actions; what comes
  later has a skeleton of its size (seasons, episodes, cast) or a reserved slot it fades into (the logo), so nothing
  moves. The synopsis takes four lines; a tap or a click shows all of it (TVs show it on the paused video). The title the user rests on (a TV card focused at rest, a card a finger holds) or opens starts its detail,
  backdrop and logo at once, so on a TV the page usually opens with them all. A phone, a tablet or a mouse rests on no
  card: the cards in view once the page and its rows stop scrolling (at most 8 a row) start their backdrop and (by
  night) logo, so a tap usually opens the page with them.
- **Card notes.** A title's card says one thing at the bottom left of its art, in a small Night pill: the date of a
  release still to come ("12 mar", with the year when it is not this one), else "No source" when none of the user's
  sources has it. Nothing on Continue watching or channels; an opened TV card has it top left. An add-on or a server is
  asked only about the title the user rests on (a TV card focused at rest, a held card, the title page): scrolling never
  sends a request. Once a phone's or a mouse's view rests, the catalog alone is asked about the cards in view (their
  logos: TMDB's images, at most 8 a row), never a source.
- **Card menus** (a held card, a held OK or the Menu key): a sheet on phones, a centred dialog elsewhere, titled with
  the title's name and year ("Dune · 2021"); what the card's tap does is not repeated. A Continue watching card (Home's row, the Library's
  section), whose tap plays: Start over (when it resumes), More info (the info icon and the billboard's words; second in
  the menu; the title page complete, a series' on that episode's season), Save, Watched (films), Remove
  from here (focused first on a remote). Watched keeps its name and is ticked while on. Every other
  title card, whose tap opens the title page: Save, Watched. Search's results have no menu. Back from what the menu opened comes to the held
  card.
- **Save** is the one way to keep a title, the same on its page and in a card's menu: a bookmark that opens "Save to",
  every list at once with a tick on those that hold it (Watchlist first, Favourites, the user's, New list). While a
  list holds the title the bookmark is filled and says Saved. The Watchlist never has a button of its own beside it.
- **Library**: one page of rows, each drawn as Home's: Continue watching, Downloads (where the device keeps files), then
  the lists, the Watchlist, Favourites and the user's told apart by nothing but their name. A row's heading has how many
  titles it holds and a chevron: it opens the row's page (on a remote, the View all tile at its end). Only rows with
  something in them show; New list and the user's empty lists are lines under them, and a Library with nothing at all
  is one empty state. No tabs.
  - **However much it holds** the page stays short: a row shows the first 30, its page draws only what is in view, and
    of the user's lists the five used last have a row, the others a line with their name and count. The user's lists
    go by last use everywhere (the Library, "Save to"), never moving while they are looked at.
  - **A row's page** has its name, the way back and, for a list, the chips Type and Sort, as Browse's; the user's own
    lists a pencil too (Rename, Delete). Continue watching has no filters (its order is the point). It closes by itself
    when its last title goes; a list of the user's stays.
  - Continue watching is every title in progress, the most recent first: 16:9 cards (`WideCell`, card rules) with the
    progress on the art and the name and "S2 E5 · 23 min left" under it; a tap plays, a held card has Home's menu.
  - Downloads is a card per title (a series once, "2 episodes") with the progress on the art. Its page is a list of
    titles too: a series with several episodes has a chevron and how many are whole ("3/20") and opens a page of its
    own, their rows under its name (the 16:9 art, the name, one line: "1.2 GB of 2.9 GB", "Waits for Wi-Fi", why it stopped, over a progress bar)
    under a line with the space used and free and Manage; a tap plays a whole file and opens the menu of another
    (Pause or Resume, More info, Delete), as holding does.
- **A download shows wherever it is**: on the title page the button's ring and percent and, under the actions, a line
  with the size, the bar and "Library › Downloads", which opens it; the episode's own line; the Library's row; and a dot
  on Library in the menu while anything downloads.
- **Hide unavailable** (Settings › Sources, a switch under the Play order, parted from it, once there is a source, "Hide unavailable titles"; per
  profile, off by default, on every device): catalog lists leave out the titles the device knows none of the sources
  has, wherever titles show (Home's rows and billboard, Movies and Series with View all and the filtered grid, Search
  and Discover, a person, a service, the title page's saga and More like this), never the Library. A list keeps its skeleton until its titles are known, then shows without them: no card appears and then
  goes, nothing moves under the focus; a row left empty is not shown; a grid loads pages until the view is full.
  Titles a source cannot tell about from the device (an add-on, a server, no source yet, before a first sync) stay.
- **Sources sheet** (title page, the player's Sources panel): one group per source in the
  user's order, its name a heading (the pinned copy's source too, once when its group follows), each in the order Play
  tries it (the source's best first: resolution, release, size; the last used, then a format the
  device only may play, then one it cannot): the list's order is the retry order, so no row is marked as the one Play
  opens first. A row is the release name, then `Chip`s: Last used or Playing (strong), Maybe another title (outline),
  Not playable under a file this device cannot play (a press says why), then the source's details (outline), always in
  this order:
  resolution, release, HDR or DV, video codec, audio and channels, languages, subtitles, container, size, bitrate.
  Only what the source says without opening a stream; nothing is guessed. Same rows on phones and TVs (the focus
  moves row by row). Settings › Playback's automatic pick ("When you press Play": lowest and highest quality, largest file; none by default)
  only changes which row Play opens by itself; its quality filters hide matching rows on this device. A row picked by hand always plays.
- **The player's panels** (`screens/player/Panels.tsx`): what
  plays has three controls, each opening only its own panel, and the gear the rest; each control lives in one place.
  On phones, under the bar, three text chips with an icon: the audio ("Italiano 5.1": its language and channels, shown
  once any track is known, one too), the subtitles (the language that plays, else "Off" beside the icon; once there
  are some) and the speed ("1×", files of known length where the engine has it). On wide screens and TVs, three
  buttons in
  the controls' row (Audio, Subtitles, Speed) open the same panels on the right, after a wider gap that parts what moves
  in time (play/pause) from what opens something; a touch tablet, which focuses no button
  to show its label, has the phone's chips under the bar instead. A panel's title says what it is and
  stays while its rows scroll; audio and subtitles are never in one list. **Its list is still while it is open**: the
  rows are taken when it opens, and tracks found later (mpv adds the file's and the add-ons' one by one) wait behind a
  pill at the bottom, "3 new", which takes them in; opening it again shows everything. It stays where the finger
  leaves it: only a key or a TV scrolls it. The focus and the check
  start on what plays; only the rows in view are mounted (`FocusList`). A pick plays it and closes the panel.
  Rows (`screens/player/tracks.ts`): Lines with a note joined by " · ", named by their language in the app's
  language ("Italiano", "Inglese"), with the region or script that reads differently in brackets, so it sorts next to
  its language ("Portoghese (Brasile)", "Spagnolo (America Latina)", "Cinese (tradizionale)", "Serbo (latino)"); a
  code with no name is itself in capitals ("ISV"). A track with no language: its title, else "Track 2", its number
  among such tracks only. Every device shows the same names (CLDR's, not the engine's).
  - **Audio**: every track in the stream's order; the note says Commentary, channels (Mono, Stereo, 5.1, 7.1), codec
    (E-AC3, AAC, TrueHD…) and the track's own title when it says more. One track: that row, checked. Under a hairline, Delay (−, value, +) where the engine has it.
  - **Subtitles**: Off; then each language once: the profile's languages in order of preference, the tracks with no
    language, then "Other languages", every other language, by name. A region or script that reads differently is a
    language of its own (Brazilian and European Portuguese, Latin American Spanish, Traditional Chinese
    are different subtitles to read), right after its language, which the profile's choice covers too ("Portoghese":
    Portoghese, then Portoghese (Brasile)); any other region is its language (`en-US` is English, OpenSubtitles' `spa`
    and `spn` one Spanish). **Only my languages** (on by default, per profile): the list keeps the
    profile's subtitle languages (the first and the second), the file's own tracks and what plays; when none of them is
    there, or subtitles are off in Settings, it shows them all. A language with one version is that track (its
    note says where it comes from when the list has more than one origin: "In the file", else the add-on's or server's
    name; then Forced, SDH, its title or release when it says more). A language with several shows their count and a
    chevron, and when one plays, the check
    and that version's note; a press opens its page ("‹ English"): its versions, the file's first, then the add-ons'
    best timed to the source that plays first (the same release group, then the same cut,
    a disc's or a service's, then resolution and frame rate, read from the source's release row and the add-on's own
    fields; the plain before SDH among equals), else in the add-ons' order. Each is named by what it is:
    "Matches this source" ("Adatto a questa fonte") on its language's best fit, Forced, SDH ("Per non
    udenti"), then the title when it says more (a file's "FORCED", "REGOLARI", "NON UDENTI" say only the kind), else
    the release it was made for in a few words ("BluRay · EXAMPLE", "WEB-DL · 1080p": never the raw file name or a
    percentage), else "File 2" among the same add-on's unnamed files, else where it comes from,
    which is its note when the list has more than one origin. The profile's language starts on its first:
    the file's own, else the best fit (a forced track only when its language has no other).
    Under a hairline, Second language (a page of the same list, once a first line shows, where the engine can: the
    tracks it can show beside the first; the second line sits just above the first), Only my languages (its switch, the same setting as Settings', only when the profile has subtitle
    languages: one press shows every language, with the remote the switch stays in view as the rows come above it),
    Appearance (a page: a sample line, then size, colour, background and position, the same setting
    as Settings') and Delay, only what the engine can change. Back (and the arrow on touch) goes from a page to the
    languages; ✕, the cover and Back on the languages close it.
  - **Speed**: one Segmented row, 0.5× 0.75× 1× 1.25× 1.5× 2×.
  - **The gear** (Playback): Picture (Fit, Stretch, Zoom), Next episode automatically and Skip
    intros automatically (the same settings as Settings › Playback, with the same names). No speed, subtitle
    look or delay.
- **Settings › Audio and subtitles** (in place of Languages): Languages (Audio language, Subtitle language: the
  languages a video starts with, each a choice sheet; once subtitles have a language, Second subtitle language, "Used
  when the first is missing", None or a language other than the first; with one, the switch Both languages at once,
  which shows it as a second line above the first where the device can; then the switch Only my languages; both
  switches only while subtitles have a language), then Subtitle appearance: a sample line over the backdrop of the
  last title Home showed, then size, colour, background and position (only those the engine can change). The app's
  language is in Appearance; Playback keeps the episodes, the stream check, trailers, the automatic pick and the quality filters.

## Menu and search

- **Phones**: a bar of four sections, Home, Browse, TV and Library, and Search apart at its end as a round button
  (iOS 26's search tab: the system's own bar on an iPhone; Material 3 on Android; the dock elsewhere). Settings is
  Home's gear. Browse is Movies and Series on one page: the words Movies | Series at its top (Word switch) are the only
  way between them (a sideways swipe scrolls a row or turns the billboard's page, never the side), each side kept where
  it was left (its filters too). TV is TV | Sport the same way: the categories under TV, the day's games under Sport;
  a category's page opens under its own bar (Back and its name), without the words.
- **Browse and Search follow one rule**: with no filter set, rows (Browse: the billboard, then its rows; Search: its
  Discover rows); once any filter or sort is chosen (Popular picked by hand too), one endless grid of what matches, no
  billboard. Clear filters × (the first chip once one is set; on phones the × alone, the set chips right after it) brings the rows back. The filter chips are the only
  way in: no Filters button. A typed query hides the chips and shows its results; the filters come back with them.
- **Wide screens and TVs**: the rail (or the Cards layout's top bar) unchanged: Search, Home, Movies, Series, TV,
  Library, Settings.
- **One search.** No page has a search of its own. Search's button (the rail's, the phone bar's, the system's search
  tab, desktop's and the web's) always searches everything, whatever page is shown, with everything's recent
  searches; pressed on a scoped Search it takes the scope away and keeps the query. A scope is a chip under the field
  that × takes away: Movies or Series (Browse's side), Channels (TV's categories; "Channels · Sport" from a category's
  page, a typed number first), My library (Library: Continue watching and every list). The scope's results come first, then one row "Also in: Series ·
  Channels" switches the scope in one tap. Each scope keeps its own recent searches.
- **Search's type switch** (the field empty): Movies | Series | Anime | Channels. Channels is the Channels scope (its recent searches, channels and programmes
  only; its chip shows once something is typed): the switch stays, the filters and Discover rows go. Movies, Series or Anime picked from Channels
  search everything again.
- **Pull down to search** (phones): a section's page pulled down from its top searches inside it (the only way in that
  scopes it): every page of a section's root, empty or not (an empty Library, a TV category's channels
  or guide) and the pages of the Library's rows, with the device's own overscroll (iOS's rubber band and a tick at the threshold, Android's stretch).
  Never in another pushed page, the player, a sheet or a dialog, and no search field or button at the top of pages. TVs and
  wide screens have no pull-down: their Search is everything's. The keyboard opens with it. Told once.

## Interaction

- **Filters are chips**: one row, a set chip selected and showing its value ("Top rated"; unset,
  its name: "Sort"); a chip with a chevron opens its choices in a centred dialog (a sheet on phones) that stays open,
  every choice applying at once. On a remote the row is one line for Left / Right even where it wraps.
- **Forms**: Return never submits. Each field's key says what it does: **Next** to the next field, **Done** on the
  last, which closes the keyboard and gives the remote's focus (or a hardware keyboard's) to the main button; only a
  search field's key reads **Search** and runs it. The main button (Add, Save, Create) is what submits, and on a phone
  it stays in view above the keyboard: a form page's bar on the keyboard (`FormPage`), a dialog's `actions` under its
  scroll. A paste never needs Return.
- **Gestures before buttons.** Phones swipe, drag, double-tap and hold; TVs move with the D-pad. No arrow, prev/next
  or page buttons for something a gesture or a key already does (the Guide scrolls in time by finger and by
  Left/Right). The player's transport is the exception: a live channel's row has the previous and next
  channel, ±10 s and play/pause, for pointers (the Magic Remote) and remotes without media keys.
- **Told once.** What a user could not guess (a gesture, a held press) is said the first time it is there, once per
  profile: the player's gestures over the first video until a tap, a held press as a tip at the bottom
  (`useHint`, `useHintToast`). A tip goes when it is closed (the ✕: a tap or a swipe down anywhere on it, a click) or
  after 8 s on screen (`TIP_S`), its line draining to the left; the time counts only while it shows. It takes that touch: nothing under it gets it. With a remote or a keyboard (TVs, the web, the
  desktop) the first key press after its first second closes it and still does its own job, Back included
  (`docs/platforms.md`). Only a tip closed or timed out is seen; one whose screen is left
  first goes with it and comes back the next time. One at a time, in the order asked, just above the bar or dock (toasts
  stack over it); never over a sheet, a dialog or the launch screen: it waits for them. A new gesture comes with its
  hint.
- **Focus** on TV is always visible from the sofa, never colour alone: the fill flip, the ring and a small growth (see
  Components). A page's action buttons (the title page's) are an icon alone at rest and, focused (or under
  a mouse), a filled rounded rectangle with the name beside the icon, 5 % larger: Seal only for what plays. In dense
  lists (the guide, channel and category lists) the focused row is inverted. A list moves only when
  the focused row is cut off, by that part, gliding unless a key is held. Never a jump: the focus moves to the nearest
  item in the key's direction, and Back always goes one step back.
- **Instant.** A key or a tap answers in the next frame; anything slower shows where it is going (skeleton, the
  pressed state). No fixed waits; nothing heavy while a key is held. Nothing waits for an animation (`docs/motion.md`).
- **A sync says how far it is** (with counts): wherever the app says a source is updating
  (its row in Sources, its page, TV before its channels, a title's Sources while its lists are not stored), one line
  "40% · Channels 120,345" (bytes for the guide), the same while it downloads and while it is stored, over a thin
  progress bar, with
  the turning ring beside the source's name, or beside the line on its page, whose title is the name
  (`ui/SyncProgress.tsx`).
- **The guide says where it comes from.** A source's page says, in one line, how many channels have programmes and
  until when ("25/294 channels · until Mon 28 Dec"), "No guide", or why the link failed ("Link not found"); whose
  guide it is stands in the Guide link's value (Provider, Playlist, Yours). Adding a source never asks for a guide
  link: the source's own comes
  by itself, a link is an extra below Add. A source with no guide says so on its row, and TV's empty guide leads to
  its guide link.
- **The next episode never interrupts.** Over an episode's credits (from the segment databases, else, or when theirs
  end past the file's end, its last 15 s when it lasts 5 min or more) it plays on, and a Next episode pill stands in
  Skip's place: alone and focused for 15 s with the HUD hidden (OK plays the next episode, Back hides it, every other
  key works as usual), then only with the HUD. Pressed, the episode left counts as watched. An episode still to air is
  never offered. The Up Next card (Play, the 10 s countdown, Cancel) opens only
  once the episode has ended, and only while it stays ended: played again later, it starts with no card.
- **Picture in picture**: a button beside Playback (a phone's header, a wide screen's icon row) where the
  build can float the picture, never by itself, never on TVs. It toggles. In the browser the browser's own window,
  with 10 s back, play/pause and 10 s forward (a live channel: play/pause) and the next and previous episodes; on
  desktop the window turns small, above other apps, at the bottom right: only the picture, and under the pointer what
  plays at the top left (the name; a series' season, episode and its name), those buttons, a title's bar (as the full
  window's), back to the full window (also Esc) and stop at the top right; a press on the picture moves it, its
  bottom-right corner sizes it. Skipping and the next episode come there too, without the pointer: over an intro, a
  recap or the credits a compact Skip pill at the bottom right (beside the bar under the pointer; Next episode over
  credits with a next one), and at the end Next episode in the middle with "10 s"; the window stays small
  and the next episode plays in it. The browser's window has no room for
  it: the end brings the page back for the card.
- **Video is bare.** Trailers and previews show only the picture: never a player's or YouTube's own bars, logos or
  buttons, and never our mark. If a platform cannot, show the still image instead. Every line of HUD text sits on the
  scrim and is Paper.

## Words

- Short, plain, in the user's language (nine: `docs/architecture.md`). Say what happened, and what to do only when it is not
  obvious; never a code.
- **A symbol, a date or one word before a sentence.** "10 Jan" beside a calendar, not "Coming on 10 January"; "−37
  min", "Off", "3 new", "40%"; a state is named ("Not updated", "Expired", "Wrong PIN"), not told. Nothing is said
  twice in one view (a kind under a source of that name, a state beside its own switch). A line that must fit fits in
  every language at 360 dp (German and French are the longest), with room for real numbers; a date has its year only when it is another year's. A one-line text
  has no full stop. What is drawn short is read whole by a screen reader (`a11y`)
- Name things the way the user does: "playlist", "source", "profile". The product is "MonkTV".
- Errors say it in words, never in red. The one-stream rule in plain help: "One stream at a time."
- A new state brings its line in every language.
- **Settings say what they do in their name**: a row's title names what it does in a few words ("Skip intros automatically",
  "Max quality", "Subtitle language"), the value on the right ("No limit", "Italiano", "Warm") or a switch, and a choice
  opens a dialog. No note repeats what the name says. A note stays only for what the name cannot say and the user would
  not guess: "Used when the first is missing" (second subtitle language), "Turns off at every start" (adult content
  with a PIN), "A source you pick yourself ignores these limits" (the automatic pick's section), "No adult content, no
  settings" (kids profile). No hints under pickers or filters, no taglines, no "what this page is".
  An empty state has its title and, only when it is not obvious, how to fill it in a few words ("Use the bookmark on a
  title's page."). A dialog keeps one line only where its action deletes something or is truly not obvious ("Its lists
  and sign-in are deleted from this device."). A credit the data's terms require is "Data: JustWatch". A setting has
  the same name wherever it shows (Settings, the player's gear). Buttons one or two words ("Save", "Remove"). Each
  language is written as its speakers write it ("Salta sigle in automatico", "Qualità massima"), not translated word
  for word.
