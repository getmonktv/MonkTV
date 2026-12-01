# IPTV app UI: peer patterns and design tokens (w4)

This study looks at how TiviMate, OwnTV, StreamVault, Stremio and Jellyfin lay out their 10-foot UIs. It turns what they do into
concrete patterns and tokens for `apps/iptv/app` (react-native-web, norigin, Legend List). It is a design input only. No app source
was edited. The full screen-by-screen critique is not in this repository. Section 1 here keeps only the
evidence the tokens below have to fix.

Conventions:
- **dpx** is a design pixel on a 1920×1080 canvas. Section 5.1 defines how dpx becomes CSS px.
- Paths use these prefixes:
  - `app/` = `apps/iptv/app/src/`
  - `peers/` = `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/peers/`
  - `OT/` = `peers/owntv/app/src/main/java/tv/own/owntv/`
- Screenshots of our app: `scratchpad/realrun/0N-*.png` (1920×1080, not in this repository).
- TiviMate screenshots are the public Play Store images, saved to `scratchpad/tivimate-shots/tm1..5.jpg`. Their sizes are measured from
  marketing frames, so they are approximate (±10 %).

---

## 1. Why the current UI reads as "terrible": the measurable part

| # | Observation (screenshot) | Cause (code) | Rule it breaks |
|---|---|---|---|
| 1 | Body text is 14–17 px and badges are 11 px on a 1920-wide canvas (03, 04, 05) | `app/screens/live/styles.ts:32-33` (name 17, now 14); `app/screens/movies/grid.tsx:40-41` (title 14, badge 11); `app/screens/movies/grid.tsx:47` (rail count 12) | webOS App Self Checklist minimum is **20 px at 1920×1080** (14 px at 1280×720). Jellyfin's TV layout raises its base font to 125 % for this reason (`peers/jellyfin-web/src/styles/fonts.scss:43-47`, "Per WebOS and Tizen guidelines, fonts must be 20px minimum") |
| 2 | Three different focus looks: a solid blue row fill (Live), a yellow 3 px border with ×1.04 scale (posters), and a blue 2 px border (menu, pills, buttons) | `app/screens/live/styles.ts:26`, `app/screens/movies/grid.tsx:37`, `app/ui/index.tsx:42`, `app/shell/Shell.tsx:250`, `app/screens/detail/ui.tsx:12` | Samsung UX checklist 4.4: "The focus pattern or image should be similar or consistent within the same application. Avoid using various focus patterns." |
| 3 | On the focused Live row, secondary text is unreadable (03, "EPG non disponibile" on blue) | `#8D95A8` on `#2B6CFF` is **1.49:1**. White on it is 4.48:1 (computed, WCAG formula) | WCAG 4.5:1. StreamVault tests metadata ink at 4.5:1 (`peers/streamvault/docs/UI_VISUAL_SYSTEM.md:15`) |
| 4 | Three separate palettes with different "focus" colours | `app/ui/index.tsx:7`, `app/screens/live/styles.ts:4-6`, `app/screens/movies/grid.tsx:30-33` | No single token source |
| 5 | Fixed CSS-px geometry, `<meta viewport width=device-width>`, no scale factor | `web/index.html:5`. Fixed widths at `app/screens/live/styles.ts:12,14` (rail 280, preview 420) and `app/screens/movies/model.ts:104-107` (cells) | Samsung: the standard web-app resolution is **1280×720 on FHD models** and 1920×1080 on UHD ("always design your application for a 1920x1080 px screen"). On a 1280-wide viewport, today's 280+420 px side panes take 55 % of the width |
| 6 | No overscan margin: the top bar is padded 16 px and Live panes touch the edges (03, 04) | `app/shell/Shell.tsx:246`, `app/screens/live/styles.ts:11` | Android TV: 5 % margin (48 dp sides / 27 dp top-bottom on 960×540, i.e. 96/54 px at 1080p). Jellyfin uses 3.3 % (`librarybrowser.scss:1325-1333`). OwnTV uses 64 dpx (`OT/features/live/LiveScreen.kt:600`) |
| 7 | "Compatibilità sconosciuta" covers the top of every poster (04, 05, 06) | `app/screens/movies/grid.tsx:77-79` draws a badge for every verdict other than `yes` | No peer badges unknown playability. Stremio, OwnTV and StreamVault show rating chips or nothing |
| 8 | Times show "06:00 AM–12:00 AM" in an Italian UI (03, 08) | `app/screens/live/format.ts:5` passes `undefined` as the locale, so the browser locale wins over the UI language | DESIGN §5.17 (strings through the catalog, times via cached Intl) |
| 9 | The "EPG non disponibile" filler is shown as a real programme (03 preview pane) | the now/next path shows it, although DESIGN §5.6 says to drop these fillers | DESIGN §5.6 |
| 10 | The detail page draws a low-resolution provider image full-bleed with no scrim, and the title text sits on busy art (07) | `app/screens/detail/index.tsx:141` (`absoluteFillObject`, no gradient) | Peers dissolve the backdrop into the page (OwnTV `OT/features/series/SeriesScreen.kt:1966`, a 1400/1920-wide, 2:1 backdrop with dissolved edges). StreamVault puts the poster beside the text (`peers/streamvault/docs/images/MovieInfo.png`) |
| 11 | Placeholders read "T-", "K-" (06) | `app/screens/movies/model.ts:136-137` takes the first character of the 2nd word even when that word is "-". The Live version filters non-letters (`app/screens/live/channels.ts:108-109`) | — |
| 12 | A debug label "worker" sits in the top bar (all), and the source pill shows the plugin name ("Xtream Codes") instead of the account label | `app/shell/Shell.tsx:215-216` | — |
| 13 | The Live preview pane is a 420 px column of small grey text, with no logo, no next/later and no synopsis (03) | `app/screens/live/index.tsx:409-414` | TiviMate, OwnTV and StreamVault use this pane as a mini-EPG/info card (§3) |

