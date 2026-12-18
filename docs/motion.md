# Motion

How MonkTV moves, on every build. What things look like is in `docs/design.md`; the animated spec is
`docs/design/ink.html` (its live mark uses the same technique as the app). The kit is `ui/motion.tsx` over the
platform's `animation` kit (CSS on the DOM builds, `Animated` on the native driver elsewhere,
`docs/architecture.md`).

## Principles

- **Six verbs**: wipe, draw, stamp, wake, bleed, stroke. Anything else moves as today (press, lift, fades, sheets).
- **Only opacity and transform** (translate, scale, scaleY, rotate). Every moving part is a `View` holding a static
  drawing; no SVG attribute is ever animated (no `d`, `strokeDashoffset`, mask or filter), so the native driver runs it
  and any svg port (Vega's included) draws it. No filter is drawn at all: the first board's bleed is baked into the
  mark's shapes (`docs/design.md` › Texture).
- **A mood is a drawing.** Motion only joins two drawings; with motion off they swap at once and still say the same.
- **Short and enter-only.** Every transition is 300 ms or less, except the first board's 320 ms stamp (the wipe is two
  of them back to back, 570 ms); loops aside. Closing, popping and unmounting are instant, except overlays: a sheet
  slides off, a dialog or a toast fades out, and nothing waits for them.
- **Nothing waits for an animation.** No fixed waits: when the state changes mid-motion, the new state shows at once.
- **One loop on screen**, plus one skeleton group. `useSpin` shares one loop per lap length (one `Animated.Value` on
  native; on the DOM one keyframe style, all rings in phase), so any number of rings counts as one loop. On TVs at
  most 3 rings turn; the others show the pose. Loops stop when the app is hidden and while a picture plays.
- **Off** with Settings › Animations off and on `lowEnd` devices: webOS ≤ 6 (Chromium ≤ 79), Tizen < 6.5, VIDAA
  (Chromium ≤ 88), native < 1.75 GB (`platform/src/{webos,tizen,vidaa}.ts`, `common.ts`). Vega counts as `lowEnd` for
  motion until the verbs are measured on a Fire TV Stick 4K Select (its platform stays `lowEnd: false` for the rest;
  `vega/index.ts` passes `lowEnd` and `clips: false` to the kit). Reduced motion keeps only fades.

## Tokens (`theme.motion`)

