# Design

How MonkTV looks and behaves, on every screen and platform. Check a screen against this before it ships. The UX
follows ARVIO closely: before designing anything, read how ARVIO does it (`app/src/main/kotlin/com/arflix/tv/ui/`) and
reproduce it in our code, without its name or logo. Do better where it clearly is better; never add extras that stray
from its minimalism. These rules cover what ARVIO leaves open. How each device's ecosystem bends them (back, exit,
long press, haptics, focus, safe areas) is in `docs/platforms.md`: the app feels native on every device.

The look is **Ink & seal**. How it moves is in `docs/motion.md`. The visual spec to open in a browser is
`docs/design/ink.html`; the mark's files are `docs/design/mark/*.svg`. Where this page and the spec differ, this page
wins and the spec is fixed.

## Look

### Principles

- **Ink on paper.** Two grounds: **Paper** by day, **Night** after dark. Phones, tablets, web and desktop follow the
  system (Auto); TVs start in Night and can switch like any device. Flat colour only: no glow, glass, blur or
  gradient, except a picture's own fades (which end in the page colour) and the player's scrims.
- **One red.** Seal vermilion means three things: **Play, pressed, live**. Never selection, progress, links, errors or
  a focus ring. At rest the only red on a page is the seal glyph inside Play and a LIVE stamp.
- **Errors are never red.** The monk's One eye open and plain words carry them.
- **Content first.** Posters, backdrops and video take the space. The monk speaks only for the app (launching,
  working, empty, failing, done), never on content, and over a picture only his ring is shown.
- **One focus language per input** (see Components): ink at rest, the fill flips for focus, a stamp for press.
- **Full-strength text.** Text is Paper or Ink; secondary text is Ash or Stone-deep. Stone never sets text under 24 px.
- **Every state has a still frame.** With motion off, on an old TV or with reduced motion, each mood still reads.
- **Tokens only** (`ui/theme.ts`): no colour, radius or spacing written in a screen.

### Colour

Brand colours:

| Name | Hex | Role |
|---|---|---|
| Night | `#0F0D0B` | Night page; the player's ground in every theme; text on Seal |
| Ink | `#1B1713` | text and the mark on Paper; Night's surfaces |
| Raised | `#2A241F` | Night's raised fill: TV controls at rest, disabled, fields |
| Stone | `#7A7166` | glyphs at rest, hairline art, text of 24 px and up only |
| Ash | `#A39A8E` | secondary text on Night |
| Stone-deep | `#6B6359` | secondary text on Paper |
| Paper | `#F2EBDD` | Paper page; text, the mark and the focus ring on Night |
| Sheet | `#FAF6EE` | Paper's surfaces |
| Well | `#E8E0D0` | Paper's raised fill: TV controls at rest, disabled, fields, skeletons |
| Seal | `#E0432A` | the accent: Play, live, focus on what plays, the mark's seal |
| Seal-deep | `#B5321B` | pressed fills (Paper label) |

Roles (the `ui/theme.ts` field in brackets; new fields are marked new):

| Role | Night | Paper | Used for |
|---|---|---|---|
| page (`ink`) | Night | Paper | page background |
| surface (`stone`) | Ink | Sheet | sheets, dialogs, toasts, the dock, Lines, the TV drawer |
| raised (`card`) | Raised | Well | TV controls at rest, disabled fills, text fields, chips at rest on TV |
| text (`bone`) | Paper | Ink | all text, icons in buttons |
| text2 (`ash`) | Ash | Stone-deep | secondary text |
| glyph (new) | Stone | Stone | icons at rest (rail), the off switch knob |
| solid / onSolid (new) | Paper / Night | Ink / Paper | Play at rest on touch, focus fills on TV, inverted rows |
| ring (new) | Paper | Ink | focus rings |
| line (`hairline`) | Paper 12 % | Ink 14 % | hairlines, card and sheet edges |
| line2 (new) | Paper 24 % | Ink 26 % | secondary button and quality chip edges |
| wash (new) | Paper 6 % | Ink 4.5 % | mouse hover, secondary button fill (touch), past guide cells |
| washHi (`cardFocus`) | Paper 12 % | Ink 9 % | selected chip or segment, the on-air guide cell |
| accent (`accent`) | Seal | Seal | see "One red" |
| pressed (`accentHi`) | Seal-deep | Seal-deep | every pressed fill |
| onAccent (`onAccent`) | Night | Night | labels on Seal (pressed labels on Seal-deep are Paper) |
| cover (`dimK`) | Night 72 % | Ink 38 % | behind dialogs and sheets |

