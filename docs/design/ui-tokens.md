# Direction A "Cinematic": design tokens, mockups, low-end cost

The model is ARVIO and Apple TV: a full-bleed backdrop of the focused item, big artwork, rows anchored low on the screen, and logo-style
titles. This file holds the token spec. The mockups are in this folder. No app source was edited.

Inputs: `../UI-arvio.md` (ARVIO tokens, measured), `../UI-iptv.md` (TiviMate/OwnTV/StreamVault/Jellyfin tokens, platform rules),
`../UI-critique.md` (our screens), and `../../w3/DESIGN.md` §2.4, §4.5, §5.11 and §5.12.
Paths: `app/` = `apps/iptv/app/src/`.

## 0. Files

| File | What |
|---|---|
| `src/tokens.css` | The tokens as CSS custom properties. They are inlined into every mockup |
| `src/build.py` | Generates the 7 self-contained HTML mockups. All content is synthetic: invented titles and channels, SVG and gradient art. Run `python3 -I src/build.py` |
| `src/render.mjs` | Renders each HTML file to `png/*.png` at 1920×1080 in headless Chromium launched with `--mute-audio`, through Playwright. It logs any non-`file:` request; none occurred. Run `PW_FROM=<packages/player> node src/render.mjs` |
| `src/bench.mjs`, `src/bench-result.txt` | Relative cost probe for the effects in §9 |
| `home.html`, `live.html`, `epg.html`, `movies.html`, `movie-detail.html`, `series-detail.html`, `player.html` | The mockups |
| `png/*.png` | The renders |