---

## 2. Platform rules (primary sources)

| Topic | Rule | Source |
|---|---|---|
| Canvas | Design at 1920×1080. Samsung FHD sets run web apps at 1280×720 and UHD sets at 1920×1080. An app larger than the standard resolution is resized to fit | https://developer.samsung.com/smarttv/develop/guides/fundamentals/managing-screen-resolution.html |
| Canvas (webOS) | 1280×720 or 1920×1080. 1920×1080 is recommended and is the default when `appinfo.json` does not set it. Ours sets `"resolution": "1920x1080"` (`web/dist/webos/appinfo.json`) | https://webostv.developer.lge.com/distribute/app-self-checklist |
| Minimum text | 20 px at 1920×1080, 14 px at 1280×720 | webOS App Self Checklist (above) |
| Focus | "All of the objects in your app MUST ALWAYS provide some sort of selection effect with NO EXCEPTION" (mandatory, webOS). Samsung 4.3: the focused object must be clearly recognizable. Samsung 4.4: one consistent focus pattern | webOS checklist; https://developer.samsung.com/smarttv/design/ux-checklist.html |
| Progress | Samsung 4.5: show a progress indicator for ongoing or long tasks | Samsung UX checklist |
| Overscan | 5 % margin: 48 dp left/right and 27 dp top/bottom of 960×540 dp. Backgrounds stay full-bleed; only primary elements are inset. "Most modern TVs no longer have overscan issues" | https://developer.android.com/design/ui/tv/guides/styles/layouts |
| Grid | 12 columns of 52 dp with 20 dp gutters and 58 dp side margins. Card widths: 5-across 124 dp, 4-across 196 dp, 3-across 268 dp (×2 for 1080p px) | same page |
| Directions | "Design each direction (up, down, left, right) to have a clear purpose". Don't bounce focus between panels | same page |
| Type | Larger typography, legible sans (Roboto default), no decorative fonts for UI text | https://developer.android.com/design/ui/tv/guides/styles/typography |

The Android numbers are dp on a 960×540 canvas. At 1080p, 1 dp = 2 px, so they double in dpx.

---

## 3. Peer patterns

### 3.1 TiviMate (closed source; Play listing, 5M+ installs, rated 3.8 by 5.18K TV reviewers)

Source: https://play.google.com/store/apps/details?id=ar.tvplayer.tv (feature list and screenshots, read 2026-11-28). The measurements
below scale the 1360-px-wide TV frame in `tm2.jpg` to 1920.

**Live TV / guide screen (`tm2.jpg`)**
- Columns from the left:
  - An icon-only nav rail, about 120 dpx: search, TV, movies, DVR, bookmarks.
  - A group column, about 400 dpx. It is an accordion per playlist ("bestplaylist.example ▾"), and each playlist expands to All
    channels / History / its groups. Group row pitch is about 72 dpx.
  - The content area.
- The content area has two bands:
  - Top band: the video preview on the left (about 660×370 dpx, 16:9, about 34 % of the width), and on the right the programme title
    (large), "10:15 — 11:45 PM", a short progress bar, "31 min", then the description.
  - Bottom band: the guide grid. A date/time stamp "Fri, 14 Nov, 10:35 PM" sits on the ruler line, with ticks every 30 min.
- Channel column in each guide row: number, a logo plate (about 137×78 dpx, dark rounded plate), name, and ▶ on the playing
  channel. Row pitch is about 84 dpx. Programme cells are flat dark blocks with 1-line titles; the playing channel's current cell is
  lighter. A thin vertical now-line runs through the rows.
- **Focus = inverted surface.** The focused item is a near-white rounded fill with dark text (the "your_playlist.io" group in `tm2`,
  the "Halloween Night" row and "Fri 31 Oct" in `tm4`, "Add screen" in `tm5`, the "v" key in `tm3`). There is no glow, no scale and no
  accent ring. Unfocused text is light grey on near-black. A secondary blue accent marks state: the playing channel's number and name
  (`tm2`) and links such as "Yesterday".

**Catch-up / programme list (`tm4.jpg`)**
- Three columns: the programme list (time 24-ish + title, past programmes in grey, a "Yesterday" divider in the accent colour), a
  narrow day column ("Tue 28 Oct" … "Sat 1 Nov"), and a preview video with a title + time card under it.

**Player overlay (`tm1.jpg`)**
- The bottom third holds the info line: logo plate, "Rise and Shine", "07:30 — 10:00 AM", a mini progress bar, "35 min", and HD /
  STEREO chips.
- Below it is a full-width seek/progress line, then **a horizontal strip of tiles**: [TV guide] [History] followed by channel tiles
  (logo + programme progress bar, about 258×190 dpx each). A chevron below means "more".
- The video is never shrunk for this overlay; it draws over the picture.

**Search (`tm3.jpg`)**
- An on-screen keyboard docked bottom-right with suggestion chips ("travel", "travelling", …). Results are grouped into "Movies" and
  "Channels" rows that update while typing.

**Multiview (`tm5.jpg`)**
- A context menu (Add screen / Search and add / Change channel / Play / Enlarge / Full screen / Remove), with the same inverted-fill
  focus.