- **The player** (`media`) is always Night: Paper text, Night scrims, letterbox Night.
- **Retired**: `ember`, `emberFill` (live is Seal, errors are words), `glowRgb`, `glowK`, `cardHi`, `glass`,
  `PageGlow`, `accentFill()`'s gradient (fills are flat) and every accent tint used for selection.
- **Brand colours kept outside the palette**: IMDb's badge (`#F5C518` on black), QR codes black on white, avatars.
- **Pure black** (Settings › Appearance, Night only): the page becomes `#000000`; every other token stays.

Contrast (WCAG 2; `test/theme.test.ts` gates text ≥ 4.5 and rings, progress and UI shapes ≥ 3 for every ground):

| Pair | Ratio | Pair | Ratio |
|---|---|---|---|
| Paper on Night / Ink / Raised | 16.35 / 15.02 / 12.92 | Ink on Paper / Sheet / Well | 15.02 / 16.53 / 13.58 |
| Ash on Night / Ink / Raised | 6.99 / 6.42 / 5.52 | Stone-deep on Paper / Sheet / Well | 4.98 / 5.48 / 4.50 |
| Stone on Night / Ink (glyphs) | 4.05 / 3.72 | Stone on Paper / Well (glyphs) | 4.04 / 3.65 |
| Night on Seal (labels) | 4.62 | Paper on Seal-deep (pressed labels) | 5.15 |
| Seal on Night / Raised (shapes) | 4.62 / 3.65 | Seal on Paper (shapes) | 3.54 |
| Paper on Night 80 % over white (HUD) | 9.07 | Paper on Raised 92 % over white (LIVE behind) | 10.12 |
| Paper 45 % on Night (Top 10 numerals, decoration) | 3.99 | Paper on Paper 12 % on Night (on-air cell) | 12.43 |

Never: Seal text on Ink (4.25) or on Paper (3.54); Ash in the player (3.88 on a scrim over a white frame); Stone text
under 24 px; Paper on Seal (3.54) except icons and labels of 19 px bold and up.

### OWNERS' DECISION: theme families, Pure black and accents