The mockups use a system font stack. The production font is Inter, bundled as static weights (`UI-arvio.md` §1 #10, §12).

---

## 1. Canvas and units

- Tokens are defined in **dp on a 960×540 canvas**, as Android TV and ARVIO do. On a 1920-wide TV, **1 dp = 2 px**. Every TV value below is
  given in px at 1920×1080 ("px@1080").
- TV scaling: `u(dp) = PixelRatio.roundToNearestPixel(dp * width / 960)`. On a Samsung FHD set, web apps run at 1280×720
  (`UI-iptv.md` §2), so the factor is 1.333 there. Do not use CSS `zoom` (`UI-iptv.md` §5.1).
- Desktop and phone have their own tables (§3) and do not scale from the TV numbers, because viewing distance differs (3 m vs about 60 cm vs about 30 cm).
- Safe area on TV: **96 px left/right, 54 px top/bottom** (Android TV 5 %: https://developer.android.com/design/ui/tv/guides/styles/layouts).
  Backdrops and video stay full-bleed. Only text and focusable items are inset. Rows may bleed off the right edge on purpose, to show
  that the row scrolls.

## 2. Colour

There is one ramp, white means focus, and the accent never means focus. Contrast ratios use the WCAG relative-luminance formula,
computed for this spec.

| Token | Value | Contrast | Use |
|---|---|---|---|
| `bg` | `#08090A` | | app background (ARVIO `Color.kt:68`) |
| `s1` | `#121418` | | panels, category rails, past EPG cells, channel column |
| `s2` | `#1B1E23` | | cards, cells, logo plates |
| `s3` | `#262A31` | | raised items: the now-cell, hover, menus, chips on flat backgrounds |
| `line` | `#2C3038` | | dividers, ruler ticks |
| `text` | `#F2F3F5` | 17.9 on bg, 13.0 on s3 | primary text |
| `text2` | `#B9BDC6` | 10.6 on bg, 7.7 on s3 | secondary lines, synopsis |
| `text3` | `#8E939D` | 6.5 on bg, 4.7 on s3 | counts, times, hints; **≥ 22 px only, never on focus** |
| `focus` / `onFocus` / `onFocus2` | `#FFFFFF` / `#08090A` / `#3A3F47` | 19.9 / 10.6 on white | focus ring and fill; text on a focused fill |
| `keyline` | `rgba(0,0,0,.85)` | | 3 px gap between the art and the ring, so the ring stays visible on white art (ARVIO `LiveFocusOutline.kt:15-45`) |
| `accent` | `#5AA9FF` | 8.1 on bg, 5.9 on s3 | selected category bar, playing channel, progress fill, now-line, season underline |
| `accentOnWhite` | `#0A5BC4` | 6.4 on white | progress fill inside a focused (white) row or button |
| `live` | `#D92D20` | white text 4.8 | LIVE pill. ARVIO's `#E74C3C` gives only 3.4 with white text |
| `gold` | `#FFCD3C` | black text 13.3 | rating chip (★) |
| `ok` / `warn` / `danger` | `#2FD27F` / `#F0B429` / `#FF6B5E` | 10.1 / 10.7 / 7.1 on bg | connection OK, "format not supported", errors |
| `glass` | `rgba(18,20,24,.88)` | | panels over art. Opaque on purpose: no `backdrop-filter` (§9) |
| `chipOnArt` | `rgba(8,9,10,.72)` | | badges on artwork ("mancano 44 min", "S2 · E5", "4K") |

**Scrim (one element, three static linear layers, painted once per backdrop):**
- left: 97 % → 92 % at 20 % → 80 % at 36 % → 50 % at 50 % → 20 % at 62 % → 0 at 72 %;
- top: 72 % → 0 at 20 %;
- bottom: 100 % → 94 % at 22 % → 55 % at 38 % → 0 at 54 %.

This follows ARVIO `HomeScreen.kt:1508-1574` and `DetailsScreen.kt:2068-2131`. The left stops are stronger than ARVIO's because provider
art is often busy. Hero text also keeps `text-shadow 0 2px 8px rgba(0,0,0,.9)` (ARVIO `HomeScreen.kt:1896-1908`).

## 3. Type

The floor is 20 px at 1080p (webOS App Self Checklist, `UI-iptv.md` §2). Numbers use `tabular-nums`. Weights are 400/500/600/700/800/900.

| Token | TV px@1080 (size / line-height / weight) | Desktop 1280–1920 (CSS px) | Phone 360–430 (CSS px) | Use |
|---|---|---|---|---|
| `display` | 88 / .95 / 900, −1.5 tracking | 64 / 1.0 / 900 | 34 / 1.05 / 800 | text title when no clear-logo exists |
| `h1` | 56 / 1.05 / 800 | 40 / 1.1 / 800 | 28 / 1.15 / 800 | screen title, EPG band title, player programme title |
| `h2` | 36 / 1.2 / 700 | 26 / 1.25 / 700 | 20 / 1.3 / 700 | row titles, season tabs, preview now-title |
| `title` | 28 / 1.25 / 600 | 18 / 1.3 / 600 | 16 / 1.3 / 600 | card titles, channel names, buttons, nav |
| `bodyLg` | 28 / 1.45 / 400 | 18 / 1.5 / 400 | 16 / 1.5 / 400 | hero and detail overview (2–3 lines) |
| `body` | 24 / 1.45 / 400 | 16 / 1.5 / 400 | 15 / 1.45 / 400 | synopsis, programme lines, episode text |
| `meta` | 22 / 1.3 / 600 | 14 / 1.35 / 600 | 13 / 1.35 / 600 | times, counts, year · rating, "mancano N min" |
| `label` | 20 / 1.2 / 700, +0.5 tracking | 12 / 1.2 / 700 | 12 / 1.2 / 700 | chips, LIVE, section labels |

- TV sizes are ARVIO's dp values × 2, raised to the 20 px floor (`UI-arvio.md` §2.2: section 18–20 sp, card title 15 sp, body 14 sp). They
  match `UI-iptv.md` §5.3 (h1 40–56, title 26, body 22, meta 20) within one step.
- Desktop follows ARVIO Web's `clamp()` values at 1920 (`UI-arvio.md` §2.2: rail heading 25–38, card title 16–23, hero copy 18–29). Use
  `clamp(min, vw, max)` between the desktop and TV columns when a desktop window is wide.
- Phone body 15–16 px sits between Material 3 body-large 16 (https://m3.material.io/styles/typography/type-scale-tokens) and the iOS default
  Body of 17 pt (https://developer.apple.com/design/human-interface-guidelines/typography).
- Logo titles: TMDB clear-logo images fit in **640×150 px** on Home and Detail (ARVIO 320×72 dp), and 460×88 in the player. The fallback is
  `display` text. The mockups simulate logos with styled text.

## 4. Spacing, layout, radii

- **Space scale (px@1080):** 4, 8, 12, 16, 24, 32, 48, 64, 96. Desktop uses ×0.5 of the TV value, rounded to 4. Phone uses 4/8/12/16/24/32.
- **Gutters:** TV `safe.x` 96, `safe.y` 54. Desktop 48 (64 when ≥ 1600 wide). Phone 16.
- **Grids at 1920:** card gap 28, poster grid gap 24.
  - Movies: category column 300 + 40 gap, then 6 posters of 210 = 1380.
  - Live: categories 360 | list 780 | info 536, with 24–32 gaps.
  - EPG: channel column 360, 9.6 px/min, so 150 minutes span 1440 px. Rows are 80 high with a 6 px gap.
- **Rows on Home:** the focused row sits in the bottom ~40 % of the screen, and the focused card holds the first slot (ARVIO
  `HomeScreen.kt:4395-4402`).

| Radius | px@1080 | Use |
|---|---|---|
| `cell` | 8 | EPG cells, channel column cells, key caps |
| `chip` / `plate` | 10 | chips, channel logo plates |
| `video` | 12 | preview video, list-row focus fill |
| `card` | 16 | posters, landscape and episode cards, version panels |
| `panel` | 20 | sheets, side panels |
| `pill` | 999 | buttons, nav items, round player buttons |

**Component sizes (px@1080):**

| Component | Size |
|---|---|
| Landscape card | 420×236 |
| Poster | 210×315 |
| Episode card | 400×225 |
| Channel row | 88 high: number 64, plate 112×63, name `title`, now line `meta`, progress 4 |
| Category row | 64 high (60 in Movies) |
| Button | 72 high, padding 34, icon 32. Icon-only buttons 72×72 |
| Player round button | 80, icon 34 |
| Chip | 40 high |
| Progress | 6, or 4 in rows, 8 in the player HUD |
| Top bar | 72 high, 40 from the top |
| Clock | 34 px, 44 in the player |

## 5. Focus, selection, state

**One rule: white means focus.**

| Element | Focused | Selected (not focused) | Playing / active |
|---|---|---|---|
| Poster, landscape card, episode | 4 px white ring outside a 3 px `keyline` gap, scale **1.05**, title 86 % → 100 % white | none | `accent` progress bar |
| Text item (nav, button, chip, list row, EPG cell) | **white fill, `onFocus` text**. Buttons scale 1.05; list rows and EPG cells keep their geometry | nav: white 14 % fill. Category: 6 px `accent` bar plus bold text. Season: 4 px `accent` underline | channel row: `accent` number and name plus an equaliser icon |
| Round player button | white circle, black icon, scale 1.12, label below with the colour key ("Dall'inizio · Rosso") | — | — |

- The ring appears and disappears **instantly**. Only scale animates. Fading the ring out leaves two highlighted items on screen
  (ARVIO `ArvioFocus.kt:96-97`).
- Primary is not the same as focus. The Play button is the only labelled pill with an icon. Secondary actions are icon-only 72 px circles
  when they are not focused. A primary button is never white unless it has focus. This fixes critique §1 #8.
- **Pointer (desktop):** `:hover` raises `s2` → `s3` and shows the ring at 50 % white. `:focus-visible` shows the full ring. There is no
  scale on hover.
- **Touch (phone):** no ring. Pressed = scale .97 plus `s3`. Hit targets are at least 48 px.
- `tv-low`: no scale anywhere; the ring and fill alone carry focus (`UI-iptv.md` §5.5).

## 6. Motion

| Token | ms | Easing | Use | `tv-low` |
|---|---|---|---|---|
| `instant` | 0 | | ring on/off, fill on/off | same |
| `fast` | 120 | `cubic-bezier(0,0,.2,1)` | focus scale (ARVIO 105) | off |
| `base` | 200 | `cubic-bezier(.4,0,.2,1)` | HUD fade in 150 / out 200, sheets | 0 |
| `emphasis` | 300 | `cubic-bezier(.4,0,.2,1)` | detail rails expanding, zap overlay | 0 |
| `backdropSettle` | 420 | | delay before changing the hero/backdrop image after the last key | same |
| `backdropFade` | 300 | linear, opacity only | new backdrop over old, only after `img.decode()` resolves | **cut** (0) |
| `rowScroll` / held | 150 / 115 | ease-out | row scroll, faster while a key repeats; snap on jumps > 7 | snap |
| `liveFocusCommit` | 450 | | EPG/info fetch after focus rests. The ring moves instantly. **Never tunes** | same |
| `hudAutoHide` | 5000 | | player chrome | same |

Use `prefers-reduced-motion`, or a Settings switch on TV, to set `fast`, `base`, `emphasis` and `backdropFade` to 0.

## 7. Screens (what each mockup fixes)

| Mockup | Fixes (from `UI-critique.md`) | Connection rule it keeps (DESIGN §2.4/§5.11/§5.12, ARVIO #849) |
|---|---|---|
| `png/home.png` | No hero (§3 [06]), initials tiles, badges on every card (§1 #1, #5) | The backdrop and rows are images only. No in-card video, no trailers, no warm-up on focus |
| `png/live.png` | Empty right pane, blue fill with 1.49:1 text, 12 h clock, placeholder EPG shown as real, no time left, no favourites (§1 #2–#4, §3 [03]) | The preview video shows the **tuned** channel ("in riproduzione"). The info card follows focus. Browsing never tunes, and OK switches the single player layer |
| `png/epg.png` | Dead black preview box, no logos, 14/12 px cells (§3 Guide) | The top band is the one player layer, moved. The cursor card is text only |
| `png/movies.png` | 154 px posters, yellow ring, "Compatibilità sconosciuta", raw counts, focused = selected rail (§1 #1, #7, §3 [04]) | No `canPlay` badge. Quality chips come from metadata only |
| `png/movie-detail.png` | Blurry poster as backdrop with no scrim, one blue button, a 12 px verdict line (§1 #6, §3 [07]) | The versions list shows chips from the catalog. Only a real `no` verdict appears ("Formato non supportato su questo TV"), computed locally. No probe, no prewarm of versions |
| `png/series-detail.png` | Episode box capped at 8 rows inside a ScrollView (§3 [07]) | Resume uses the stored position. The next episode prefetches metadata only |
| `png/player.png` | Boxed HUD, key hints always on, text "Indietro" button, no logo (§3 [08]) | Shows "Connessioni 1 di 2" (allowance from `max_connections`, best effort). Overlays read catalog and EPG data only |

## 8. Implementation notes (proposal; nothing edited)

- One `app/ui/tokens.ts` with `color`, `type[deviceClass]`, `space`, `radius`, `size`, `focus` and `motion`, as in `UI-arvio.md` §13. It
  replaces the four local palettes (`ui/index.tsx:7`, `live/styles.ts:4-6`, `movies/grid.tsx:30-33`, `detail/ui.tsx:10`).
- `FocusFrame` primitive: an absolutely positioned ring sibling, toggled by a class with no transition. The card's `transform: scale()` is
  the only animated property. No layout change on focus.
- **Old-Chromium CSS gaps (MDN browser-compat-data, fetched 2026-11-28):**
  - flex `gap` arrived in Chrome **84**, `inset` in 87, `aspect-ratio` in 88, `content-visibility` in 85 and `loading="lazy"` in 77;
  - `HTMLImageElement.decode()` arrived in 64, and the `decoding` attribute in 65;
  - `backdrop-filter` arrived in **76**;
  - sources: https://github.com/mdn/browser-compat-data (`css/properties/gap.json`, `inset.json`, `aspect-ratio.json`,
    `content-visibility.json`, `backdrop-filter.json`, `api/HTMLImageElement.json`, `html/elements/img.json`).
  - DESIGN.md:17 puts the oldest targets at Chromium 69 (Tizen 2020) and 68 (webOS 5), so TV styles use margins instead of `gap`,
    explicit width and height, and the virtualizer instead of lazy loading.
  - RNW 0.21.4 passes `gap` through to CSS unchanged (no special handling in `react-native-web/dist/exports/StyleSheet/compiler`). The app
    does not use the `gap` style today.

## 9. Low-end TV cost of the cinematic look, and the cheap equivalents

### 9.1 Probe

`src/bench.mjs` runs in headless Chromium 159 with `--mute-audio` on an M2 Pro. It moves focus across 60 cards **every frame** (worst case)
over a full-screen backdrop for 90 frames, and sums trace slices per thread. Raw numbers are in `src/bench-result.txt`.

This is a **relative** proxy:
- Headless compositing is not a TV GPU.
- CDP CPU throttling slows only the main thread, so the rate-1 and rate-20 runs gave the same GPU-side numbers.
- The cost lands in the GPU/Viz process. Main-thread time stays at 0.35–0.65 ms per frame in every variant.

| Variant | GPU/Viz ms per frame | × baseline | Frame time |
|---|---|---|---|
| baseline (ring via outline, static scrim) | 0.59 | 1× | 16.7 |
| scrims as one element with 2 linear layers | 0.60 | 1.0× | 16.7 |
| static `filter: blur(24px)` on the backdrop | 0.57 | 1.0× (paid once per backdrop change, not measured) | 16.7 |
| big `box-shadow` on the focused card | 0.79 | 1.3× | 16.7 |
| `box-shadow` transition | 1.01 | 1.7× | 16.7 |
| focus `transform` transition 120 ms | 2.31 | 3.9× | 16.7 |
| `will-change: transform` on all 60 cards | 3.89 | 6.6× | 16.7 |
| full-screen hero crossfade, looping | 7.18 | 12× | 16.7 |
| `backdrop-filter: blur(30px)` (160 px top bar + 640 px side sheet) | **23.36** | **40×** | **23.5 (p90 33.4): misses vsync even on an M2** |

### 9.2 Estimates for `tv-low`

`tv-low` = Tizen ≤ 2021, webOS ≤ 6, Android TV ≤ 1.5 GB (DESIGN §4.5). Its GPU is assumed to be at least an order of magnitude slower.
That assumption is not measured.

| Effect | Estimated cost on `tv-low` | Cheap equivalent (used in the mockups) |
|---|---|---|
| **`backdrop-filter` glass** (top bar, sheets, HUD) | **Does not render at all below Chrome 76**, so the oldest targets (Chromium 68/69, DESIGN.md:17) show a plain translucent box. Where it does render, it was 40× baseline here: unusable | Opaque `glass` `rgba(18,20,24,.88)` or `s1`. Over a backdrop, use a gradient band (top bar: black 72 % → 0) |
| `filter: blur()` on a backdrop | A static blur rasterizes once, but every backdrop change re-blurs 1920×1080. Animating it is a per-frame blur | Use no blur. For a deliberately soft background, draw a **small rendition upscaled** (TMDB `w300`, which bilinear scaling blurs for free) at 1/40 of the decode cost |
| Large `box-shadow` (Web ARVIO `0 18px 52px`) | Low when static (1.3×). A transition repaints every frame | No shadow on TV: ring plus scale. The scrim separates rows from the art. Never transition `box-shadow` |
| Focus scale | 4× baseline while animating. Cheap if only the focused card has a layer | Scale only the focused card, 120 ms. **Off on `tv-low`**. Never put `will-change` on every card: 6.6×, plus GPU memory. Each poster layer is 210×315×4 ≈ 265 KB, so 60 layers ≈ 16 MB |
| Hero / backdrop crossfade | 12× while running: two full-screen layers blended | Wait 420 ms after the last key, `img.decode()`, then fade for 300 ms. **Hard cut on `tv-low`**. Never load intermediate backdrops while a key is held |
| Big images | Decoded RGBA: 1920×1080 = 8.3 MB, w1280 = 3.7 MB, w780 = 1.4 MB, poster w342 = 0.70 MB, w185 = 0.21 MB. Decoding runs on the CPU, and a crossfade holds two backdrops | Follow DESIGN §4.5: backdrop w780 on `tv-low` and w1280 on `tv`, posters w185 on `tv-low`, never `original`, at most 60 mounted posters, `decoding="async"` with explicit width and height. Provider logos cannot be resized, so draw them in a fixed 112×63 plate |
| Gradient scrims | Cheap when static and combined (1.0×). Several stacked full-screen elements each add a layer to blend | One element with 3 linear layers. No radial vignette (ARVIO removed it for TV: `DetailsScreen.kt:2132`) |
| `text-shadow` on hero text | Cheap: painted once per backdrop | Hero text only. Cards and rows rely on the scrim |
| `border-radius` + `overflow:hidden` + scaled image inside | On old Chromium, rounded clips on composited layers can need mask layers | Round the card itself and scale the card, not the image inside a clip. Avoid Web ARVIO's inner zoom |
| `opacity` for past or disabled items | Each translucent subtree is blended separately | Use solid dim tokens (`s1` + `text3`), as the EPG mockup does |
| Expanding icon buttons (ARVIO animates width) | Layout on every frame | Reveal the label instantly on focus, or animate only `opacity`/`transform` |
| Shimmer skeletons | A continuous animation keeps the compositor busy while the list loads | One shared shimmer clock (ARVIO). Static `s2` blocks on `tv-low` |

On the user's requirement: none of these effects may change connection behaviour. A smooth hero crossfade must never become a video
preview, and a held key must not queue image loads against the provider host. Provider-hosted logos and posters go through the image lane
with the held-key rule (DESIGN §4.5). Whether panels count image GETs as connections is still unverified (`UI-critique.md` §5.6).