Durations (ms; hero, wipe and wash are the platform kit's own):

| Name                                | ms              |
| ----------------------------------- | --------------- |
| lids (the lids' fade)               | 80              |
| press                               | 100             |
| fast (focus lift, bleed)            | 140             |
| eyes                                | 160             |
| fade                                | 180             |
| enter (dialogs, sheets, rows)       | 220             |
| exit (a sheet sliding off)          | 200             |
| open (TV card opening, word stroke) | 280             |
| hero (billboard crossfade)          | 300             |
| stamp (the first board's)           | 320             |
| wipe                                | 570 (270 + 300) |
| lap                                 | 1400            |
| wash (skeleton pulse)               | 1400            |

Curves:

| Name     | Curve                               | For                                                           |
| -------- | ----------------------------------- | ------------------------------------------------------------- |
| linear   | `linear`                            | the lids' fade                                                |
| MOVE     | `cubic-bezier(0.2, 0, 0, 1)`        | state changes (focus, press, bleed)                           |
| ENTER    | `cubic-bezier(0.05, 0.7, 0.1, 1)`   | what arrives (eyes, dialogs, toasts)                          |
| EXIT     | `cubic-bezier(0.3, 0, 0.8, 0.15)`   | what leaves (a sheet sliding off: M3's emphasized accelerate) |
| WIPE_IN  | `cubic-bezier(0.4, 0, 1, 1)`        | the wipe's first half                                         |
| WIPE_OUT | `cubic-bezier(0.25, 0.5, 0.25, 1)`  | the wipe's second half, the brush lifting                     |
| STAMP    | `cubic-bezier(0.3, 1.6, 0.5, 1)`    | the stamp, the first board's: lands with an overshoot         |
| LAP      | `cubic-bezier(0.45, 0.05, 0.35, 1)` | each lap of the Drawing arc                                   |

`pressDelay` 80, `longPress` 500 and the key-rest timings stay as today; a list rests 250 ms after its last scroll
(`viewRestMs`: the cards in view then warm their title page).

## Kit additions

Change the `AnimationKit` JSDoc in `packages/platform/src/types.ts` in the same commit.

- `useFrom(from, ms, delay?, curve?)` and `useTo` take a curve by name: `'enter' | 'exit' | 'move' | 'stamp' |
  'wipeIn' | 'wipeOut' | 'lap' | 'linear'`, mapped to CSS `cubic-bezier` strings on the DOM and `Easing.bezier` on native, so
  neither kit imports the other's types. Every duration stays ≤ 320 (`MAX_MS`, the stamp).
- Per-key timing comes from nesting views, never a per-key API: lids and eyes are separate views (the lids fade in 80
  linear while the eyes grow in 160 ENTER); the Play's opacity and scale share one 320 STAMP transition, and the Seal
  view of the Play has its own 160 linear fade, opacity only, used when he leaves One eye open for a mood with the red
  Play (Awake or Still).
- `MotionValues` gains `rotate` (degrees) and `scaleY`, in both kits' `frame()` and `styleOf()`; `transformOrigin` is
  a static style.
- `useSpin(active, lapMs)`: one shared rotation loop per lap length (native `Animated.loop`; DOM keyframes). It stops
  when `active` is false, when the app is hidden and under reduced motion.
- `useSweep(deg, from?)`: the ensō's two half-disc clips held at `deg` (0–360) from the brush start; a larger `deg`
  turns them there, a smaller one snaps, and `from` at mount turns from there (the wipe: 0 → 360). The whole ring
  turned is the wipe below (270 + 300); any other turn is a third drawn, 240 ms WIPE_OUT split between the halves by
  angle (`sweepLegs` in `platform/src/common.ts`). At 360 once there it unmounts its clips and leaves the plain
  layer. Off and reduced: the clips held at `deg` as static views, so every third still shows.
- `animation.clips`: whether nested `overflow: hidden` clips rotated children; false on Vega until verified. When
  false, `useSweep` shows the whole ensō at every angle (the wipe a 180 ms fade of it).
- `usePressed` gains a key path: `onEnterPress` sets pressed and `onEnterRelease` clears it, with no minimum duration.
- `ui/Mark.tsx` (not `Logo.tsx`, which is the title-logo slot): `<Mark mood size />` stacks the layers of the one drawing
  in `docs/design/mark/` as absolutely positioned views in the 200-unit box, only scaled to `size`, with one set of
  origins (`docs/design.md` › Layers). Moods change which layers show; the verbs below move them. The Play
  follows the mood (`docs/design.md` › Eyes and Play): it is two stacked views of the same triangle, Stone under Seal,
  and only the Seal view's opacity changes.

## The verbs

- **Wipe**: an empty state the first time it mounts in a session; held and drawn by thirds, the first run's ring
  (`useSweep`: Name 120°, Avatar 240°, List whole; a third drawn in 240 WIPE_OUT, split between the halves by angle).
  The ensō is revealed clockwise from its brush start, 293° clockwise from 12 o'clock (where the first board's ink first
  touches, (38.4, 73.3)): two half-disc clips, each a rotor turning 0 → 180° with the ensō counter-rotated inside it.
  Half 1 270 WIPE_IN, half 2 300 WIPE_OUT after it. Nested `overflow: hidden` views + rotate (native: one value, two
  clamped interpolations; DOM: two CSS animations). Off: the full ensō.
- **Draw**: Drawing, work running for more than 400 ms (opening, sync, search, buffering, the profile switch). The
  arc (the ensō's own first third, as the board's draw left it at 34 %) turns 0 → 360° about (100, 100), over the static ensō at 20 % (over video too, on its scrim disc), 1400 per lap, LAP, infinite; hidden at once when the work ends, never finishing its lap. `useSpin`: one rotating view. Off: the
  pose (`drawing-pose.svg`: the ensō ⅞ drawn from the brush start, lids, no Play).
- **Stamp**: the Play is inked when he lights up at launch (over the Stone one) and on the first frame after Opening, as the first board
  stamps it: opacity 0 → 1 and scale 1.7 → 1 together, 320 STAMP (opacity clamps at 1 through the overshoot), no turn.
  Origin the board's (110, 79), right of the Play's centroid. As he wakes into Home after the first run, the same.
  The first run's Avatar preview is stamped as the profile's own seal: the new picture over the old, opacity 0 → 1 and
  scale 1.15 → 1 together, 220 STAMP from its centre (never the Play's 1.7: it never leaves its place); a new choice
  mid-stamp starts its own.
  Off: the Play shown.
- **Wake**: to Awake or One eye open (the first frame, the end of launch, the boot hand-off, each new source tried).
  The first board's lids give way to their domed eyes. Lids: opacity 1 → 0, `lids` 80 linear. Eyes: opacity 0 → 1,
  scaleY 0.2 → 1, 160 ENTER, from each eye's centre: (78.5, 119) / (120.5, 119). Back to Still
  (the exit dialog): a 120 ms crossfade, no scale. One eye open re-opens its eye from 0.2 for each source tried. Off:
  an instant swap. The Play's colour: going to One eye open, the Seal view hides at once and the Stone Play shows;
  One eye open going to Awake or Still with a Play shown, the Seal view fades back in over the Stone one,
  opacity 0 → 1, 160 linear with the eyes or lids, no stamp and no filter or colour animation. Where no Play was shown (while the ring
  turns) it stamps as usual. Off: an instant swap.
- **Bleed**: focus on a TV control or a keyboard-focused button (never a touch press). The new fill appears at once at
  scale 0.94 and grows to 1 in 140 MOVE, under the label, so the label never sits on the old fill; the ring appears at
  once, never animated; unfocus is instant. Off: the fill at once.
- **Stroke**: progress heads and the Up Next bar: the dry-brush head is a static cap image (`brush/cap.svg`); the Up
  Next bar shrinks once a second, as today.

## Sequences

- **Launch**: he is off with his eyes closed, then wakes up. First frame (the OS splash on iOS,
  Android and tvOS; `#splash` on web and TVs): the app icon's drawing on Night, off (ensō and lids at .4, the Play
  Stone). He stays off until the app is ready (`platform.ready()`, no fixed wait), then: 0–200 he lights up (.4 → 1,
  linear); 100–420 the Seal Play is stamped over the Stone one (1.7 → 1, STAMP); 260–420 he wakes (lids 80, eyes 160
  ENTER); 420–620 the splash fades over the first screen. Reduced motion, Animations off and `lowEnd` TVs: a cut from
  off to Awake, then the 200 ms fade.
  - **Web and TVs** (`#splash` in `apps/web/index.html`, drawn by `apps/web/vite.config.ts`, plain CSS with `-webkit-`
    keyframes, outside React): the off frame is static CSS; `ready()` adds `awake` and removes the splash on its
    `out` animation's end (or 100 ms after, a hidden tab runs none). The sequence's rules sit under `.go #splash …`
    inside `@media (prefers-reduced-motion: no-preference)`; a 6-line ES5 inline script in `<head>`, before the splash,
    adds `go` to `<html>` only above the `lowEnd` cut: `/Chrome\/(\d+)/` > 79 on webOS and > 88 on VIDAA;
    `tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')` (synchronous) ≥ 6.5 on Tizen; always
    on web and desktop. The same cuts as `platform/src/{webos,tizen,vidaa}.ts`, which stay the source; `ready()` drops
    `go` when Animations are off. Check the Tizen `config.xml` CSP (it may need `'unsafe-inline'` or the script's hash).
  - **webOS**: the system shows `splash.png` before the page, and LG rejects a splash that reads as a black screen, so
    both start lit: Still (ink at 1, the Seal Play, no Stone under it) at 40 vh (`#splash .mark.still`), the same
    pixels, so the page takes over with no jump; then only the wake (260–420) and the fade (420–620) run.
  - **Native**: the OS splash is the static off frame (`splash.png`, `splash-android.png`, 118 pt). The first screen
    mounts an in-app copy of it (`LaunchCopy`, `<Mark off />`), hides the OS splash, then the copy runs the sequence
    (lit at once, Awake at 260, the fade at 420).
- **First run** (`screens/settings/Setup.tsx`, `SetupHandoff` in `shell/App.tsx`):

  | Moment                       | Verb, timing                                                                                                                                                                                                                                    | Reduced motion                   | Animations off, `lowEnd`  |
  | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------- |
  | Name → Avatar, Avatar → List | **Draw a third** (`useSweep`): the rotors turn from the old angle to the new, 240 WIPE_OUT; crossing 180° half 1 then half 2, split by angle (⅓ → ⅔ 120 + 120 ms; a kids profile's ⅓ → whole 60 + 180)                                          | the new frame at once            | at once                   |
  | the answer changing          | phones: from x 24 + opacity 0, 220 ENTER (a push's); wide and TVs: a 180 fade; the band and the guide's column never move                                                                                                                       | fade                             | at once                   |
  | Back a step                  | the ring loses its third at once; the answer from x −24, 200 on phones, a 180 fade elsewhere                                                                                                                                                    | fade                             | at once                   |
  | A wrong answer               | Still → One eye open (eye 0.2 → 1, 160 ENTER; Stone Play at once); the line's nudge 6 → 0, 200 ENTER                                                                                                                                            | crossfade, no nudge              | at once                   |
  | An avatar chosen             | the preview stamped, 1.15 → 1, 220 STAMP                                                                                                                                                                                                        | 200 fade                         | at once                   |
  | Into Home                    | the hand-off over Home (mounted and focused at once): 0–320 the Seal Play stamped (no Play → Awake), 0–160 he wakes (lids 80, eyes 160 ENTER), 320–520 the page's ground fades (200 linear) and goes. 520 ms: the launch's 620 less its lead-in | Awake at once, then the 200 fade | no hand-off: Home at once |

  The hand-off is an overlay like the launch's copy: the page's ground (its grain where the page has it), the monk at
  the place he had on the last step, over the menu and under layers and toasts; it takes no touch, key or focus. No
  loop; on TVs one sweep or stamp at a time beside the focus lift and bleed.

- **Opening a title**: 0–400 ms only the backdrop and scrim; then Draw while `working` (only when no title logo shows;
  the logo keeps its pulse); a source that did not play: One eye open while the arc keeps turning, its eye re-opening
  per source; first frame: the Play stamps, he wakes and the opening card fades into the picture (fade 180). Refused,
  busy or offline: the arc stops, the card shows One eye open with the Stone Play (static).
- **Word switch** (Browse's Movies | Series, a phone's TV | Sport, `ui/WordSwitch`): the stroke lifts from the old word and draws under the
  new one, both from left to right at once, `open` 280 WIPE_OUT: a clip of the word's width (`overflow: hidden`) slides
  right by its width over the static `word.svg`, which slides back as far, so only translates move. The page under it
  changes in place: the old one fades out drifting up 8 pt (220 MOVE), the new one fades in from 8 pt below (220
  ENTER); each stays mounted (its scroll, filters and focus). Only the words switch (no swipe), and never a
  sideways slide. Reduced motion: the stroke moves at once, the pages only fade; Animations off and `lowEnd`: at once.
- **Seal number** (`ui/SealNumber`): turning sealed (a reorder row lifted, a Top 10 card pressed, a channel or an
  episode starting to play) the square's fill goes at once and the Seal box, already tilted, fades in over it,
  opacity 0 → 1, `press` 100 MOVE; a Top 10 numeral hides at once. Unsealed: gone at once. Sealed as it mounts (a list
  scrolled to what plays, a panel opened on it) and while a key is held: at once. Reduced motion: the same fade;
  Animations off and `lowEnd`: at once.
- **A press** shows only the pressed state (`docs/design.md`): no stamp, no bleed. Haptics follow `docs/platforms.md`
  (none for a plain press).
- **Success toast**: the toast enters as today (y 12 → 0 + fade, 200) with the mark already Awake: no second animation.
- **Tip**: enters as a toast (y 12 → 0 + fade, 200 ENTER); closed, it slides 12 pt down as it fades (200 MOVE), still
  taking the touch, and the next tip waits for that. Animations off and `lowEnd`: it is gone from sight at once and
  still takes the touch for those 200 ms. While it shows, its line drains to the left once a second (Up Next's bar's
  steps, no tween: nothing runs between ticks, so slow TVs pay a repaint a second), with Animations off too.
- **Exit dialog**: the dialog enters (220) and the mark goes Awake → Still (120 crossfade).
- **Wrong PIN**: the line appears with one nudge, translateX 6 → 0, 200 ENTER.
- **Sheets and dialogs**: a sheet slides up from fully below the screen to rest (`enter`
  220 ENTER, from a screen's height down: it is not measured yet; taken once as it opens, so a keyboard or a resized
  window never plays it again) over its cover fading in (180; the player's side sheets on wide screens and TVs have no
  cover), and slides down fully off the screen whatever closes it
  (✕, the cover, Back, the grabber, a choice), `exit` 200 EXIT, by its own height (to the screen's bottom when the layer
  is lifted above a native keyboard), as its cover fades out. A drag that closes it goes on from where the finger left
  it (the drag's own slide out; the exit then moves it out of sight only). On wide screens (tablets included) and TVs
  the side sheet comes in from past the right edge and leaves to it. The layer keeps a leaving sheet those 200 ms
  (`Portal`'s `exitMs`), taking no key, touch or focus, and nothing waits for it. The panel never fades in: iOS 26's
  glass inside a transparent view stays clear; the player's channel list, glass there too, slides in from past the left
  edge instead of fading (elsewhere 80 + fade, 220). Dialogs zoom in (scale 0.96 → 1, 200) and the layer fades them out (150).
  Reduced motion: the sheet shows at once and fades out in place, covers fade; Animations off and `lowEnd`: at once.
- **Unchanged**: pages (wide screens and the player fade 180; phones push 24 pt + fade 220, pop 200; tabs crossfade),
  focus lift (×1.03 controls, ×1.05 cards, fast 140), the
  TV card opening (open 280), the billboard crossfade (hero 300), lists gliding to the focused row, iOS's held sink
  (×0.95 over the hold). No full-screen section wipe: it would stutter on a Fire TV stick.

## Per platform

Everything above runs on iOS, iPadOS, tvOS, Android phones, Android and Google TV, web, desktop and the TVs above the
`lowEnd` cut. What shows instead:

- **Old TVs and Vega until measured** (`lowEnd`): moods swap instantly; the full ensō for the wipe; the pose for Draw;
  no stamp, wake or bleed (the fill at once); static skeleton boxes; the splash's still lockup.
- **Bleed** runs only with focus: TVs and keyboard focus; never on touch.
- **Native splash**: no draw (the OS splash), only the in-app wake and fade.
- **Vega with `animation.clips` false**: the wipe is a 180 ms fade.

react-native-web writes `@-webkit-keyframes` but not `-webkit-animation`, so a kit loop never runs on Chromium < 43
(webOS 3): there the kit is off anyway and Drawing is the pose. The hand-written `#splash` CSS uses both prefixed and
unprefixed properties, behind `.go`.

## Budgets

- **Phones, tablets, web, desktop**: everything above; at most one mark loop and one skeleton group at once; rows that
  replace skeletons stagger at most 3 items, 40 ms apart.
- **TVs with motion**: the wipe only on the splash and empty states; bleed only on the focused element; at most 3
  moving layers at once (focus lift + bleed + one loop); no stagger. A perf project for them: the web build with a
  Chrome/87 webOS 22 user agent at 4× CPU, p90 key → second frame ≤ 50 ms with bleed, lift and one spin running.
- **webOS 3 and every old TV**: no motion in the app; moods still change (drawings). `pnpm perf` (lowEnd webOS) keeps
  its gates (p90 key → second frame ≤ 50 ms at 1×, ≤ 100 ms at 6× CPU) with the new look.
- **While a key is held** (`keyRest.held`): focus lift, bleed, the dense row's inversion and mood changes snap; no
  wipe or stamp starts; images and the billboard wait, as today. A running Draw continues (one layer).
- **During playback**: nothing loops behind the HUD; the HUD only fades; over video only the bare ring turns.
- **Hidden app** (native `AppState`, DOM `visibilitychange`): loops stop and restart on return.
- **28 and under** (laid-out size): no eyes, no stamp, no wipe; only the ring turns.

## Reduced motion and Animations off

|                                             | Reduced motion (iOS, tvOS, Android's Remove animations, the browser's media query) | Animations off, old TVs |
| ------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------- |
| Wipe                                        | none: the ensō shown                                                               | none                    |
| Draw                                        | the pose                                                                           | the pose                |
| Stamp, wake, bleed                          | crossfades ≤ 200 ms                                                                | instant                 |
| Scale (press, focus lift, stamp, held sink) | none: the end state at once                                                        | none                    |
| Skeleton wash                               | none                                                                               | none                    |
| Pages, dialogs, sheets                      | fades                                                                              | instant                 |

Old TV engines do not know the reduced-motion query (Chromium < 74): there the Animations switch is the only control.