**Not verified:** whether TiviMate plays the *focused* channel in the guide preview or only the channel already playing. Third-party
guides (e.g. https://project3-ard.pages.dev/en/blog/tivimate-guide) claim "the focused channel plays as a thumbnail while you scroll"
and that the size is set in "Settings → Panel → Preview size". No first-party source confirms either, and a reddit/forum search found
nothing authoritative. **Do not copy the play-on-focus behaviour** in any case (§6).

### 3.2 OwnTV (open source, Compose for TV; the closest functional peer)

OwnTV's "Stage" design is drawn at 1920×1080 and every value is written in design pixels (`OT/ui/theme/StageTokens.kt:18-26`,
`Number.mpx`), which is the same unit as our dpx.

**Live TV geometry** (`OT/features/live/LiveScreen.kt:599-631`)
- All values scale as `fx(px) = screenW * px/1920`.
- Margin 64. Category column 350, or a 450-wide sheet. Gap 26.
- Channel list 620 ("Separate" layout) or 846 (sheet layout). Gap 30/34.
- Preview stage 766 / 912.
- Header at top 52; the list starts at top 118.
- The list behind an open category sheet dims to 40 % (`:664`).

**Channel row** (`OT/features/live/LiveStage.kt:152-191`)
- Height **84**, horizontal padding 20, gap 18.
- Number 20/600 with tabular figures, 50 wide, right-aligned.
- Logo plate 76×54.
- Name **22/700**.
- Programme **17/400** + " · 23 min" (time left) at 60 % alpha.
- Progress bar **300 wide** (not full width).
- Trailing: provider tags, catch-up ⟲ 22, favourite ♥ 22, playlist mark.

**Preview stage** (`LiveStage.kt:254-335`)
- Video radius 28 with a large soft shadow and a "LIVE" badge top-left.
- Under the video: the now title **42/800**, time row, synopsis **19/400, line-height 1.55**, then the next and later lines.

**Category rows** (`LiveStage.kt:560-647`)
- 48 high (column) / 54 (sheet), radius 15/16, padding 18/16.
- Selected = accent bar (`stageSelectedBar`, `:627`) plus count.

**Focus treatments** (`OT/ui/stage/StageComponents.kt:80, 115-139, 176-183`)
- One accent drives everything.
- `FX` (list rows): horizontal accent gradient 34 %→14 % + 2 px inner focus ring + 44 px glow. No scale.
- `FILLED` (buttons/chips): solid accent + 2 px outer ring.
- `PRIMARY` (main action): solid accent, ×1.04.
- `POSTER`: 3 px focus ring + a 4 px 35 %-accent halo, ×1.08 from (50 %, 40 %).
- Lift animation: 170 ms (`ownTvTween(170)`).

**Radii** (`StageTokens.kt:215-227`)
- Sheet 32, menu 28, button 22, row 20, pill 17, poster 16, tool 15, menu item 14, plate 12, tag 6.

**Neutrals, dark** (`StageTokens.kt:85-113`)
- page `#05080A`, text `#F1F5F3`, muted `#A7B3AE`, dim `#6D7A75`, body `#C9D3CF`, scrim at 55 %.
- Controls fill white at 6 % alpha.

**Guide grid** (`OT/features/epg/GuideCore.kt:51-66`)
- Channel column 296/1920. Row 56 with a 6 gap.
- **7.2 px/min**, so 3.5 h across a 1512 px timeline. Slot 30 min.
- Cells: white 4.5 %, the now cell 8.5 %, past cells at half opacity, radius 14, 3 px apart.
- Title 18/700; time 14 dim.
- The whole row is drawn on one Canvas, "so a week of guide scrolls light".

**Behaviour** (`peers/owntv/extras/USER_GUIDE.md`)
- The guide opens at now with the now-line about a third of the way across (`:330`).
- "The preview stays put while you browse" in the guide: the first OK brings a channel into the preview, OK again goes full screen
  (`:345`).
- "OK previews first" is a switch (`:243`).
- Stalls keep the last frame, then show "Stream interrupted. Reconnecting…" (`:248`).
- "Too many connections" shows a spinner with a live countdown and retries by itself (`:311`).
- **Keep watching cards play a preview after 3 s of rest** (`:676`). That is a connection cost; see §6.

**Posters** (`OT/features/movies/MoviesScreen.kt:776-778`)
- 156×234, 20 apart, "5 across in an 860 panel"; wider panels gain columns.

### 3.3 StreamVault (open source, Compose for TV)

- **Visual system** (`peers/streamvault/docs/UI_VISUAL_SYSTEM.md:9-17`): controls and artwork 10 dp corners; panels 16 dp with a
  subtle outline; hero 20 dp. Remote focus is a **2 dp accent ring with ×1.035 scale**. Metadata ink is tested at 4.5:1. Video
  placeholders are white on black in every theme.
- **Live TV** (`peers/streamvault/docs/images/LiveTV.png`):
  - Top nav bar with icon + label.
  - Three rounded panels: Categories (search field, quick filters, rows with counts), the channel list (title "EU | FRANCE ENFANTS" +
    "85 channels in view", search field, cards with logo plate, number + name, and the programme), and a Channel Preview panel (video,
    channel name, programme title, time range + progress, synopsis).
  - The panel ends with the hint **"Press OK again to open this channel"** (`feature/live/src/main/res/values/strings.xml:29`;
    preview logic `feature/live/.../home/HomeViewModel.kt:1069`).
  - The focused card gets a light ring on a slightly lighter fill.
