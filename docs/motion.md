# Motion

How MonkTV moves, on every build. What things look like is in `docs/design.md`; the animated spec is
`docs/design/ink.html` (its live mark and storyboard). The kit is `ui/motion.tsx` over the platform's `animation`
kit (CSS on the DOM builds, `Animated` on the native driver elsewhere, `docs/architecture.md`).

## Principles

- **Six verbs**: wipe, draw, stamp, wake, bleed, stroke. Anything else moves as today (press, lift, fades, sheets).
- **Only opacity and transform** (translate, scale, scaleY, rotate). Every moving part is a `View` holding a static
  drawing; no SVG attribute is ever animated (no `d`, `strokeDashoffset`, mask or filter), so the native driver runs it
  and any svg port (Vega's included) draws it.
- **A mood is a drawing.** Motion only joins two drawings; with motion off they swap at once and still say the same.
- **Short and enter-only.** Every transition ≤ 300 ms, except the wipe (600 ms) and the loops. Closing, popping and
  unmounting are instant.
- **Nothing waits for an animation.** No fixed waits: when the state changes mid-motion, the new state shows at once.
- **One loop on screen**, plus one skeleton group. Loops stop when the app is hidden and while a picture plays.
- **Off** with Settings › Animations off and on `lowEnd` devices (webOS ≤ 6, Tizen < 6.5, VIDAA ≤ U6, native < 1.75 GB);
  reduced motion keeps only fades.

## Tokens (`theme.motion`)

| Name | ms | Name | Curve |
|---|---|---|---|
| press | 100 | MOVE | `cubic-bezier(0.2, 0, 0, 1)`: state changes (focus, press, bleed) |
| fast (focus lift, bleed) | 140 | ENTER | `cubic-bezier(0.05, 0.7, 0.1, 1)`: what arrives (eyes, dialogs, toasts) |
| eyes | 160 | WIPE_IN | `cubic-bezier(0.4, 0, 1, 1)`: the wipe's first half |
| fade | 180 | WIPE_OUT | `cubic-bezier(0.25, 0.5, 0.25, 1)`: the wipe's second half, the brush lifting |
| enter (dialogs, sheets, rows) | 220 | STAMP | `cubic-bezier(0.3, 1.5, 0.5, 1)`: lands with a slight overshoot |
| stamp | 240 | LAP | `cubic-bezier(0.45, 0.05, 0.35, 1)`: each lap of the Drawing arc |
| open (TV card opening) | 280 | | |
| hero (billboard crossfade) | 300 | | |
| wipe | 600 (270 + 330) | | |
| lap | 1400 | | |
| wash (skeleton pulse) | 1400 | | |

`pressDelay` 80, `longPress` 500 and the key-rest timings stay as today.

## Kit additions

- `MotionValues` gains `rotate` (degrees) and `scaleY`, with `transformOrigin` as a static style.
- `useSpin(active, lapMs)`: one rotation loop per lap length, shared like `usePulse` (native `Animated.loop`; DOM
  keyframes). It stops when `active` is false, when the app is hidden and under reduced motion.
- `useWipe(play)`: the two-half wipe below; it unmounts itself when done and leaves the plain layer.
- `ui/Mark.tsx` (not `Logo.tsx`, which is the title-logo slot): `<Mark mood size seal? />` picks the master by size
  and stacks the layers of `docs/design/mark/` as absolutely positioned views in the 200-unit box. Moods change which
  layers show; the verbs below move them.

## The verbs

| Verb | Trigger | Keyframes | Duration · curve | Technique | Motion off |
|---|---|---|---|---|---|
| **Wipe** | the web and TV launch splash; the guided setup's Done; an empty state the first time it mounts in a session | the ensō is revealed clockwise from its brush start (≈ 7 o'clock): two half-disc clips, each a rotor turning 0 → 180° with the ensō counter-rotated inside it | half 1: 270 WIPE_IN; half 2: 330 WIPE_OUT after it | nested `overflow: hidden` views + rotate (native: one value, two clamped interpolations; DOM: two CSS animations) | the full ensō |
| **Draw** | Drawing: work running for more than 400 ms (opening, sync, search, buffering, the profile switch after 200 ms) | the arc layer turns 0 → 360° over a static ensō at 20 % (no ensō under the arc over video) | 1400 per lap, LAP each lap, infinite; hidden at once when the work ends, never finishing its lap | `useSpin`: one rotating view | the pose (`drawing-pose.svg`: ring ⅞ drawn from the brush start, lids, no seal) |
| **Stamp** | the seal lands: end of the launch draw, the first frame after Opening, a Play press | seal: scale 1.3 → 1, rotate −6° → 0, opacity 0 → 1 over the first 100 ms; origin (100, 79). A Play press stamps its glyph: scale 1.12 → 1, no rotation | 240 STAMP (press: 140 STAMP) | scale + rotate + opacity of the seal view | the seal shown |
| **Wake** | to Awake or One eye open (success toast, Play, end of launch, the boot hand-off, each new source tried) | lids: opacity 1 → 0 in 80 ms linear. Eyes: opacity 0 → 1, scaleY 0.2 → 1, origin each eye's centre (76/126, 120). Back to Still (the exit dialog): a 120 ms crossfade, no scale. One eye open re-opens its eye from 0.2 for each source tried | 160 ENTER | two drawings crossfaded, one scaleY | instant swap |
| **Bleed** | focus on a TV control or a keyboard-focused button; a touch press | the new fill: scale 0.94 → 1, opacity 0 → 1, under the label. The ring appears at once, never animated. Unfocus is instant | 140 MOVE | a solid layer under the content | the fill at once |
| **Stroke** | progress heads, the Up Next bar | the dry-brush head is a static cap image; the Up Next bar shrinks once a second, as today | — | static image + today's width step | the same |

