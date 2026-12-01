# UI-arvio: what ARVIO's UI does, in numbers, and what we take from it

Study of the ARVIO Android TV (Jetpack Compose for TV) UI and ARVIO Web (Next.js 15 / React 19), with a short look at Nuvio.
The goal is concrete design tokens and layout rules for our RN-web IPTV app (`apps/iptv/app/src`). The user calls the current UI
"terrible" (screenshots in `scratchpad/realrun/*.png`). No app source was edited.

## 0. Sources, path aliases, units

| Alias | Path | Revision |
|---|---|---|
| `A/` | `scratchpad/peers/arvio/repo/` (ProdigyV21/ARVIO, https://github.com/ProdigyV21/ARVIO) | `e4e5f4f192c6d1657f7edde66a9fa7ee924d5702` (2026-11-26) |
| `UI/` | `A/app/src/main/kotlin/com/arflix/tv/ui/` | same |
| `W/` | `A/web/` (ARVIO Web: `next ^15.0.4`, `react ^19`, `hls.js ^1.5.20`, `mpegts.js ^1.8.0`, `lucide-react`; `W/package.json:40-53`) | same |
| `N/` | `scratchpad/peers/nuvio/composeApp/src/commonMain/kotlin/com/nuvio/app/core/ui/` (NuvioMedia/NuvioMobile, the KMP phone/desktop app, not the TV app) | `0d20af83` (2026-11-24) |
| `APP/` | `apps/iptv/app/src/` (ours) | working tree |

`scratchpad` = `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad`.

**Units.** ARVIO TV values are in `dp`/`sp`. A 1080p Android TV runs at density 2.0, so the screen is 960×540 dp and **1 dp = 2 px at
1920×1080**. Checked on ARVIO's own screenshot `A/screenshots/home_v190.png`: an unfocused landscape card spans x=512..932 = 420 px = 210 dp
(`HOME_TV_LANDSCAPE_CARD_WIDTH_DP = 210`, `UI/screens/home/HomeViewModel.kt:254`). The card gap is 28 px = 14 dp (`HomeScreen.kt:4301`).
ARVIO Web sizes with `clamp(min, Nvw, max)` against a 1920 px desktop; at 1920 the web values land on the same "dp × 2" numbers (card
`clamp(245px, 20.5vw, 392px)` = 392 px, `W/app/globals.css:1420-1426`; rail inset `3.35vw` = 64 px, `globals.css:1405-1406`).
Below, "px@1080" = TV dp × 2.

Our app renders at 1920 CSS px wide with system font sizes of 12-17 px (`APP/shell/Shell.tsx:251`, `APP/screens/live/styles.ts:23-33`,
`APP/screens/movies/grid.tsx:40`). At the same screen ARVIO body text is 28 px. **Our UI is drawn at about half of ARVIO's scale.** That one
fact explains most of "it looks bad from the sofa".

---

## 1. Summary: the ten differences that matter most

| # | ARVIO | Ours (evidence) | Take |
|---|---|---|---|
| 1 | One palette: near-black background `#08090A`, text `#EDEDED` at 100/70/50/30 %, **white** focus, a single green/yellow/red accent set (`UI/theme/Color.kt:14-37,68-110`) | Four unrelated palettes: `APP/ui/index.tsx:7` (accent `#4f8cff`), `APP/screens/live/styles.ts:5` (focus `#2b6cff`, accent `#f0b429`), `APP/screens/movies/grid.tsx:31` (focus `#f5c518`, badge `#7a1f1f`), detail primary `#2b4cd8` (`APP/screens/detail/ui.tsx:10`) | one token file (§13) |
| 2 | Type scale at 2× ours: section 18-20 sp (36-40 px), card title 15 sp (30 px), body 14 sp (28 px), hero overview 14 sp (28 px) (`UI/theme/Typography.kt`, `UI/skin/ArvioSkinTokens.kt:124-174`) | 12-20 px everywhere; nav 16 px (`Shell.tsx:251`), home h2 20 px (`APP/screens/home/index.tsx:20`) | scale ×2 (§2.2) |
| 3 | Home = full-bleed backdrop + three scrims + clear-logo hero + rows anchored in the bottom 35 % (`HomeScreen.kt:1440-1575`, `3929-3981`) | Two plain poster rows on flat background, no hero (`realrun/06-home.png`) | §3 |
| 4 | Focus = 2.5 dp white ring + scale 1.045 in 105 ms, highlight switches instantly (`UI/components/MediaCard.kt:102,168`, `UI/skin/ArvioFocus.kt:89,96-97`) | Yellow 3 px border + scale 1.04 in Movies (`grid.tsx:36-37`), solid blue row fill in Live (`live/styles.ts:5`, `realrun/03-live.png`), blue 2 px border in the top bar (`Shell.tsx:250`) | one focus primitive (§4.2) |
| 5 | No playability badge on catalogue cards; quality/format badges only inside the source picker | "Compatibilità sconosciuta" on almost every poster (`grid.tsx:77-79`, `realrun/04-film.png`) | drop from cards; show in versions list only, never probe to fill it (§11) |
| 6 | Missing artwork = card title text on a dark gradient (`MediaCard.kt:72-77,256-272`); Web uses an icon (`W/components/media/MediaCard.tsx:250-263`) | Two-letter initials "IM", "T-", "K-" (`grid.tsx:76`, `realrun/06-home.png`) | title text, never initials, for VOD |
| 7 | Details: backdrop + left/top/bottom scrims, logo 72 dp tall, `date | genres | runtime` line, IMDb chip, collapsed icon buttons that expand on focus, episode rail of 300 dp 16:9 cards (`UI/screens/details/DetailsScreen.kt:2050-2440`, `3917-4065`) | Poster stretched full-bleed with no scrim, title in plain text, a single blue button (`realrun/07-dettaglio-film.png`, `APP/screens/detail/index.tsx:141-145`) | §5 |
| 8 | Live TV: 232 dp category drawer, mini player 304×147 dp, info column, EPG below with 32 dp rows and a white-outline focus (`UI/screens/tv/live/LiveTokens.kt:86-112`) | Three panes with a solid-blue focused row and an empty right pane (`realrun/03-live.png`) | §6 |
| 9 | Player chrome: full-width bottom gradient, round icon buttons that fill white on focus, 4→8 dp trackbar, top-left metadata, top-right clock and "Ends at", auto-hide 5 s (`UI/screens/player/tv/TvPlayerControls.kt:128-460`, `PlayerScreen.kt:3260-3263`) | A boxed panel with key hints and a text "Indietro" button (`realrun/08-riproduzione.png`, `APP/screens/player/index.tsx:333-344`) | §7 |
| 10 | Bundled Inter variable font (`UI/theme/Fonts.kt:15-21`), Web `font-family: Inter, ui-sans-serif, …` (`W/app/globals.css:36`) | System font (no `fontFamily` anywhere except a monospace log, `APP/screens/settings/Sections.tsx:381`) | ship Inter (§2.2) |

---

## 2. Design tokens

### 2.1 Colours (TV, `UI/theme/Color.kt`, `UI/skin/ArvioSkinTokens.kt:95-108`; Web `W/app/globals.css:8-24,1287-1293`)

| Token | Value | Use |
|---|---|---|
| `bg` | `#08090A` (`Color.kt:68`); OLED option `#000000` (`Theme.kt:77-79`); Web `#000000` | app background |
| `surface` | `#0D0D0D` (`Color.kt:69`) | card fill behind art |
| `surfaceRaised` | `#1A1A1A` (`Color.kt:70`) | badges at 62-85 % alpha, menus |
| `text` | `#EDEDED` (`Color.kt:14`) | primary text |
| `textSecondary` / `tertiary` / `disabled` | `#EDEDED` at 70 % / 50 % / 30 % (`Color.kt:90-93`) | metadata, hints |
| `border` light / medium | `#EDEDED` at 12 % / 30 % (`Color.kt:98-100`) | separators, rest outlines |
| `focus` | `#FFFFFF` (`Color.kt:129-131`), user-overridable accent (`UI/skin/ArvioSkin.kt:39-57`) | focus ring, focused button fill |
| `focusGlow` | white 20 % (`Color.kt:131`), but **disabled**: `glowWidth = 0.dp, glowAlpha = 0f // No glow for performance` (`ArvioSkinTokens.kt:187-188`) | none |
| `gold` (IMDb, stars) | `#FFCD3C` (`Color.kt:35`) | IMDb chip, ★ ratings |
| `green` | `#00D588` (`Color.kt:36`) | watched check, "new episode" |
| `red` / `danger` | `#E74C3C` / `#DC2626` (`Color.kt:106-108`) | LIVE pill, errors |
| `warning` | `#F39C12` (`Color.kt:109`) | warnings |
| `inCinema` | `#8AD5FF` (`HomeScreen.kt:1925`) | "In cinema" pill |
| format badges | 720p/IMAX `#06B6D4`, Dolby Vision `#EC4899` (`Color.kt:116-117`) | source list only |
| inProgress | `#757575` (`ArvioSkinTokens.kt:107`) | clock icon |
| Web glass | `rgba(16,18,22,.66)` / `.82`, line `rgba(255,255,255,.18)`, panel radius 20 px (`globals.css:1288-1292`) | web panels |

Live TV has its own near-black ramp so panels lift a few lumens (`UI/screens/tv/live/LiveTokens.kt:22-60`): `Bg #070809`, `Panel #13171A`,
`PanelRaised #202022`, `RowStripe #0E0E0E`, `Divider #2C2C2C @ 40 %`, `DividerStrong #383838`, `Fg #F5F5F8`, `FgDim #B5B6BE`, `FgMute #7D7E86`,
`FocusBg #272727`, `FocusRing #FFFFFF`, `LiveRed #FF3B30`, `Online #4ADE80`. Category brand pairs (bg/fg): News `#8A2F2F/#FDE7D4`, Sport
`#0B6131/#EAFFF1`, Movies `#1A1A2E/#F5C26B`, Series `#3A1552/#E9D2FF`, Kids `#F3B13A/#1A1308`, Music `#2A2A6E/#C8D4FF`, Docs `#1D3F3A/#CFE9E3`,
General `#1B2B5A/#E8EFFB`.

### 2.2 Typography (Inter; `UI/theme/Typography.kt`, `UI/skin/ArvioSkinTokens.kt:124-174`)

| Style | sp | px@1080 | Weight | Line height | Letter spacing | Where |
|---|---|---|---|---|---|---|
| heroTitle | 48-50 | 96-100 | Black 900 | 52-56 sp | −0.5…−1 sp | title fallback when no logo (Home uses 40 sp uppercase, +2 sp tracking, `HomeScreen.kt:1962-1969`) |
| sectionTitle | 20 (Home rows use 18) | 40 (36) | Bold | 26 sp | 0.4-0.5 sp | row titles (`HomeScreen.kt:4470-4479`) |
| cardTitle | 15 | 30 | SemiBold | 20 sp | 0 | under cards |
| bodyLarge | 18 | 36 | Medium | 24 sp | 0 | large overview |
| body | 14 | 28 | Regular | 20 sp (hero 19 sp) | 0 | overview, descriptions |
| hero meta | 13 | 26 | Bold | | | `date | genre | runtime` (`HomeScreen.kt:2063-2125`) |
| label / button | 12-14 | 24-28 | Bold | 16-20 sp | 0.4-0.5 sp | pills, buttons |
| caption | 11 | 22 | Medium | 14 sp | 0.3-0.4 sp | small meta |
| badge | 9 | 18 | Bold | 12 sp | 0.4-0.5 sp | card badges |
| clock (player) | 15 | 30 | Medium | | | `TvPlayerControls.kt:184-190` |

Text on artwork always carries a shadow: hero `Shadow(black 90 %, offset (0,2), blur 8)` (`HomeScreen.kt:1896-1908`); card titles
`Shadow(black, offset (2,2), blur 6)` (`MediaCard.kt:521-529`); row titles `black 80 %, (1,1), blur 4` (`HomeScreen.kt:4474-4478`).
Unfocused card title is text at 85 %, focused 100 % (`MediaCard.kt:530-534`).

Web scale at 1920×1080 (`W/app/globals.css`, `W/app/home.css`): nav `clamp(18px,1.45vw,28px)` 600-650 weight (`globals.css:127-142`);
hero `h2 clamp(40px,5.2vw,86px)` weight 820, line-height .95 (`globals.css:276-283`); hero copy `clamp(18px,1.5vw,29px)` line-height 1.48,
3 lines (`home.css:8-18`); hero meta `clamp(15px,1.15vw,22px)` (`home.css:30-38`); rail heading `clamp(25px,1.98vw,38px)` weight 780
(`globals.css:378-384,1411-1416`); card title `clamp(16px,1.22vw,23px)` weight 720 (`globals.css:1449-1455`); card meta `clamp(13px,.95vw,16px)`
at 62 % (`globals.css:1459-1463`).

Nuvio for comparison (`N/Tokens.kt:126-170`): 11/12/13/14/15/16/18/22/26/28/32/38/48 sp, display tracking −1.2 sp, label +0.8 sp.

### 2.3 Spacing, radii, elevation

- Spacing scale 4/8/12/16/24/32/48/64 dp (`ArvioSkinTokens.kt:109-118`).
- Radii sm 8, **md 12 (cards)**, lg 16 dp (`ArvioSkinTokens.kt:119-123`); top-bar chips 16 dp (`UI/components/AppTopBar.kt:244`); detail
  buttons 12 dp (`DetailsScreen.kt:3926`); Live panels/cards 8 dp, EPG cells 3 dp, video 4 dp (`LiveTokens.kt:106-109`).
  Web: card poster 16 px, buttons `clamp(16px,2.2vh,24px)`, chips 9 px, panels 20 px (`globals.css:1428-1432,296-307,719-726,1292`).
- Screen gutters: Home/Details start 36 dp (72 px) (`HomeScreen.kt:968`, `DetailsScreen.kt:2135`); top bar 28 dp sides
  (`AppTopBar.kt:62`); player 48 dp sides (`TvPlayerControls.kt:208`). Web gutter `3.35vw` = 64 px.
- Elevation: card 4 → 32 focused, modal 48 (`UI/theme/AnimationConstants.kt:113-120`); in practice focus uses `translationZ 8 dp`
  (`ArvioSkinTokens.kt:189`). Web shadow `0 18px 48px rgba(0,0,0,.42)` (`globals.css:23`), focused card `0 18px 52px rgba(0,0,0,.58)`.

### 2.4 Motion (`UI/theme/AnimationConstants.kt`, `ArvioSkinTokens.kt:175-190`)

| Token | ms | Easing | Use |
|---|---|---|---|
| focus scale | **105** (`ArvioFocus.kt:89`); token 120 | ease-out `cubic-bezier(0,0,.2,1)` | card / button focus |
| focus highlight | **0** (instant on and off: "fading out leaves two highlighted cards", `ArvioFocus.kt:96-97`) | | ring |
| rest-border fade | 150 | ease-out | card rest outline (`ArvioFocus.kt:100-108`) |
| fast | 150 | | colour changes (top-bar chips, buttons) |
| normal | 200 | | |
| screen transition | 150 | | |
| emphasis | 300 | FastOutSlowIn `(.4,0,.2,1)` | details rails expand (`DetailsScreen.kt:2151-2156`) |
| backdrop settle + crossfade | **420 delay + 420 fade** | linear tween | Home backdrop (`HomeScreen.kt:1455-1462`, `724-729`) |
| row scroll | 150 (180 for jumps ≥ 3, **115 while fast-scrolling**) | | `HomeScreen.kt:4436-4442` |
| column scroll | 120 (150 for jumps ≥ 3) | | `HomeScreen.kt:3958-3962` |
| fast-scroll window | 650 since last key | | `HomeScreen.kt:1034` |
| shimmer | 1200 loop | linear | skeletons (`UI/components/SkeletonLoader.kt:52-76`) |
| image crossfade | **0 on TV**, 250 on phones | | `MediaCard.kt:197,218` |
| springs | focus stiffness 400 / damping .75; gentle MediumLow/.8; tight 500/.85 | | `AnimationConstants.kt:71-85` |
| player chrome | fade-in 150, fade-out 200; live HUD 200/200 | | `TvPlayerControls.kt:128-132`, `FullscreenHud.kt:255-258` |

Web (`W/app/globals.css`, `home.css`): card `transform 220ms cubic-bezier(.2,.8,.2,1)` (`globals.css:1743-1748`); poster image fade-in 420 ms
(`globals.css:569-579`); hero backdrop fade 420 ms (`home.css:224-235`); hero copy rises in 460 ms with 40 ms stagger (`home.css:48-52`);
player bars `opacity 250ms` (`W/components/player/player.css:39,134`); all animations off under `prefers-reduced-motion` (`home.css:271-273`).

Nuvio (`N/Tokens.kt:103-115`): 0/150/220/300 enter/250 exit/400/700 ms, standard easing `cubic-bezier(.2,0,0,1)`.

---

## 3. Home

### 3.1 TV (Compose)

Layers, back to front (`UI/screens/home/HomeScreen.kt:1440-1760`):

1. **Full-screen backdrop** of the focused item. The URL only "settles" 420 ms after the last D-pad event (`HomeScreen.kt:1443-1462`), then a
   second image fades in over the first in 420 ms and only after it decoded (`HomeBackdropCrossfade`, `HomeScreen.kt:678-790`). Holding a key
   never loads intermediate backdrops.
2. **Scrims** drawn once with `drawWithCache` (`HomeScreen.kt:1508-1574`):
   - left, over 66 % of the width: black 95 % at 0, 88 % at .12, 72 % at .22, 50 % at .32, 30 % at .42, 10 % at .55, 0 at .65;
   - top, over 26 % of the height: 70 % → 45 % at .06 → 15 % at .15 → 0 at .25;
   - bottom, over the last 16 %: 0 until .85 → 50 % at .92 → 85 % at 1.
3. **Top bar** (`UI/components/AppTopBar.kt:57-62,119-188`): 82 dp tall in a 98 dp gradient band (black 72 % → 36 % → transparent), 28 dp side
   padding, 12 dp top. Left: profile avatar 36-40 dp. Centre: icon + label chips (Search, Home, Watchlist, TV), 18 dp icon, 14 sp SemiBold,
   padding 14×9 dp, radius 16 dp, 10 dp apart; focused fill white 20 %, selected white 10 %, idle text 68 %, idle icon 62 %, selected
   text/icon in the accent; focus scale 1.05 in 100 ms (`AppTopBar.kt:196-266`). Right: settings gear and a 15 sp clock at 55 %.
4. **Hero text block** top-left (`HomeHeroLayer`, `HomeScreen.kt:2300-2347`): top = 98 + 16 dp, start 36 dp, end 400 dp. Clear-logo image fitted
   in 320×72 dp, left-aligned, no crossfade (`HomeScreen.kt:1914-1960`); fallback = uppercase title 40 sp Black. Below it, one metadata line
   `date | genre / genre | runtime` (13 sp Bold, separators at 60 %), then a second line with network logo (52×16 dp) `|` IMDb badge `|` budget
   (`HomeScreen.kt:2058-2205`). Overview 14 sp/19 sp, 420 dp wide, 3 lines (2 when compact) (`HomeScreen.kt:2208-2233`). IPTV items show a red
   `LIVE` pill (`#E74C3C`, radius 8, 11 sp Black) plus the channel group (`HomeScreen.kt:2001-2033`).
5. **Rows**, anchored to the bottom (`TvHomeRowsLayer`, `HomeScreen.kt:3868-4070`): viewport = 35 % of the screen height clamped to
   260-340 dp (238 dp under 600 dp) (`HomeScreen.kt:3931-3932`). The list scrolls so the **focused row is always the top row of that
   viewport**; rows above it are clipped. Row height 202 dp (landscape) / 245 dp (poster) (`HomeScreen.kt:4006-4007`). Row title 18 sp Bold
   white with shadow, 6 dp above cards (`HomeScreen.kt:4462-4482`); cards with 8 dp top/bottom padding, 14 dp apart (`HomeScreen.kt:4301,
   4495-4503`).
6. **Focus rail**: the focused card stays in the **first visible slot** and the row slides under it ("Allowing a leading comfort item made
   focus sit on the second tile", `HomeScreen.kt:4395-4402`). Jumps > 7 items snap without animation (`HomeScreen.kt:4426-4428`).
7. At startup only a 3-row window is composed (`HomeScreen.kt:3887-3904`); empty rows render 8 placeholder cards (`HomeScreen.kt:4302-4316`).

What it looks like: `A/screenshots/home_v190.png` (logo + metadata + overview in the left 55 %, artwork visible on the right, one row of
16:9 cards with the focused one ringed in white).

### 3.2 Web

- Hero (`W/components/home/HomeHero.tsx`, `W/app/home.css`, `W/app/globals.css:248-307,1348-1360`): `min-height: min(100vh, 920px)`; backdrop is
  an `<img>` with `srcSet` w780/w1280, `sizes="100vw"`, `fetchPriority="high"`, `object-position: 68% center`, 420 ms fade (`HomeHero.tsx:112-115`,
  `home.css:224-235`). Copy box `min(820px, 54vw)`. Logo `max-width min(46vw,520px)`, `max-height clamp(110px,18vh,200px)` (`globals.css:1012-1018`).
  Meta: type · year · runtime · genres + IMDb (`HomeHero.tsx:96-128`). Buttons: Play (white gradient `#fff→#dcdcdc`, dark text, 66 px tall,
  24 px radius) and More Info (white 10.5 % glass) (`globals.css:296-319,1358-1384`).
- Rotation every **8000 ms** (`W/lib/homeHero.ts:22`), paused while the copy has focus or hover and off under reduced motion (WCAG 2.2.2,
  `HomeHero.tsx:49-56,116-119`). The hero box is reserved from first paint with skeleton bars so nothing shifts (`HomeHero.tsx:140-146`).
- First rail overlaps the hero by `clamp(-150px,-17vh,-96px)` (`globals.css:1354-1357`); rails use `content-visibility: auto` with a 360 px
  intrinsic size (`globals.css:346-362`) and load when within 600 px of the viewport (`W/components/media/LazyRail.tsx:104-126`).

---

## 4. Cards

### 4.1 Sizes and aspect ratios

| Card | TV dp (px@1080) | Aspect | Web @1920 | Source |
|---|---|---|---|---|
| Home landscape | **210 (420)** × 118 | 16:9 | `clamp(245px,20.5vw,392px)` = 392 | `HomeViewModel.kt:254`, `globals.css:1420-1426` |
| Home poster | **105 (210)** × 157.5 | 2:3 | `clamp(150px,12vw,210px)` = 210 | `HomeViewModel.kt:256`, `globals.css:1212-1220` |
| MediaCard default | 280 | 16:9 | | `MediaCard.kt:84` |
| Episode | **300** (292 below 1400 dp wide), 16 dp apart | 16:9 | | `DetailsScreen.kt:3175-3214` |
| Cast | 72 circle in a 90 column, 16 dp apart | 1:1 | | `DetailsScreen.kt:3266-3307,4545-4620` |
| Season tab | min 96 wide, 36 tall, 8 dp apart | | | `DetailsScreen.kt:4365-4432,2851-2877` |
| Live mini player | 304 × 147 | ~2:1 | | `LiveTokens.kt:96-97` |
| "View all" tile | same box as the row's cards | 16:9 / 2:3 | | `W/app/home.css:337-363` |

Poster rows were made ~5 % narrower so the 1.05 focus zoom fits the row height ("Poster rows felt too tight vertically when focused",
`HomeScreen.kt:4294-4299`). Landscape is the default card layout; poster is a per-profile and per-row option (`UI/components/CardLayoutMode.kt:38-80`).
Nuvio derives landscape width as `poster × 180/110` with aspect 1.77 (`N/PosterCardDimensions.kt:6-13`).

### 4.2 Anatomy and focus (`UI/components/MediaCard.kt:80-560`, `UI/skin/ArvioFocus.kt`)

- Shape radius 12 dp; fill `surface #0D0D0D`; **rest outline** 0.5 dp white at 20 % (`showRestBorder = true`, alpha .4 × .5, `ArvioFocus.kt:100-108,
  168,175`).
- **Focus**: ring 2.5 dp white (`jumpBorderWidth`, `MediaCard.kt:168`), drawn over the artwork; scale **1.045** around the centre
  (`MediaCard.kt:102,241`); press 0.97; `zIndex 1` so the zoom overlaps neighbours (`MediaCard.kt:225-228`); scale animates 105 ms ease-out,
  ring appears/disappears instantly. Only cards that were ever focused get an animation coroutine (`ArvioFocus.kt:79-94`).
- No gradient over artwork ("Gradient removed per user feedback", `MediaCard.kt:172`). Landscape cards overlay the TMDB clear-logo bottom-left,
  52 % wide, 48 dp tall, 10/18 dp insets; poster cards never do ("looks double-stamped", `MediaCard.kt:366-388`).
- Below the art (8 dp gap): title 15 sp SemiBold, 1 line, with shadow, then `"{type} · {year}"` (e.g. "Movie · 2024") (`MediaCard.kt:510-560`).
- Missing art: title text at 72 % white, 3 lines, centred on a `#1A1A1A → #0D0D0D` gradient (`MediaCard.kt:72-77,256-272`). Placeholder cards
  use the shared shimmer.
- Continue-watching: progress bar 5 dp, inset 8/6 dp, track black 48 %, fill white 92 % (`MediaCard.kt:398-420`); badges 9 sp Bold on
  `surfaceRaised` 62-85 %, radius 8, padding 8×4 dp: top-right "time left"/"New episode", top-left "N eps left", bottom-right `S1 E3`
  (`MediaCard.kt:421-497`). Watched: 14 dp green ring with check, bottom-right (`MediaCard.kt:389-396,932-947`).
- Web final focus state (`W/app/globals.css:1743-1780`): ring `0 0 0 2px accent@76%` + `0 18px 52px rgba(0,0,0,.58)`, image zoom 1.045 inside
  the clipped poster, card `translateY(-5px)`, 220 ms; poster bottom 48 % darkened to 58 % (`globals.css:1433-1440`).

---

## 5. Details page (TV)

Layout (`UI/screens/details/DetailsScreen.kt:2050-2575`, `UI/components/DetailsTvHeroLayout.kt`; screenshot `A/screenshots/details_v190.png`):

- Backdrop full-screen, sized by `TmdbImageSizing.forSlot` to the screen in px (`DetailsScreen.kt:2052-2066`). Falls back to `item.image`
  (the poster) when there is no backdrop, the same as us, but the scrims below keep text readable.
- Scrims: horizontal black 88 % → 80 % at .20 → 66 % at .40 → 50 % at .55 → 30 % at .68 → 0 at .80; top 50 % → 25 % at .05 → 0 at .12; bottom
  0 until .85 → 50 % at .92 → 85 % (`DetailsScreen.kt:2068-2131`). Radial vignette removed for TV performance (`DetailsScreen.kt:2132`).
- Hero column: start 36 dp, end 400 dp (240 when compact with episodes), top 98 + 16 dp (`DetailsScreen.kt:2135-2143`). Logo 72 dp tall
  (64 under 720 dp, 48 compact), up to 320 dp wide; text fallback 24 sp (`DetailsScreen.kt:2194-2230`). Metadata row 13 sp Bold white,
  `|` separators at 60 %; second row network logo 52×16, IMDb badge (28×14 logo), budget 12 sp at 74 % (`DetailsScreen.kt:2271-2408`). Overview
  14 sp/19 sp, width `min(820 dp, 66 % of screen)` but ≥ 420 dp (`DetailsScreen.kt:2417-2440`).
- **Action buttons** (`PremiumActionButton`, `DetailsScreen.kt:3917-4065`): radius 12, icon 20 dp, vertical padding 8 dp, 12 dp apart. Play
  is the primary; Sources, Trailer, Watched, Watchlist, Collection, Add to list are **icon-only and grow to show their label only while
  focused** (width animates 150 ms ease-out, padding 140 ms, label fades in and slides 6 dp). Focused = accent fill (white) with black content
  (luminance check), scale 1.05 spring (damping .8, stiffness 400); unfocused = transparent, white 90 %. In the screenshot the Play button
  reads "Start E1-S1": it carries the resume/next-episode target.
- Rails area at the bottom: resting height `0.38 × screen` clamped to 252-272 dp with episodes (226-246 posters, 210-226 otherwise). Moving
  focus into deeper rails (cast, similar, collection) expands it by 175 dp (135 compact) in 300 ms FastOutSlowIn while the hero fades to
  35 % (`DetailsScreen.kt:2145-2186`). Rails start 24 + 12 dp in, 4 dp apart (`DetailsScreen.kt:2702-2715`).
- Seasons: text tabs 13 sp, focused = white pill with black text, selected = white text + 2 dp underline, idle 60 % (`DetailsScreen.kt:4365-4432`).
- Episode card (`DetailsScreen.kt:4067-4300`): 16:9, 300 dp; top row of pills `S1 • E01`, air date, `★ 7.7` (black 55 %, radius 8, 10 sp, padding
  6×3 dp); bottom gradient black 18 % → 5 % → 65 % → 95 %; title 13 sp, description 10 sp at 92 %, 3 lines; watched check 16 dp green; progress
  4 dp (track white 30 %); focused border 3 dp, selected 2 dp; optional spoiler blur 20 dp on unwatched stills.
- Cast: 72 dp circles, focus scale 1.08 (medium-bouncy spring), 3 dp ring, name 11 sp, role 10 sp at 50 % (`DetailsScreen.kt:4526-4625`).
- Person page (`A/screenshots/player.png` is in fact the person modal): photo 160×160 dp radius ~10, bio body, "Known For" 16:9 cards with
  title + year · type overlaid bottom-left.

Web details (`W/components/details/DetailsDrawer.tsx`): clear-logo (`detail-clearlogo`) or text title, IMDb logo chip, service logos, cast images
`loading="lazy"`, below-the-fold sections mounted by an IntersectionObserver with a 400 px margin (`DetailsDrawer.tsx:90-97,472-499,558`).

---

## 6. Live TV and EPG

### 6.1 TV (`UI/screens/tv/live/`; screenshots `A/screenshots/live_tv_v1991.png`, `live_tv_v184.png`)

Tokens (`LiveTokens.kt:73-112`):

| Token | dp | px@1080 |
|---|---|---|
| Content top inset | 74 | 148 |
| Category drawer expanded / collapsed | 232 / 52 | 464 / 104 |
| Drawer row | 36 (48 on touch) | 72 |
| Mini player | 304 × 147 | 608 × 294 |
| EPG channel column | 196 (212 wide) | 392 |
| EPG row / header | 32 / 32 | 64 / 64 |
| EPG time scale | 4 dp per minute, 120 dp per half hour | 240 px / 30 min |
| Panel / card / cell / video radius | 8 / 8 / 3 / 4 | |
| Focus border / active indicator | 2 / 3 | |
| Type: channel name 12 sp W600, cell title 11 sp, programme 10 sp, synopsis 10 sp, category 12 sp, badges/time/number 8 sp | | |

Layout: category drawer on the left (Favorites, Recent, All Channels with counts, provider groups, Countries), mini player top-centre with a red
`LIVE` bug, an info column to its right (channel badge + name + "4K · News", `NOW 11:30 — 12:00`, title, synopsis, `NEXT 12:00` title), and the
EPG grid underneath with a "NOW 12:00" pill in the time header. The drawer slides 240 ms, its content fades 180 ms (`CategorySidebar.kt:146-156`).

Focus in the guide (`LiveFocusOutline.kt:15-45`): only drawing changes, never size: a 2 dp white ring with a 6 dp black inner keyline at 90 %
("keeps the white focus ring visible on white artwork"), fading in 70 ms and out 120 ms. Row geometry is fixed ("row geometry does not change
with focus", `LiveTokens.kt:74`).

Browsing ≠ tuning: the info column shows the focused channel or programme, the video stays on the tuned channel ("Keep preview selection
separate from the channel attached to the video player", `MiniPlayer.kt:156-158`). Focus commits (EPG fetch, remembered channel) wait **450 ms**
of rest; the ring itself moves instantly (`LiveTvScreen.kt:1415-1443`).

Fullscreen live HUD (`FullscreenHud.kt`): auto-hide 5 s after the last key (`:152-162`), fade 200/200 ms, gradient black 70 % at top → 0 at 25 %,
clear to 45 %, 95 % at the bottom (`:255-272`); padding 48×24 dp; channel logo 68 dp; programme title 24 sp Bold; time window and "N min left"
14 sp; progress 4 dp → 6 dp when focused with a 16 dp thumb (`:840-880`); round buttons 42/54 dp, chips with `liveFocusOutline` radius 999.
Zap overlay (`QuickZapOverlay.kt:150-160,245-320`): fade + slide 1/6 height in 300 ms, out 200 ms; two columns 260 dp + 640 dp; rows 48 dp,
radius 8.

Account full (`LiveAccountBusyPanel.kt`): a 420 dp max panel on `PanelRaised`, 1 dp white 70 % border, radius 12, padding 20; title "This account
is full" 16 sp SemiBold; detail "The provider reports %1$d of %2$d streams in use." 12 sp; actions **Retry** and **Play anyway** (focused = white
fill, black text) (`A/app/src/main/res/values/strings.xml:953-957`). It stays on screen until the user retries, plays anyway, zaps or goes back.

### 6.2 Web (`W/components/livetv/livetv.css`, `GuideGrid.tsx`)

Three columns `clamp(200px,17vw,250px) | 1fr | clamp(250px,21vw,320px)`, 16 px gap (`livetv.css:169-175`); category buttons 40 px, radius 10,
13.5 px text (`:190-200`); channel row 40 px logo box 52×40, quality tag 10 px/800 (`:249-300`). Guide: 6 px per minute (`GuideGrid.tsx:12`),
sticky 232 px channel column, 34 px tick bar, 52 px rows with `content-visibility: auto`, blocks inset 7 px, live block teal 16 %, now-line 2 px
`#E50914` (`livetv.css:505-610`). Logos `loading="lazy" decoding="async"` (`ChannelLogo.tsx:34`).

---

## 7. Player overlay (VOD, TV)

`UI/screens/player/tv/TvPlayerControls.kt:128-460`:

- Fade in 150 ms, out 200 ms. Auto-hide **5000 ms** while playing and no menu is open, then focus returns to the container
  (`PlayerScreen.kt:3260-3270`). Web hides after **3000 ms** and arms only on the first `playing` event per source, so a rebuffer does not pop the
  bar (`W/components/player/overlay/VideoPlayer.tsx:700-725`).
- Top row: padding start 28, top 30, end 48 dp. Left: metadata chrome with a 2 dp accent rail, logo 230×44 dp or title 18 sp, meta 12 sp at 78 %,
  overview 13 sp at 76 % only when paused (`TvPlayerControls.kt:530-620`). Right: "Ends at HH:MM" 13 sp at 55 % and the clock 15 sp at 90 %.
- Bottom band: gradient transparent → black 20 % at .3 → 70 %; padding 48 dp sides, 24 dp top/bottom. One row of **round** icon buttons:
  subtitles, subtitle style, sources (40 dp, icon 20), rewind 10 (46/24), play/pause (56/32), forward 10 (46/24), aspect, next episode (40/20);
  gaps 12 dp, 20 dp between groups (`TvPlayerControls.kt:213-345`). Focused button = accent (white) circle, black icon, scale 1.15
  (`TvPlayerControls.kt:463-525`).
- Trackbar: 4 dp (8 dp when focused), track white 15 % (25 %), fill accent 80 % (100 %), radius 8; elapsed / remaining 13 sp in 55 dp boxes; a
  200 dp seek-preview card above the thumb (`TvPlayerControls.kt:352-458`). Quick-seek label dismisses after 2.2 s (`PlayerScreen.kt:303`).

Web (`W/components/player/player.css`): top bar ≥ 120 px with 48 px sides, title 30 px; 44 px round icon buttons at black 35 %, hover white 22 %;
96 px big-play; controls `padding: 24px clamp(20px,3vw,48px)`.

---

## 8. Images: sizing and loading

- **Request at slot size.** TV builds a Coil request with `.size(widthPx, heightPx)`, `Precision.INEXACT`, hardware bitmaps, a memory cache key that
  includes the size, `crossfade(0)` on TV (`MediaCard.kt:173-198`). Backdrops use the screen size (`HomeScreen.kt:735-750`).
- **TMDB rendition picker** (`A/app/src/main/kotlin/com/arflix/tv/util/TmdbImageSizing.kt:18-58`): official widths backdrop 300/780/1280,
  poster 92/154/185/342/500/780; picks the smallest width that covers the slot under crop (`max(slotW, slotH × aspect)`); never rewrites a URL to
  a bigger size; only `image.tmdb.org` URLs are touched, provider and logo hosts pass unchanged. Same rule as our DESIGN §4.5.
- Web: `srcSet` per kind (backdrop 300/780/1280, poster 185/342/500/780, logo 185/300/500, `W/lib/config.ts:44-51`) with `sizes`
  (`(max-width:680px) 42vw, (max-width:1180px) 31vw, (min-width:1800px) 360px, 300px` for landscape; posters `… 200px`; logos `170px`,
  `W/components/media/MediaCard.tsx:23-25,228-267`), `loading="lazy"`, `decoding="async"`, keyed `<img>` so a reused node never shows the previous
  title's art (`HomeHero.tsx:122-123`).
- Hero swaps logo, text and artwork **together** once the title's extras are known (≤ 1.2 s), so nothing pops in late (`HomeHero.tsx:58-77`).
- Logos: decoded as ARGB_8888 (no RGB565 banding) at 320×72 dp (`HomeScreen.kt:1934-1946`).

---

## 9. Animations and timings: what to copy

1. Focus ring on/off instantly; only scale animates (100-120 ms ease-out). Never animate border colour or opacity on focus loss.
2. Debounce expensive follow-ups, not the visual focus: backdrop 420 ms, live focus commit 450 ms, card prefetch none.
3. Shorter scroll animations while a key is held (115 ms vs 150-180 ms), snap on jumps > 7.
4. No blur, glow or radial gradients on TV (ARVIO removed them for performance: `ArvioSkinTokens.kt:187-188`, `DetailsScreen.kt:2132`).
5. One shared shimmer clock for all skeletons (`SkeletonLoader.kt:48-76`).

---

## 10. Nuvio (brief)

Nuvio's KMP app keeps everything in one token object (`N/Tokens.kt`): spacing 0.5-96 dp in small steps (`:19-48`), radii xs 4 / sm 6 / md 8 /
lg 12 / xl 16 / xxl 24 / full, with semantic aliases card 24, poster 12, button 16, chip full, dialog 28, player panel 24 (`:50-69`), opacity
tokens disabled .38 / secondary .70 / muted .60 / selected .15 / overlay .35/.56/.82 (`:85-100`), motion (§2.4), z-layers (`:184-193`). Default
background `#0D0D0D`, elevated `#1A1A1A`, card `#242424`; themes each define a `focusRing` (e.g. gold `#FFD45C`) (`N/ThemeColors.kt:14-46`). Useful
pattern for us: **semantic aliases on top of a raw scale**, so screens ask for `radius.poster`, not `12`.

---

## 11. UI patterns that touch provider connections (the user's requirement)

ARVIO's UI shows both good and risky patterns. Our rules from DESIGN §2.4, §5.11 and §5.12 stay authoritative; this section only marks what to
copy and what to avoid.

**Copy**

- **Focus never tunes.** The Live guide moves the ring instantly but commits after 450 ms and only for EPG and info; the video keeps the tuned
  channel (`LiveTvScreen.kt:1415-1443`, `MiniPlayer.kt:156-158`).
- **One player, moved, not duplicated.** ARVIO Web: "Reposition the existing player, never mount a second video/connection for preview"
  (`W/components/player/useLivePlayerDock.ts:6-74`): the docked preview and fullscreen are the same `<video>` with fixed-position bounds that track a
  placeholder slot. This is our §5.12 "single player surface", a working web implementation of it.
- **Zap throttle** of one step per 150 ms because "fullscreen zapping talks to the network on every step" (`LiveTvScreen.kt:222-225`). Our DESIGN
  §5.11 rule (wait 500 ms within 1.5 s of the previous press) is stricter. Keep ours.
- **Stop before open.** "Stop, close the old stream, make room, ask the panel only when required, and only then open a session. A cancelled zap
  opens nothing." (`LiveTvStreamGate.kt:33-36`). On background: `pause(); stop(); cancelRequests()` (`LiveTvPlaybackSession.kt:17-24`).
- **Account-full panel** with Retry / Play anyway that stays until the user acts (§6.1), and the network wait capped at 30 s
  (`LiveTvStreamGate.kt:18-26`).
- Home channel previews are gated by a per-channel policy lookup (`HomeScreen.kt:1268-1283`, `HomeViewModel.kt:1142-1151`) and only start after
  the user navigated (`HomeScreen.kt:1272-1274`).

**Do not copy**

- **Prewarm on focus in the source list.** Focusing a row in the sources/versions picker warms that stream and the next two
  (`DetailsScreen.kt:1163-1166`, `PlayerScreen.kt:5461-5463`, `DetailsViewModel.kt:2232-2248`), and opening the list warms the top three
  (`DetailsViewModel.kt:2250-2268`). For IPTV VOD ARVIO now allows this only when the account is explicitly unlimited
  (`A/app/src/main/kotlin/com/arflix/tv/data/repository/StreamRepository.kt:4502-4517`). For us: no warm-up, no `HEAD`/`GET` on focus, ever.
- **Video previews on Home** (IPTV hero preview and YouTube trailers in cards). Our Home stays images-only; a preview is opt-in per DESIGN §5.3.
- **Playability probing to fill badges.** ARVIO shows no playability badge on cards. Our "Compatibilità sconosciuta" badge comes from
  `ctx.canPlay(idx)` (`APP/screens/movies/grid.tsx:62,77-79`). If it stays anywhere, it belongs in the versions list and is fed by metadata
  (extension, container, codec tags), never by opening the stream.
- Images from the provider host (channel logos, VOD posters) are HTTP requests, not stream slots, but they share the host. They go through the
  image lane with the held-key rule of DESIGN §4.5. They must not wake the stream lane.

---

## 12. Gap list for our app (screen by screen)

| Screen | Now (`realrun/*.png`, code) | Target from ARVIO |
|---|---|---|
| Shell / top bar | Text-only items 16 px, focus = 2 px blue border, a debug "worker" label at the right (`APP/shell/Shell.tsx:216,246-253`) | Centred icon + label chips 28 px, focused white 20 % fill, selected white 10 % + accent text, clock right at 55 %, black→transparent gradient band (§3.1 item 3). Hide the thread label outside diagnostics |
| Home | Two poster rows, no hero, initials placeholders, a badge on every card (`06-home.png`, `APP/screens/home/index.tsx:17-24,70`) | Backdrop + scrims + hero (logo / title, meta line, 3-line overview) + bottom row viewport with the focus-rail (§3.1); Continue watching as 16:9 cards with a 5 dp progress bar |
| Movies / Series grid | 154 px posters, yellow focus border, red/grey badge strip, 14 px titles (`04-film.png`, `grid.tsx:31-52`) | 210 px posters (105 dp), white 5 px ring (2.5 dp) + scale 1.045, title 30 px SemiBold at 85 % → 100 %, `Movie · 2024` subtitle, no badge |
| Detail | Poster stretched full-bleed, no scrim, 30 px title, one blue button, "Compatibilità sconosciuta" under it (`07-dettaglio-film.png`, `APP/screens/detail/index.tsx:43-46,141-145`, `ui.tsx:8-13`) | Backdrop (TMDB via `meta-tmdb`) + three scrims, logo 144 px tall max 640 wide, `date | genres | runtime` + IMDb chip, 3-line overview, Play pill + icon buttons expanding on focus, rails at the bottom (§5) |
| Live | Solid blue focused row, logos with initials, right pane mostly empty text (`03-live.png`, `live/styles.ts:5-48`) | Near-black panel ramp, 2 dp white ring + black keyline (no fill), drawer 464 px, info column (NOW/NEXT with times, synopsis), red LIVE pill, progress in the accent (§6) |
| Player HUD | Boxed panel, key hints, text "Indietro" button, blue current-row fill (`08-riproduzione.png`, `APP/screens/player/index.tsx:333-344`) | Full-width gradient, channel logo 136 px, title 48 px Bold, time window and "N min left", 8 px progress, round icon buttons, auto-hide 5 s (§6.1, §7) |
| Fonts | System font | Inter, static weights 400/500/600/700/900 (`@fontsource/inter`, avoids variable-font support gaps on old Chromium) |

---

## 13. Proposed token object for `APP/ui/` (proposal only; nothing was edited)

Values are in ARVIO TV dp; `dp(n)` scales them to the window, so the same table works at 1920 CSS px (Tizen/webOS/desktop, ×2) and on an
Android TV WebView at 960 CSS px (×1). `useWindowDimensions` is a documented React Native / react-native-web API.

```ts
// apps/iptv/app/src/ui/tokens.ts (proposal)
export const color = {
  bg: '#08090A', surface: '#0D0D0D', raised: '#1A1A1A',
  text: '#EDEDED', text70: 'rgba(237,237,237,0.70)', text50: 'rgba(237,237,237,0.50)', text30: 'rgba(237,237,237,0.30)',
  line12: 'rgba(237,237,237,0.12)', line30: 'rgba(237,237,237,0.30)',
  focus: '#FFFFFF', onFocus: '#000000', keyline: 'rgba(0,0,0,0.9)',
  gold: '#FFCD3C', green: '#00D588', red: '#E74C3C', live: '#FF3B30', warn: '#F39C12',
  live_bg: '#070809', live_panel: '#13171A', live_raised: '#202022', live_fgDim: '#B5B6BE', live_fgMute: '#7D7E86',
} as const;
export const type = {           // [size dp, lineHeight dp, weight]
  hero: [40, 46, '900'], section: [18, 24, '700'], cardTitle: [15, 20, '600'], body: [14, 19, '400'],
  meta: [13, 18, '700'], label: [12, 16, '700'], caption: [11, 14, '500'], badge: [9, 12, '700'],
} as const;
export const space = { x1: 4, x2: 8, x3: 12, x4: 16, x6: 24, x8: 32, x12: 48, x16: 64, gutter: 36 } as const;
export const radius = { sm: 8, card: 12, chip: 16, panel: 8, cell: 3, pill: 999 } as const;
export const card = { landscapeW: 210, posterW: 105, gap: 14, episodeW: 300, castD: 72 } as const;
export const focus = { ring: 2.5, ringLive: 2, keyline: 6, scale: 1.045, scaleButton: 1.05, scaleIcon: 1.15, ms: 105 } as const;
export const motion = { fast: 150, normal: 200, emphasis: 300, backdropSettle: 420, backdropFade: 420, rowScroll: 150, rowScrollFast: 115,
  fastScrollWindow: 650, liveFocusCommit: 450, hudHide: 5000, shimmer: 1200 } as const;
export const layout = { topBar: 82, topBand: 98, rowsViewport: [0.35, 260, 340], rowH: { landscape: 202, poster: 245 },
  heroTextW: 420, heroEndPad: 400, liveDrawer: [232, 52], liveRow: 32, epgChannelCol: 196, epgDpPerMin: 4, miniPlayer: [304, 147] } as const;
// const { width } = useWindowDimensions(); const dp = (n: number) => Math.round(n * (width / 960));
```

Rules that go with it:

1. Screens import only `ui/tokens.ts`; the four local palettes (`ui/index.tsx:7`, `live/styles.ts:5`, `movies/grid.tsx:31-32`, `detail/ui.tsx:10-12`)
   go away.
2. One `FocusFrame` primitive: absolute-positioned ring (white, `focus.ring`) plus scale. The ring has no transition. Scale uses one transform.
   No layout change on focus. Live rows use the ring with the black keyline and no fill.
3. Text on artwork always uses `textShadowColor rgba(0,0,0,.9)`, `textShadowRadius 8`, `textShadowOffset {0,2}` (react-native-web supports these).
4. No `backdrop-filter`, no blur, no animated gradients on TV builds (ARVIO dropped them for performance; our DESIGN targets Chromium 68 TVs).
5. Images keep DESIGN §4.5 sizes; the hero backdrop uses `w1280` (tv) / `w780` (tv-low), changes only after 420 ms of focus rest, and the new
   image fades in only after it has loaded.

## 14. Do not copy from ARVIO

- The web stylesheet's layered "Phase N / premium pass" overrides with `!important` (`W/app/globals.css:1284-1480,1734-1800`;
  `home.css:313-316` notes its selectors need an extra class "so they win over the layered `.hero { … !important }` passes"). One token
  source avoids this.
- Prewarm on focus, Home video previews, trailer autoplay (§11).
- 8-9 sp badge text: fine on a 1080p panel at 2× (16-18 px), too small at tv-low with system fonts. Floor at 10 dp (20 px).