- **Guide** (`Guide.png`):
  - Top band: preview video + programme card.
  - A tool row: [category] [Now] [Program Search] [Options].
  - A time ruler with a now marker. The channel column shows logo, "4. FR| CANA…", the programme and an "Archive" chip.
  - Cells are 2-line (title + "14:19 – 16:01"), and the current programme's title is in the accent colour.
- **Player** (`ChannelView.png`):
  - A bottom glass panel: chips [Channel 8] [name] [1080p · 50fps] [Catch-up], programme, "12:30 - 13:30 | 60 min", progress,
    "36 min remaining", and "Next:".
  - Then a row of labelled action tiles (PLAYBACK Pause, MUTE, SUBS, QUALITY, AUDIO, GUIDE, SPLIT, DIAGNOSTICS, GROUP, REC).
- **Movie detail** (`MovieInfo.png`):
  - The poster sits left over a dimmed backdrop.
  - Chips (Movies, ★ 8.2/10), title, "2026-03-15 • 01:21:42 • Science Fiction, Adventure".
  - Buttons: [▶ Play] (solid light-blue primary), Copy URL, Download, Cast, Trailer, ♡. Then the plot.

### 3.4 Stremio web

- **Interface scale** is a user setting of 75/100/125/150/175 % (`peers/stremio-web/src/common/CONSTANTS.js:11`). It is applied with
  CSS `zoom`, and media queries are rewritten for it (`common/interfaceScale.ts`). The root font size also steps down by viewport:
  16 px ≤ 2800 wide, 15 px ≤ 2200, 14 px ≤ 1600 (`App/styles.less` html rules).
- **Tokens** (`App/styles.less:49-75`):
  - `--poster-shape-ratio: 1.464`
  - `--focus-outline-size: 2px`
  - background `rgba(12,11,17)` with a 41° gradient to `rgba(26,23,62)`
  - accent `rgb(123,91,245)`
  - `--border-radius: 0.75rem`
- **Poster focus** (`components/MetaItem/styles.less:23-36`): `box-shadow: 0 0 0 0.2rem` foreground (a white ring). The image scales
  **×1.05 inside the clipped frame**, so the cell size is unchanged and there is no reflow or overlap.
- **Guide** (`routes/Discover/Guide/Guide.tsx:14-15`, `common/EPG/constants.ts:6`): channel column 130, row 56, 240 px/hour, plus
  `DaySelector` and `ProgramPreview` components.

### 3.5 Jellyfin (web in the Tizen/webOS wrappers, and Android TV)

- **The TV layout is a CSS class, not a separate app.** `.layout-tv { font-size: 125% }` (`peers/jellyfin-web/src/styles/fonts.scss:43-47`).
  The Tizen wrapper answers `AppHost.getDefaultLayout` with `'tv'` (`peers/jellyfin-tizen/tizen.js:118-119`).
- **Cards** (`components/cardbuilder/card.scss:96-118`): focus scale **1.07** with a 200 ms ease-out. `padded-top/bottom-focusscale`
  reserves 1.5 em so scaled cards are not clipped (`librarybrowser.scss:1354-1362`).
- **Margins:** horizontal padding `max(3.3 %, safe-area-inset)` (`librarybrowser.scss:1325-1333`).
- **Guide** (`components/guide/guide.scss:78,120,164,202`): programme row **4.42 em** (about 88 px at the 20 px TV base). Channel
  column **12 vw** at ≥ 80 em. Timeline 810 vw for 24 h (about 34 vw per hour).
- **Android TV** (`peers/jellyfin-androidtv/app/src/main/res/values/dimens.xml:2-6`): card focus scale **115 %**; overscan 27 dp / 48 dp.
  Guide row 55 dp (110 px at 1080p) at **7 dp (14 px)/min** (`.../ui/livetv/LiveTvGuideFragment.java:65-66`).

### 3.6 What the peers agree on

| Topic | TiviMate | OwnTV | StreamVault | Stremio | Jellyfin | Ours today |
|---|---|---|---|---|---|---|
| Live row height (1080p px) | ≈84 | 84 | ≈95 (card) | — | 88 (guide) / 110 (ATV guide) | 64 |
| Channel name size | ≈28–30 | 22/700 | ≈28 | — | 20+ base | 17 |
| Secondary line | ≈22 | 17 | ≈24 | — | ≥20 | 14 |
| Side margin | ≈5 % | 64 | ≈55 | safe-area | 3.3 % | 0–16 |
| Focus, lists | inverted light fill | accent gradient + ring | ring + fill | white ring | border/scale | solid blue fill |
| Focus, posters | n/a | ring + halo ×1.08 | ring ×1.035 | ring + inner ×1.05 | ×1.07 / ×1.15 | yellow border ×1.04 |
| Preview/info pane | video + programme + desc | video + now/next/later + synopsis | video + programme + synopsis + "Press OK again" | — | — | small grey text |
| Guide row / px per min | ≈84 / — | 56+6 / 7.2 | ≈60 / — | 56 / 4 | 88 / ≈5.6 vw/h | 56 / ≈11 |

---

## 4. Patterns to adopt

1. **One scale unit, one token file.** Design at 1920×1080. Compute `u = windowWidth / 1920` once (OwnTV `fx()`, Stremio interface
   scale) and make every size `n * u`. This fixes Samsung FHD (u = 0.667) and keeps the webOS minimum: 20 dpx → 13.3 CSS px on a
   1280 viewport, which is about the 14 px the checklist asks for at 720p.