## Sequences

- **Launch, web and TVs** (`#splash` in `apps/web/index.html`, plain CSS with `-webkit-` keyframes, outside React):
  0–270 wipe half 1, 270–600 half 2, lids fade in 160 ms, at 760 the seal stamps (240), Still at 1000. The lockup then
  holds Still. When the app is ready (at any moment) the mark wakes (160) while the splash fades over the first screen
  (200), at the same time, with no wait. Old TVs and reduced motion: the static Still lockup, then a cut.
- **Launch, native**: the OS splash is the static Still lockup on Night (it cannot animate); it hides as soon as the
  first screen is ready, with the platform's own fade where there is one.
- **Opening a title**: Draw while `working` (only when no title logo shows; the logo keeps its pulse); a source that
  did not play: One eye open while the arc keeps turning, its eye re-opening per source; first frame: the seal stamps,
  he wakes and the opening card fades into the picture (fade 180). Refused, busy or offline: the arc stops, the card
  shows the refused mark (static).
- **Play press**: Seal-deep fill and ×0.97 at once (press 100), the glyph stamps (140). Haptics follow
  `docs/platforms.md` (none for a plain press).
- **Success toast**: the toast enters as today (y 12 → 0 + fade, 200) with the mark already Awake: no second animation.
- **Exit dialog**: the dialog enters (220) and the mark goes Awake → Still (120 crossfade).
- **Wrong PIN**: the line appears with one nudge, translateX 6 → 0, 200 ENTER.
- **Unchanged**: pages (wide screens and the player fade 180; phones push 24 pt + fade 220, pop 200; tabs crossfade),
  dialogs (cover fade 180, panel y 12 → 0 + fade 220), sheets, focus lift (×1.03 controls, ×1.05 cards, fast 140), the
  TV card opening (open 280), the billboard crossfade (hero 300), lists gliding to the focused row, iOS's held sink
  (×0.95 over the hold). No full-screen section wipe: ARVIO has none and it would stutter on a Fire TV stick.

## Per platform

W = runs as above; F = what shows instead. Old TV = `lowEnd` (webOS 3–6, Tizen < 6.5, VIDAA ≤ U6).

| | iOS, iPadOS | tvOS | Android phone | Android / Google TV | Fire TV (Vega) | Web, desktop | TVs on the web engine | Old TV |
|---|---|---|---|---|---|---|---|---|
| Mood swap | W | W | W | W | W | W | W | W, instant |
| Wipe | W | W | W | W, to verify | W, to verify | W | W | F: full ensō |
| Draw | W | W | W | W | W, to verify | W | W | F: the pose |
| Stamp, wake | W | W | W | W | W | W | W | F: instant |
| Bleed | press | focus | press | focus | focus | keyboard focus, press | focus | F: fill at once |
| Skeleton wash | W | W | W | W | W | W | W | F: static boxes |
| Splash draw | — (OS splash) | — | — | — | — | W | W | F: still lockup |

react-native-web writes `@-webkit-keyframes` but not `-webkit-animation`, so a kit loop never runs on Chromium < 43
(webOS 3): there the kit is off anyway and Drawing is the pose. The hand-written `#splash` CSS uses both prefixed and
unprefixed properties.

## Budgets

- **Phones, tablets, web, desktop**: everything above; at most one mark loop and one skeleton group at once; rows that
  replace skeletons stagger at most 3 items, 40 ms apart.
- **TVs with motion**: the wipe only on the splash and empty states; bleed only on the focused element; at most 3
  moving layers at once (focus lift + bleed + one loop); no stagger.
- **webOS 3 and every old TV**: no motion in the app; moods still change (drawings). `pnpm perf` keeps its gates
  (p90 key → second frame ≤ 50 ms at 1×, ≤ 100 ms at 6× CPU) with the new look.
- **While a key is held** (`keyRest.held`): focus lift, bleed, the dense row's inversion and mood changes snap; no
  wipe or stamp starts; images and the billboard wait, as today. A running Draw continues (one layer).
- **During playback**: nothing loops behind the HUD; the HUD only fades; over video only the bare ring turns.
- **Hidden app** (native `AppState`, DOM `visibilitychange`): loops stop and restart on return.
- **28 px and under**: no eyes, no stamp, no wipe; only the ring turns.

## Reduced motion and Animations off

| | Reduced motion (iOS, tvOS, Android's Remove animations, the browser's media query) | Animations off, old TVs |
|---|---|---|
| Wipe | none: the ensō shown | none |
| Draw | the pose | the pose |
| Stamp, wake, bleed | crossfades ≤ 200 ms | instant |
| Skeleton wash | none | none |
| Pages, dialogs | fades | instant |

Old TV engines do not know the reduced-motion query (Chromium < 74): there the Animations switch is the only control.

## OWNERS' DECISION

- **One loop on old TVs**: allow exactly one hand-written `-webkit-animation` rotation for the HTML splash's ring, so
  a slow webOS 3 start does not look hung. Only after it is measured on a webOS 3 set at 1× CPU. Recommended: yes, if
  the measurement holds; the app itself stays still there.

## To verify on devices

The wipe and Draw on a Fire TV (Vega's native driver with nested `overflow: hidden` + rotate) and an Android TV
(clipping of rotated children); One eye open readable at 29 px and the seal at 8 pt / 12 px from 3 m; the splash on
webOS 3; the Chromium 68 probe rerun. Nothing here has run on a device yet.