Today: 7 families × dark/light (+ Pure black), 6 accents. A user accent would change what red means. Every option
stays on every device either way (Settings › Appearance and the guided setup's look step, TVs included).

**Recommended: A, "one seal, four grounds".** Mode (Auto, Day, Night) and Pure black stay. The 7 families become 4
grounds with plain names; text tokens, Seal and shapes are shared. The accent picker goes and saved accents are
ignored, without a prompt. Migration: Navy → Indigo; Graphite, Nord → Graphite; Forest, Ocean → Moss; Ember, Rosé →
Warm. `theme.test.ts` goes from 7 × 6 × 2 × 2 to 4 × 2 × 2. Defaults: Warm, Auto on phones, web and desktop, Night on
TVs.

| Ground | Night page / surface / raised | Paper page / surface / raised | Lowest text ratio |
|---|---|---|---|
| Warm (default) | `#0F0D0B` / `#1B1713` / `#2A241F` | `#F2EBDD` / `#FAF6EE` / `#E8E0D0` | Stone-deep on Well 4.50 |
| Indigo | `#0C1018` / `#181C24` / `#272B32` | `#E9EDF1` / `#F6F8F9` / `#DFE3E7` | Stone-deep on raised 4.58 |
| Moss | `#0D110E` / `#191D19` / `#272B28` | `#E6EBE4` / `#F5F7F4` / `#DEE3DD` | Stone-deep on raised 4.55 |
| Graphite | `#0E0E0F` / `#1A1A1B` / `#292929` | `#EDEDEB` / `#F8F8F7` / `#E3E3E1` | Stone-deep on raised 4.60 |

The other grounds are derived from their page tones: Night surface = 5.3 % and raised = 12 % of the way to the Paper
page; Paper surface = 60 % towards white, raised = 4.5 % (Moss 3.5 %) towards Night. Ash on every raised ≥ 5.15.

**Alternative: B, "grounds + four pigments".** A, plus a Pigment picker that recolours only the accent role (Play,
focus on what plays, pressed, live, NOW): Vermilion `#E0432A` (Night label 4.62), Ochre `#D99A2B` (7.95), Pine `#3E9C74`
(5.74), Cobalt `#5B7FD6` (5.04); saved accents map to the nearest (gold → Ochre, green → Pine, blue and violet →
Cobalt, rose and orange → Vermilion). The mark, the app icon and the splash stay vermilion. Cost: the app's red no
longer matches the logo's, and the test matrix doubles again. A can grow into B later without a migration.

Both retire the per-family corners, glows and glass. Until the owners decide, build the Warm ground with Mode and Pure
black; the ground and pigment pickers follow the decision, logged in `docs/decisions.md`.

### Type

| Variant | TV px (1080p) | Phone pt | Font | Line height | Notes |
|---|---|---|---|---|---|
| display | 64 | 30 | Fraunces 700 | 1.1 | tracking −1.5 %: billboard and title page names |
| title | 40 | 22 | Fraunces 600 | 1.15 | page and dialog titles |
| heading | 30 | 17 | Fraunces 600 | 1.25 | row and section headings |
| body | 24 | 15 | sans 400 | 1.45 | |
| caption | 22 | 13 | sans 500 | 1.35 | facts, guide cells, notes |
| label | 20 | 11 | sans 600 | 1.3 | TV: sentence case, tracking 2 %. Phone: capitals, tracking 12 % |

- **Fraunces only at 28 px and up on TV, 17 pt and up on phones**; below that, the sans. Static instances at their
  default axes (no `opsz`, `SOFT` or `WONK` settings), so every build draws the same letters.
- **The sans** is Onest on web, desktop and TVs (static woff2 + woff per weight on TVs, as today) and the system font
  on iOS, Android, Apple TV and Vega, as today.
- **Fraunces files**: `@fontsource/fraunces` 5.3.1, static woff2 + woff for 600 and 700, Latin and Latin Ext (latin
  700: 18.2 KB woff2, 22.5 KB woff), loaded on TVs as Onest is (woff for Chromium 38). Native bundles the two TTFs with
  the `expo-font` config plugin; Vega needs its own way, to find. `fontsReady` waits for Fraunces 700 too, within its 1 s.
- **TV text never goes under 20 px.** Wide screens other than TVs use the TV scale scaled to the viewport (today's
  `WIDE` table); `ui/theme.ts` keeps one `fontFamily` per role (`display` for Fraunces, `text` for the sans).
- **Numbers**: tabular figures in the HUD, the guide and sync lines. Top 10 numerals: Fraunces 700, Paper 45 % at rest,
  Paper when their card is focused.
- One line of help at most under a title.

### Texture

- **Grain**: one pre-rendered 240 px tile (3 % warm noise), baked into the page background under the content, never an
  overlay above scrolling content and never a live filter. Paper ground only; off on `low` devices (< 1.75 GB), on
  every TV, in Night and Pure black, and in the player.
- **Poster mount** (Paper ground on phones, tablets, web and desktop): a 3 pt Sheet border plus a 1 px Ink 14 %
  hairline, drawn as borders of the poster's own view: no shadow, elevation or extra layer. Night and every TV: no
  mount, a 1 px line hairline. It ships only after `pnpm perf`'s gate (p90 ≤ 50 ms at 1×) passes on a low-end Android
  build.
- **Brush marks are static images**: the section rule under page titles on phones and desktop (a 1 px hairline on TV),
  the dry-brush head of progress fills, the short stroke under the current dock tab and beside the current rail icon.
  No animated path, mask or filter anywhere.

### Icons

- Today's set (`ui/Icon.tsx`, 24 grid, 2-unit round strokes, fills for transport and `-on` states) stays. Icons take
  the text colour of what holds them; on the rail they rest in glyph (Stone) and the current section is text (Paper /
  Ink).
- **The seal glyph** (`mark/seal-glyph.svg`): a near-square stamp (−3°) with the Play cut out. It is the icon of every
  action that starts watching (Play, Resume, Play now, an episode's play) in Seal; on a Seal or Seal-deep fill it
  takes the label colour. The transport's play/pause toggle keeps the plain triangle and bars.
- **Live**: the playing bars and the live square (a seal glyph without the Play, 8 pt / 12 px) are Seal.
- No other coloured icon. Watched is a check in a solid disc (text colour), never red.

### The mark

One brush ensō that is a monk's shaved head; two closed lids; on the forehead a carved vermilion seal with the Play
cut out. Files in `docs/design/mark/`, all in a 200-unit box, Ink `#1B1713` and Seal: on Night swap Ink for Paper; the
seal stays Seal.

- **Layers** (ids in the files): `enso`, `lids` / `eyes` / `lid-left` + `eye-right`, `seal`, `arc` (Drawing only).
  The seal is centred on (100, 79), rotated −3°.
- **Masters by rendered size**: brush ≥ 120 px (`brush-*.svg`: splash, store art, banners), mid 49–119 px
  (`still.svg` and the moods), small 29–48 px (`small-*.svg`: heavier ring 12.5 %, flat stroked lids, square stamp),
  and ≤ 28 px no face: the ring alone (`ring.svg`, Drawing) or the monk carved into the seal (`carved.svg`, icons).
- **Seal states**: inked (Seal); **uninked** (`empty.svg`: frame and carved border, no Play) when there is nothing to
  play yet; **Stone** (`refused.svg`) when nothing can play; **absent** while Drawing, so the loader is never the logo.
  The seal is always a near-square stamp, never a dot or a circle, and gains a carved inner border only when it is
  drawn 40 px or larger (`seal.svg`).
- **Wordmark** (`wordmark.svg`): "Monk" in Fraunces 700 (outlined) and **TV carved in a square hanko**: side 0.62 em,
  0.12 em after the k, bottom on the baseline, −3°; `tv-seal-small.svg` (no inner border) when the hanko is under
  40 px. Below a 20 px font size, the mark alone. Lockup: the mark 1.67 em tall, 0.33 em before the word.
- **App icon** (`icon.svg`): Ink tile, Paper monk Still at 82 %, small master for 29–48 px tiles, `carved.svg` for 16
  and 24 px. iOS light: Paper tile, Ink monk. tvOS layers: Night ground, ring, lids, seal. The vermilion carved tile is
  a candidate alternate icon.
- **Never**: recolour, glow, shadow or outline the mark; rotate it; round the seal; show eyes under 29 px; put a seal
  on the Drawing mood; put the monk on content or over a playing picture; more than one monk per screen.

### Moods and states

| Mood | Drawing | Means |
|---|---|---|
| **Still** | lids closed, seal stamped | nothing is asked of you: idle, empty, the app icon |
| **Drawing** | ring at 20 % with a turning arc, lids closed, no seal | the app is working: opening, syncing, searching |
| **One eye open** | left lid, right eye open, seal | something went wrong. With the ring turning: trying the next one. Static: your turn |
| **Awake** | both eyes open (ink almonds), seal | ready, playing, done, pressed |

He is Awake at every Play, every success and the end of launch, so he reads as a player. Over video only the ring is
shown. Sizes are phone pt / TV px.

| State | Where | Mood · size · words |
|---|---|---|
| Launch | OS splash (native), `#splash` (web, desktop, TVs) | Still lockup on Night, same image sizes as today, no words. Web and TVs draw it (motion.md); old TVs show it still |
| Boot hand-off | `platform.ready()` | Awake as the splash fades over the first screen, no wait; motion off: a cut |
| Guided setup | `Setup.tsx` | Sources step: Still 72/120 over "Monk TV plays what you bring." / "Add a playlist, a server or an add-on." Done: Awake 96/160 with the launch draw, "Ready. Press Play on anything." |
| No sources | TV section, title page's add-a-source sheet, the player's `no-sources` | `EmptyState`'s tile becomes the empty mark 88/176: "Nothing to watch yet" / "Add a playlist, a server or an add-on." [Add a source] |
| Syncing | `SyncLine`, `SyncNote` | words unchanged ("Channels 120,345 / 300,000 · 40%"); the ring 16/24 beside the source's name; bar text-coloured on a Stone 32 % track |
| Opening | player `working` | the title's clear logo and its pulse, as ARVIO; without one, Drawing 64/112, "Opening" |
| Trying the next source | player, between candidates (`not-found`, `unsupported`, no answer) | One eye open with the ring turning, 29/48, for 3.5 s: "{source} didn't play this. Trying {next}…". Never for `refused`, `busy` or `offline`: the walk stops there. Needs the play store to expose the failed candidate (e.g. `retry?: { from }`) |
| Searching sources | title's Sources sheet | the ring 40/64 over "Searching your sources: 2 of 5 done"; a group's own ring 14/24 |
| Nothing found | Search; Sources sheet | Search: the line only, as ARVIO. Sheet: Still 48/72 over "None of your sources has this." |
| Offline | Home and Browse's `catalogFailed` line | One eye open 29/48 before "You're offline. Check the connection, then open Home again." |
| Buffering | player | the ring only, Paper, 40/72, on a Night 60 % disc (Paper on it over a white frame: 4.30), the phone's tap target kept; after 3 s "Waiting for the stream…" on a scrim |
| Playback error | player failure card | refused mark (One eye open, Stone seal) 64/112; no red; the focused action fills as usual. `refused-shared` and `in-use`: "One stream at a time: stop it on the other device, or wait a few seconds, then try again." |
| Account in use | `InUseDialog` | One eye open 48/72 in its head; caption "One stream at a time." |
| Playing | first frame | the opening mark (if shown) wakes and the seal stamps as the card fades; every Play press stamps its glyph |
| Up Next | `UpNext` card | no mark; "Next episode · Starts in 8 s"; Play now is Seal-filled when focused, with the seal glyph |
| Success toast | "Source added", "Row added", "PIN saved" | Awake 28/40 (small master) beside the text |
| Error toast | | One eye open 28/40; info toasts ("Removed") carry no mark |
| Profile pick | `Profiles.tsx` | lockup 22/30 tall above "Who's watching?"; it wakes on a pick; Drawing ring 24/40 under the avatar after 200 ms |
| Exit dialog | Samsung, LG, Hisense | Still 64/96 above "Leave Monk TV?" (he closes his eyes as it opens); [Cancel] focused, [Exit] |
| Crash | `Crash` boundary | One eye open 88/176, words unchanged |
| No mark | tips, PIN and lock, skeletons, a list's own empty state (Library), cards, rows, the guide, the HUD | a list's empty state keeps ARVIO's icon disc: raised fill, line edge, text-coloured icon |

### Components

Focus by input:

| Input | Rest | Focus | Pressed | Ring |
|---|---|---|---|---|
| Remote (every TV) | raised fill + line edge; never solid-filled | fill flips to solid with an onSolid label; on what plays, Seal with a Night label; controls ×1.03, cards ×1.05; dense rows invert | Seal-deep, Paper label, 100 ms | 3 px at a 4 px gap, ring colour; cards: ring + lift, no flip |
| Keyboard (web, desktop) | as touch | ring only, on `:focus-visible` | Seal-deep | 2 px at a 2 px gap |
| Touch (phones, tablets) | solid Play with the seal glyph; others as below | none | Seal-deep + ×0.97 (a hold: iOS sink 0.95 + impact haptic; Android ripple Ink / Paper 12 %) | none |
| Pointer on a TV (webOS, Tizen, VIDAA) | as remote | hover moves focus; the fill flip stays, the ring hides while the pointer shows | Seal-deep | hidden while the pointer shows |

Mouse hover (`(hover: hover) and (pointer: fine)`) is a wash, never a ring. Paper on a TV inverts the remote model:
rest Well, focus Ink with Paper text and an Ink ring. Disabled controls stay focusable and readable (≥ 3:1 for their
label, measured 4.50–5.52).

| Component | Rest | Focus (remote) | Pressed | Selected / on | Disabled |
|---|---|---|---|---|---|
| Play button (`Button` primary with the seal glyph, `ActionPill` Play) | touch: solid, seal glyph Seal; TV: raised, line edge, Paper label, seal glyph Seal | Seal fill, Night label and glyph, ring, ×1.03 | Seal-deep, Paper label | | raised, text2 label, Stone glyph |
| Primary (`Button` primary) | touch: solid; TV: raised + line2 edge | solid, ring, ×1.03 | Seal-deep | | as Play |
| Secondary (`Button`) | touch: surface + line2 edge; TV: raised + line edge | solid, ring, ×1.03 | Seal-deep | | as Play |
| Danger (`Confirm`) | the confirm dialog's action, as a primary (never red); its words say what is lost | solid | Seal-deep | | |
| Icon button | touch: surface disc + line edge; over video a Night 55 % disc | solid disc, ring | Seal-deep disc, Paper glyph | text-coloured glyph on washHi | text2 glyph |
| Title page action (`ActionButton`, keys) | the icon alone, text colour | a filled rounded rectangle with the name: Seal for what plays, solid for the rest; ring; ×1.05 | Seal-deep | | |
| Action tile (touch) | wash disc + caption | | Seal-deep disc | solid disc, onSolid icon (Watchlist on) | |
| Chip / filter | wash; TV raised | solid, ring | Seal-deep | 1.5 px text-coloured edge + washHi, its value as label ("Top rated") | text2 |
| Quality / certification chip | line2 edge, caption, text2 | | | | |
| LIVE stamp | at the live edge: Seal fill, Night "LIVE", radius 2, −2°. Behind live: Raised 92 % fill, 0.12 em Seal frame, Paper label, beside "−0:42" | | | | |
| Card / poster | art, radius print, line edge (mount on Paper, see Texture) | ring + ×1.05; TV opens at rest into its 16:9 card as today | ×0.97 | Watched check disc | |
| Episode row | still + title | ring + ×1.05 and a small static seal on the still (OK plays) | ×0.97 | progress | |
| Line (settings row) | surface + line edge, radius panel | solid fill, onSolid text, ring; no lift | Seal-deep | check in text colour; Switch | text2, still focusable |
| Dense row (guide, channel and category lists) | flat, no edge | inverted: solid fill, onSolid text (playing bars turn Seal-deep, 5.15); snaps while a key is held | | current category: washHi | |
| Guide cell | past and next: wash + line edge; on air: washHi with a text-coloured progress | inverted, as dense rows | | | |
| NOW and now-line | NOW: Seal stamp, Night numerals, −2°; now-line 2 px Seal | | | | |
| Segmented | track wash + line edge | option: solid, ring | Seal-deep | chosen: surface pill + 1.5 px text edge, text colour; others text2 | |
| Switch | on: solid track, onSolid knob; off: washHi track + line2 edge, glyph knob. iOS: system switch tinted Ink / Paper; Android: M3 in the same colours | ring | | | text2 |
| Text field | raised, placeholder text2 | ring; typing: surface fill and a 1.5 px text-coloured edge | | | |
| Progress (resume, sync, Up Next) | text-coloured fill with a dry-brush head on a Stone 32 % track | | | | |
| Seek bar | Paper on Paper 24 %, buffered Paper 30 % | the knob appears: a Seal square, 4 px Paper edge, −3°, the time above it | | | |
| Live progress | Paper fill, a 5 px Seal tick at now | | | | |
| Back to live | raised | solid (Paper), ring | Seal-deep | | |
| Sheet / dialog | surface + line edge, radius panel (sheets 24, iOS 26 glass 34), cover behind | | | | |
| Toast | surface pill + line edge; success and error carry the small mark | | | | |
| Tip | surface, text-coloured bulb, label and draining line | | | | |
| Rail | icons glyph-coloured | the item fills solid, ring | | current: text colour + a short vertical brush mark | |
| Dock, tab bar | surface pill + line edge; iOS 26 system bar tinted Ink | | | current: text colour + a short brush stroke under the label | |
| Reorder row | surface, number in a raised square | | held: the number becomes a small Seal stamp (−3°), 'select' haptic on drop | | |
| Skeleton | Night: Ink boxes; Paper: Well boxes; one pulse per group | | | | |
| Title note ("12 mar", "No source") | Night 85 % pill, Paper caption, bottom left of the art | | | | |

**Surfaces without blur**: page, surface, raised, the cover and the player's scrims are flat fills. iOS 26 Liquid
Glass stays only on the system bars and on controls over video (platform `Surface`), tinted Ink.

**Shape**: one for every theme. Radii: print (posters, stills) 6 px TV / 4 pt phone; controls 22 % of their height;
stamps 1–2; panels 16 px / 12 pt; chips 6; sheets 24. Spacing unchanged: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64
(gutter 64 px TV / 16 pt phone). `lift` and `ringRoom` keep today's values.

## Layout

- **Centred.** Single-purpose pages (setup, sign-in, dialogs, empty states, forms on wide screens) sit in a centred
  column with a title on top. Phones use the full width.
- **Content first.** Posters, backdrops and video take the space; chrome stays small and fades while watching.
- **Choices and confirmations are centred dialogs**, as ARVIO (about 230 dialogs, a handful of side panels). A side
  panel only where what is behind it must stay visible: over a playing video (tracks, episodes, sources, the live
  channel list), or the title page's source list.
- **One primary button** per view, on the right of a secondary one on wide screens, full width at the bottom on
  phones. The title page follows ARVIO: Play first, then the other actions; on touch Play and Sources share a row.
- **Card notes.** A title's card says one thing at the bottom left of its art, in a small Night pill: the date of a
  release still to come ("12 mar", with the year when it is not this one; ARVIO's card date), else "No source" when
  none of the user's sources has it. Nothing on Continue watching or channels; an opened TV card has it top left. An
  add-on or a server is asked only about the title the user rests on (a TV card focused at rest, a held card, the
  title page): scrolling never sends a request.

## Menu and search

- **Phones**: a bar of four sections, Home, Browse, TV and Library, and Search apart at its end as a round button
  (iOS 26's search tab: the system's own bar on an iPhone; Material 3 on Android; the dock elsewhere). Settings is
  Home's gear. Browse is Movies and Series on one page: a Film | Series switch in its header, a sideways swipe between
  them, each side kept where it was left.
- **Wide screens and TVs**: the rail (or the Cards layout's top bar) unchanged: Search, Home, Movies, Series, TV,
  Library, Settings.
- **One search.** No page has a search of its own. Search starts where it was opened, as a chip under the field that ×
  takes away: Movies or Series (Browse's side), Channels (TV; "Channels · Sport" in a category, a typed number first),
  My library (Library), everything from Home, a title or a person. The scope's results come first, then one row
  "Also in: Series 3 · Channels 2" switches the scope in one tap. Each scope keeps its own recent searches.
- **Pull down to search** (phones): a section's page pulled down from its top opens Search, scoped to it, with the
  device's own overscroll (iOS's rubber band and a tick at the threshold, Android's stretch). Never in the player, a
  sheet or a dialog, and no search field or button at the top of pages. Told once.

## Interaction

- **Filters are chips** (as ARVIO's Discover): one row, a set chip selected and showing its value ("Top rated", not
  "Sort"); a chip with a chevron opens its choices in a centred dialog (a sheet on phones) that stays open, every
  choice applying at once. On a remote the row is one line for Left / Right even where it wraps.
- **Gestures before buttons.** Phones swipe, drag, double-tap and hold; TVs move with the D-pad. No arrow, prev/next
  or page buttons for something a gesture or a key already does (the Guide scrolls in time by finger and by
  Left/Right). The player's transport is the exception, as ARVIO's: a live channel's row has the previous and next
  channel, ±10 s and play/pause, for pointers (the Magic Remote) and remotes without media keys.
- **Told once.** What a user could not guess (a gesture, a held press) is said the first time it is there, once per
  profile: the player's gestures over the first video until a tap, a held press as a hint at the bottom
  (`useHint`, `useHintToast`). A new gesture comes with its hint.
- **Focus** on TV is always visible from the sofa, never colour alone: the fill flip, the ring and a small growth (see
  Components). A page's action buttons (the title page's, as ARVIO's) are an icon alone at rest and, focused (or under
  a mouse), a filled rounded rectangle with the name beside the icon, 5 % larger: Seal only for what plays. In dense
  lists (the guide, channel and category lists) the focused row is inverted, as ARVIO's guide. A list moves only when
  the focused row is cut off, by that part, gliding unless a key is held. Never a jump: the focus moves to the nearest
  item in the key's direction, and Back always goes one step back.
- **Instant.** A key or a tap answers in the next frame; anything slower shows where it is going (skeleton, the
  pressed state). No fixed waits; nothing heavy while a key is held. Nothing waits for an animation (`docs/motion.md`).
- **A sync says how far it is** (as ARVIO's playlist load, with counts): wherever the app says a source is updating
  (its row in Sources, its page, TV before its channels, a title's Sources while its lists are not stored), one line
  "Channels 120,345 / 300,000 · 40%" (the total only when known; bytes for the guide) over a thin progress bar, with
  the turning ring beside the source's name (`ui/SyncProgress.tsx`).
- **The guide says where it comes from.** A source's page says, in one line, whose guide it uses (the provider's, the
  playlist's, the user's link), how many channels have programmes and until when, or that it has none, or why the
  link failed, with one line on what a guide is. Adding a source never asks for a guide link: the source's own comes
  by itself, a link is an extra below Add. A source with no guide says so on its row, and TV's empty guide leads to
  its guide link.
- **Video is bare.** Trailers and previews show only the picture: never a player's or YouTube's own bars, logos or
  buttons, and never our mark. If a platform cannot, show the still image instead. Every line of HUD text sits on a
  Night scrim of at least 80 % and is Paper.

## Words

- Short, plain, in the user's language (English and Italian). Say what happened and what to do, never a code.
- Name things the way the user does: "playlist", "source", "profile".
- Errors say it in words, never in red. The one-stream rule in plain help: "One stream at a time."