2. **Overscan-safe content inset, full-bleed backgrounds** (Android TV layouts page).
3. **One focus language** (Samsung 4.4). Use two variants of the same idea:
   - **Rows, menus, buttons, keys: an inverted light fill with dark text.** This is TiviMate's look: 17.5:1 contrast with our
     colours, and it works over video because it does not depend on the accent hue.
   - **Posters and cards:** a light ring with a dark gap, and the image zooms ×1.05 inside the frame (Stremio). The cell itself does
     not grow, so Legend List fixed sizes stay exact and neighbours are not covered.
4. **The selected state is not the focus state.** The active category or the channel playing now gets an accent bar plus accent text
   (TiviMate's blue playing channel, OwnTV `stageSelectedBar`). Today the rail paints focus and active the same (`app/screens/movies/grid.tsx:159`).
5. **Mini-EPG in the row** (OwnTV/TiviMate): now title + "· 23 min" + a short progress bar of fixed width, not a 1000-px line.
6. **The preview pane is an info card first** (programme, time, remaining, synopsis, next, later). Video appears only after an
   explicit OK (StreamVault's "Press OK again to open this channel", OwnTV "OK previews first"). See §6.
7. **The guide is scoped to the current group** and opens at now with the now-line at 1/3 (OwnTV, already in DESIGN §5.3).
   Use 2-line cells (title + time, as in StreamVault/Stremio) with past cells dimmed.
8. **Zap overlay in the player**: info line + horizontal channel strip with [Guida] [Cronologia] tiles (TiviMate `tm1`). The strip
   shows logos and EPG progress only, never video.
9. **Detail page**: poster left, chips, title, meta line, action row, plot capped at 4 lines. The backdrop dissolves into the page
   (OwnTV/StreamVault). There is no backdrop when only a low-resolution provider image exists.
10. **No "unknown" badges.** Show only a definitive "Non riproducibile" as a small corner icon. The detail page explains it in text.

---

## 5. Proposed tokens (dpx at 1920×1080)

### 5.1 Scale and canvas

```ts
// tokens/scale.ts (proposal, not written)
import { Dimensions, PixelRatio } from 'react-native';
const DESIGN_W = 1920;
export const u = (dpx: number) => PixelRatio.roundToNearestPixel(dpx * Dimensions.get('window').width / DESIGN_W);
```

- `Dimensions`, `PixelRatio` and `useWindowDimensions` are documented react-native(-web) APIs. On TV the window never resizes, so
  StyleSheets can be built once at start. Desktop web can rebuild on the `Dimensions` `change` event.
- `getFixedItemSize` must return the **scaled** value (`u(88)`), because Legend List positions rows from it.
- Do not use CSS `zoom` (Stremio's route). It changes the `measureInWindow` coordinates that the fixed-position player layer relies
  on (`app/screens/live/index.tsx:142-150`). Stremio needs a `getInterfaceRect` correction for exactly this
  (`common/interfaceScale.ts:15-18`).

### 5.2 Spacing and safe area

| Token | dpx | Basis |
|---|---|---|
| `safe.x` (content inset left/right) | 64 | OwnTV margin 64; Jellyfin 3.3 % ≈ 63 |
| `safe.y` (content inset top/bottom) | 40 | Android 27 dp ≈ 54 px is title-safe; 40 is a compromise for list density |
| `hud.x` / `hud.y` (player HUD, text over video) | 96 / 54 | Android 5 % title-safe |
| `gap.pane` | 24 | OwnTV 26 / 30 |
| `gap.grid` | 28 | OwnTV 20 at 156-px posters; scaled to 200-px posters |
| `space` scale | 4, 8, 12, 16, 24, 32, 48, 64 | — |

### 5.3 Type (minimum 20 dpx everywhere)

| Token | size/weight | Use |
|---|---|---|
| `display` | 56/800, −1 tracking | detail title, guide band title |
| `h1` | 40/800 | screen title ("TV in diretta · Top Italia"), preview now-title (OwnTV 42/800) |
| `h2` | 30/700 | section rows on Home, dialog titles |
| `title` | 26/600 | channel name, menu items, buttons |
| `body` | 22/400, line-height 1.5 | programme line, synopsis (OwnTV 19 → raised to 22 for the webOS floor with margin) |
| `meta` | 20/500, tabular figures | times, counts, channel numbers, chips |
| `label` | 20/700, +0.5 tracking, uppercase only via data (not `textTransform`; OwnTV notes uppercasing breaks Turkish) | group separators, "LIVE" |

Font: bundle one legible sans as a local `@font-face` file. Stremio and OwnTV both ship Plus Jakarta Sans
(`peers/stremio-web/src/App/styles.less:4-7`). Inter or Roboto are equally standard. Tizen/webOS system fonts differ per model, and
flag emoji fall back to tofu on old models (DESIGN §5.17).

### 5.4 Colour (dark theme)

| Token | Value | Contrast on `bg` | Note |
|---|---|---|---|
| `bg` | `#0B0D12` | — | keep (index.html inline background) |
| `surface.1` | `#151922` | — | panels, rail |
| `surface.2` | `#1C212C` | — | cells, guide programme, cards |
| `text` | `#F1F3F5` | 17.5:1 | primary |
| `text.2` | `#AEB6C4` | 9.5:1 (7.9:1 on surface.2) | secondary lines |
| `text.3` | `#8D95A8` | 6.5:1 (5.4:1 on surface.2) | only ≥ 22 dpx, never on focus |
| `focus.bg` / `focus.fg` | `#F1F3F5` / `#0B0D12` | 17.5:1 | inverted focus (TiviMate) |
| `accent` | `#5B9BFF` | 7.0:1 | selected/playing, now-line, progress fill, links |
| `warn` / `danger` | `#F0B429` / `#FF6B5E` | 10.4:1 / — | account full, errors |
| `scrim` | `rgba(5,8,10,0.55)` | — | behind sheets (OwnTV) |
| `hud.bg` | `rgba(0,0,0,0.72)` + top fade | — | player panels |

Contrast ratios were computed with the WCAG relative-luminance formula. The accent is used for state, never for focus, so focus
stays legible over any picture.

### 5.5 Shape and motion

- Radii: `plate` 10, `cell` 12, `card/poster` 14, `panel` 20, `sheet` 28, `pill` 999. These follow the OwnTV/StreamVault progression.
- Focus transition: 120 ms opacity/colour. Poster inner zoom ×1.05 over 150 ms (Jellyfin 200 ms, OwnTV 170 ms).
- While a key repeats (`store.fast`, `held`, already in code), skip transitions and image swaps. On `tv-low`, scale is off
  (transform per cell is the costly part).
- Progress bars are 6 dpx high (4 inside rows) with radius 3, `surface.2` track and `accent` fill.

### 5.6 Component sizes

| Component | Size (dpx) | Peers |
|---|---|---|
| Nav rail (collapsed / expanded) | 104 / 320, icon 36, label `title` | TiviMate ≈120 icon rail; OwnTV docked/floating rail |
| Category row | 64 high, count right-aligned `meta`, selected = 6-wide accent bar | OwnTV 48/54; TiviMate ≈72 |
| Channel row | **88** high: number 56 wide, logo plate 96×54 (radius 10, `surface.2`), name `title`, now `body` + "· 23 min", progress 280×4 | OwnTV 84; TiviMate ≈84 |
| Group separator | 48 high, `label` accent | — |
| Preview video | 16:9 inside the right pane (e.g. 720×405), radius 20 | OwnTV radius 28; TiviMate ≈660×370 |
| Guide | row 80 + gap 6, channel column 360, **9.5 px/min** (2.5 h in about 1430 dpx), slot 30 min, ruler 48, top band 300 | OwnTV 56+6 / 7.2; Jellyfin ATV 110 / 14 |
| Poster | **200×300** (2:3), gap 28, title `meta` 2 lines under the art, scale ≤ ×1.05 inside | OwnTV 156×234; Android 5-across 248 px |
| Landscape card (Continue watching, episodes) | 400×225, progress 6 at the bottom edge | OwnTV "wide pictures with progress" |
| Button | 64 high, padding 28, radius pill, `title`; primary = `text` fill with dark label | StreamVault Play button |
| Chip | 40 high, `meta`, `surface.2` | StreamVault 1080p/Catch-up chips |
| Dialog / sheet | max width 760 (dialog), sheet width 480 at the side | OwnTV menu 470–560, sheet 450 |

---

## 6. Connection-safe UI rules (the user's hard requirement)

The provider counts *streams*, and over the limit it drops the oldest one. ARVIO issue #849, written by the user and measured on v2.3,
lists the UI moments that opened extra streams:
- 3 warm-ups when a source list opens, and up to 3 more per focus move
- warm-ups at Play
- 4 streams open at once with the source menu open during playback
- the new stream opening before the old one closes on zap or version switch

The maintainer's review adds:
- bounded automatic recovery that releases the old stream before it reacquires
- one playback session ≠ one HTTP request (HLS playlists, segments, audio and keys are one session)
- account identity grouping across duplicate playlists and redirects
- `active_cons` as best-effort, with waits that are bounded, cancellable and never added to normal zaps
- no speculative warm-ups by default, with an Auto limit from `max_connections`
- the setting labelled "Connection limit on this device", with the provider allowance shown separately

(https://github.com/ProdigyV21/ARVIO/issues/849). In our architecture, `HttpRouter` lanes, `ConnectionGuard` and the stream lease
own this (DESIGN §2.4, §5.11, §5.12). The UI must never *ask* for a second stream:

| UI element | Allowed | Not allowed | Peer counter-example |
|---|---|---|---|
| Focus moves (any list, grid, guide, versions, sources) | text/EPG/images from cache or API lane | any stream open, HEAD probe or "warm-up" | ARVIO v2.3 warm-ups on focus (#849) |
| Live preview pane | info card by default. Video only after OK, **on the same single player layer and lease** that fullscreen then reuses (no reload, DESIGN §5.12) | auto-play on focus; a second `<video>` | OwnTV plays on focus unless "OK previews first" is on (`USER_GUIDE.md:243`) |
| Guide top band | shows the channel already playing (or its logo). OK on a row switches the one stream | following the cursor with video | OwnTV "The preview stays put while you browse" (`USER_GUIDE.md:345`) is the right model |
| Home "Continue watching" / hero | artwork, progress, text | in-card video preview after rest; trailers on focus | OwnTV 3 s in-card preview (`USER_GUIDE.md:676`) |
| Versions / sources picker | names, quality chips from metadata | probing each version ("Compatibilità" via network), warm-ups | ARVIO source list warm-ups (#849) |
| Picker or menu open during playback | overlay on the playing video | any extra stream | ARVIO 4 streams with the menu open (#849) |
| Zap / version switch | `player.stop()` and release, then acquire and `load` (DESIGN §5.11). The HUD shows the new channel name at once | opening the new stream before the old one closes | ARVIO before the fix (#849) |
| Next episode | countdown card with Play now / Cancel; resolve the URL on accept | prefetching the next stream | — |
| Resume prompt | stored position only | probing the stream for duration | — |
| canPlay badges | local verdicts (`app/player/controller.ts:353-360` uses `https://invalid.example/x.<ext>`, no provider request) | network probes per cell | — |
| Multiview | backlog. If ever added, gate it on the account allowance (OwnTV measures it, `USER_GUIDE.md:488-496`) | — | — |

**Wording and states:**
- **Setting (Sources → account):** "Limite connessioni su questo dispositivo": Auto (da max_connections) · 1 · 2 · 3. A separate
  read-only line reads "Il provider consente N connessioni · in uso M" (best-effort; the owner's wording request in #849).
- **Account full:** a non-blocking overlay over the last frame. It reads "Account in uso su un altro dispositivo (M di N)", shows a
  bounded countdown (OwnTV shows a live countdown, `USER_GUIDE.md:311`), and offers [Riprova] [Annulla]. Cancel must abort the wait
  at once. A normal zap never waits.
- **Stall:** keep the last frame. After about 10 s show "Segnale interrotto · riconnessione…" (OwnTV `:248`). Recovery is bounded,
  and each attempt releases the lease first. After that, show the error with [Riprova].

---

## 7. Screen blueprints (1920×1080 dpx)

### 7.1 Shell and navigation
- Replace the web-style top tab strip (`app/shell/Shell.tsx:246-253`) with a left **icon rail** that expands on focus (TiviMate
  `tm2`, OwnTV "Docked/Floating" rail). This gives Live and Guide their full height.
- Items: Cerca, Home, TV, Guida, Film, Serie, Impostazioni.
- A "now playing" item appears while video plays.
- The source/account switcher goes at the top of the rail as an account label (not the plugin name), with a clock below it.
- Left from any screen edge reaches the rail. Right returns to the exact control left (OwnTV `USER_GUIDE.md:91-95`).
- Debug labels (`data-thread`) only under Diagnostics.

### 7.2 TV in diretta (default "Separate" layout)

```
x: 0    104 128            448 472                1152 1176                1856 1920
   |rail| |categories 320 | |channels 680 (88/row)| |info / preview 680     |  |
y:40  header: "Top Italia · 181 canali"  [Cerca] [Ordina] [Guida]      (h1 + meta)
y:112 lists start; info pane: [video 16:9 680×383 only after OK] or logo plate 160×90
      now title h1 (2 lines), "11:25–12:00 · 23 min rimasti" + progress 6,
      synopsis body 4 lines, "Dopo 12:00 Linea Verde…", "Più tardi 12:30 …"
      hint: "OK: anteprima · OK di nuovo: schermo intero" (or "OK: guarda" when previews are off)
```

- Left from the channel list opens categories. The option "Categorie a scomparsa" turns them into a 480 sheet over a 40 %-dimmed list
  (OwnTV).
- The row is described in §5.6. The playing channel gets accent number + name + ▶ (TiviMate). Favourite ♥ and catch-up ⟲ are 24-dpx
  icons at the right, not text glyphs.
- Hold Up/Down runs to the list ends. CH± pages by 10 in lists (OwnTV `USER_GUIDE.md:122,133`).

### 7.3 Guida
- Top band, 300 high: the video of the *playing* channel (533×300) or its logo, plus a programme card of the cursor cell (h1 title,
  meta time, body synopsis 3 lines).
- Tool row, 64 high: [Oggi ▾] [Adesso] [Gruppo ▾] [Cerca programma].
- Ruler, 48 high: a date stamp on the left ("Sab 28 nov, 11:48"), ticks every 30 min, a 2-dpx accent now-line through all rows.
- Rows 80 + 6 gap.
- Channel column 360: number, plate 96×54, name `title`, ⟲.
- Cells: `surface.2`, radius 12, 2-line (`title` 22/600 + `meta`). The now cell is lighter, past cells are at 50 % opacity, and the
  focused cell uses the inverted fill. A "Nessuna informazione" block fills empty spans.
- One-shot OK on a cell switches the single stream. Hold OK / Info opens the programme day page (OwnTV) with catch-up "Guarda
  dall'inizio".

### 7.4 Player (live)
- Info panel at the bottom, inside 96/54 HUD-safe:
  - Logo plate 120×68, "5 · Rai 1 FHD" h2, chips [FHD] [⟲ Catch-up].
  - Now title `title`, "11:25–12:00 · 23 min rimasti" + progress.
  - "Dopo: 12:00 Linea Verde Storie".
  - Clock top-right of the panel.
- Down opens the **channel strip**: [Guida] [Cronologia] + channel tiles 240×150 (plate + progress), with focus inverted (TiviMate `tm1`).
- Left opens the channel list of the current group. Right shows the last channels. Number entry box top-right (exists:
  `app/screens/live/styles.ts:43-45`, scale it up).
- The key-hint line shows for the first few sessions only. Remove the on-screen "Indietro" button on TV builds (it belongs to
  mouse/touch builds).

### 7.5 Film / Serie
- Header: h1 "Film" + meta "28.880 titoli". A sort control as a single [Ordina: Aggiunti di recente ▾] pill instead of 4 tabs
  (StreamVault "Options", OwnTV sort button).
- Category column 320 with counts right-aligned on the same line (two-line rows today, `app/screens/movies/grid.tsx:160-161`).
  Flags are mapped to two-letter codes on `tv-low` (DESIGN §5.17).
- Grid of 200×300 posters, gap 28, 6 columns in about 1340 dpx. Titles are 2 lines of `meta` under the art, plus the year.
- Only a ★ rating chip appears when there is a rating (StreamVault `Movies.png`). No "Compatibilità sconosciuta".
- Initials placeholder: `surface.2` + `h2` initials using the Live algorithm (`app/screens/live/channels.ts:106-110`).

### 7.6 Dettaglio
- Backdrop: a TMDB backdrop at 1400/1920 width, dissolving into the page from the left and bottom (OwnTV `SeriesScreen.kt:1966`).
  With no real backdrop, use `bg` only.
- Poster 300×450 left. Right of it:
  - chips (genre, ★, FHD)
  - `display` title
  - meta "2025 · 1 h 52 min · Thriller"
  - action row [▶ Riproduci / Riprendi 34:10] [Versioni (3)] [♡] [Trailer]
  - plot `body` max 4 lines, width 1000
- Cast row below.
- Series: season tabs + episode list of 400×225 cards with progress and a ✓ when watched (OwnTV `USER_GUIDE.md:589-611`).
- Playability text goes in the meta line only when the verdict is "no".

### 7.7 Home
- Rows, each hidden when empty:
  - Continua a guardare (landscape cards)
  - Canali preferiti (TiviMate-style tiles: plate + now title + progress)
  - Film aggiunti di recente
  - Serie aggiornate
- Each row: `h2` title, 32 above, 24 below. While the library loads, show a row skeleton with a "Caricamento libreria · N titoli"
  chip (OwnTV `USER_GUIDE.md` Home).
- No in-card video (§6).

### 7.8 Onboarding and Settings
- A centred column at most 960 wide.
- Step header "1 di 3 · Sorgente", fields 72 high with `title` labels, primary button 64 high bottom-right of the column, Skip as a
  text button.
- The TMDB key field takes the field width, not 1800 px (02).
- Settings use two panes (OwnTV "More"): a section list 480 on the left and the page on the right. Right enters the page; Back
  returns to the list.

---

## 8. Implementation notes for this codebase (no edits made)

- **Tokens:** create one `app/ui/tokens.ts` (colour, type, space, radii, sizes in dpx) plus `u()`. Delete the three local palettes
  (`ui/index.tsx:7`, `live/styles.ts:4-6`, `movies/grid.tsx:30-33`).
- **Focus:**
  - One `<Focusable variant="row|card|button">` built on `useFocusable` that applies the two focus variants. Cells already keep one
    focused index per list in zustand (DESIGN §5.4), so this changes only the style objects.
  - For the poster inner zoom, the image sits in an `overflow:hidden` frame and gets `transform: scale(1.05)`. The ring is a `boxShadow`
    or `outline` on the frame. react-native-web passes `boxShadow` through as CSS on web.
- **Fixed sizes:** `ROW_H`/`HEADER_H` (`app/screens/live/ChannelRow.tsx:14-15`), `RAIL_ITEM_H` (`app/screens/movies/grid.tsx:166`),
  `GUIDE_ROW_H`/`NAME_W` (`app/screens/guide/index.tsx:25-26`) and `cellSize()` (`app/screens/movies/model.ts:101-108`) become
  token × `u`.
- **Locale:** `fmtTime`/`fmtDay` take the UI language (`it` → 24 h) instead of `undefined` (`app/screens/live/format.ts:5,12`).
- **Viewport:** keep `width=device-width` and scale with `u`. Samsung warns that a forced viewport width "can cause graphics to become
  distorted" (managing-screen-resolution page).
- **Verification at the device gate:** capture each screen at 1920×1080 and 1280×720 in the e2e (Playwright viewport). Assert the
  minimum font sizes from computed styles (≥ 20 dpx × u). Assert one focus style class per variant. The connection rules in §6 are
  asserted against the mock server's `/__stats` (zero stream opens while browsing Live, Guide, Home, Versions; ≤ 1 open stream at any
  time on a 1-connection account).

---

## 9. Open points

- TiviMate's preview-on-focus behaviour and its exact settings paths are unverified (third-party claims only, §3.1). This does not
  change the recommendation.
- Measurements from TiviMate and StreamVault marketing images are approximate. OwnTV, Jellyfin and Stremio numbers come from source.
- Whether `tv-low` Tizen/webOS Chromium renders `boxShadow` rings and `transform` zoom smoothly in long lists has to be measured on
  the device (perf spec), with a fallback to a 3-dpx border and no zoom.

## Sources

- TiviMate Play listing and screenshots: https://play.google.com/store/apps/details?id=ar.tvplayer.tv
- TiviMate third-party guide (unverified claims): https://project3-ard.pages.dev/en/blog/tivimate-guide
- Android TV layouts: https://developer.android.com/design/ui/tv/guides/styles/layouts
- Android TV typography: https://developer.android.com/design/ui/tv/guides/styles/typography
- webOS TV App Self Checklist: https://webostv.developer.lge.com/distribute/app-self-checklist
- Samsung Smart TV UX checklist: https://developer.samsung.com/smarttv/design/ux-checklist.html
- Samsung managing screen resolution: https://developer.samsung.com/smarttv/develop/guides/fundamentals/managing-screen-resolution.html
- ARVIO issue #849 (connection limit, user's proposal and maintainer review): https://github.com/ProdigyV21/ARVIO/issues/849
- Peer source code as cited inline under `peers/` (OwnTV, StreamVault, stremio-web, jellyfin-web, jellyfin-tizen, jellyfin-androidtv).
