// Tokens, themes and viewport scaling (docs/design.md › Look). Sizes are px on a 1920×1080 TV; wide viewports (TV,
// desktop, tablet) scale them, a small viewport ("stacked": phones) has its own table and scrolls as one page. Colours
// come from the theme in use: one `color` object, changed in place by setTheme, after which the shell remounts
// everything themed once. A theme is a ground (Warm, Indigo, Moss, Graphite) by day (Paper) or night (Night, or Pure
// black) with a pigment that recolours only the accent role. Fills are flat: no glow, glass, blur or gradient.
import { createContext, useContext } from 'react';
import { Dimensions, StyleSheet, type TextStyle } from 'react-native';
import { createStore } from 'zustand/vanilla';
import type { Look } from '@monktv/platform/types';
import { platform } from '../platform';
import { config } from '../config';
import type { IconName } from './Icon';

export type GroundId = 'warm' | 'indigo' | 'moss' | 'graphite';
export const GROUNDS: readonly GroundId[] = ['warm', 'indigo', 'moss', 'graphite'];
export type PigmentId = 'vermilion' | 'ochre' | 'pine' | 'cobalt';
export const PIGMENTS: readonly PigmentId[] = ['vermilion', 'ochre', 'pine', 'cobalt'];

/** A ground's tones: Night page / surface / raised and Paper page / surface / raised. Text on Night is the Paper page,
 *  text on Paper the Night surface. */
export const GROUND: Readonly<Record<GroundId, { night: readonly string[]; paper: readonly string[] }>> = {
  warm: { night: ['#0F0D0B', '#1B1713', '#2A241F'], paper: ['#F2EBDD', '#FAF6EE', '#E8E0D0'] },
  indigo: { night: ['#0C1018', '#181C24', '#272B32'], paper: ['#E9EDF1', '#F6F8F9', '#DFE3E7'] },
  moss: { night: ['#0D110E', '#191D19', '#272B28'], paper: ['#E6EBE4', '#F5F7F4', '#DEE3DD'] },
  graphite: { night: ['#0E0E0F', '#1A1A1B', '#292929'], paper: ['#EDEDEB', '#F8F8F7', '#E3E3E1'] },
};

/** A pigment: the accent by night, by day (a deeper tone where the night one is under 3:1 on a Paper page or raised
 *  fill) and pressed (Paper on it ≥ 5.15). Labels on the accent are Night in both modes. */
export const PIGMENT: Readonly<Record<PigmentId, { night: string; paper: string; deep: string }>> = {
  vermilion: { night: '#E0432A', paper: '#E0432A', deep: '#B5321B' },
  ochre: { night: '#D99A2B', paper: '#A57521', deep: '#805B19' },
  pine: { night: '#3E9C74', paper: '#388E6A', deep: '#2B6D51' },
  cobalt: { night: '#5B7FD6', paper: '#597CD2', deep: '#445FA1' },
};

/** Brand colours of the identity, whatever the theme: the mark, the app icon and the splash stay vermilion on Night. */
export const BRAND = {
  night: '#0F0D0B',
  ink: '#1B1713',
  paper: '#F2EBDD',
  seal: '#E0432A',
  /** The Play when one eye is open, on both grounds (never on raised or over a picture). */
  stone: '#7A7166',
} as const;

/** A ground by name: an unknown one is Warm (saved families map to grounds when settings load, state/settings.ts). */
export const groundOf = (v: string | undefined): GroundId => (v && v in GROUND ? (v as GroundId) : 'warm');
/** A pigment by name: an unknown one is Vermilion. */
export const pigmentOf = (v: string | undefined): PigmentId => (v && v in PIGMENT ? (v as PigmentId) : 'vermilion');

/** One ground in one mode with its pigment: the roles of docs/design.md › Colour (the old field names kept where the
 *  doc keeps them: page `ink`, surface `stone`, raised `card`, text `bone`, text2 `ash`, line `hairline`, washHi
 *  `cardFocus`, pressed `accentHi`). */
export interface Palette {
  /** ground-mode(-oled): what Ui and the themed subtree are keyed on. */
  id: string;
  ground: GroundId;
  pigment: PigmentId;
  /** Night: light text, light status-bar icons, the native dark scheme. */
  dark: boolean;
  /** Night on a true black page (Pure black). */
  oled: boolean;
  /** page: the page background. */
  ink: string;
  /** surface: sheets, dialogs, toasts, the dock, Lines, the TV drawer. */
  stone: string;
  /** raised: TV controls at rest, disabled fills, text fields, chips at rest on TV, skeletons. */
  card: string;
  /** text: all text, icons in buttons. */
  bone: string;
  /** text2: secondary text, never inside a wash or washHi fill. */
  ash: string;
  /** Icons at rest only (the rail), the Stone Play. */
  glyph: string;
  /** Play at rest on touch, focus fills on TV, inverted rows; onSolid: what sits on them. */
  solid: string;
  onSolid: string;
  /** Red marks on a solid fill (playing bars on an inverted row). */
  accentOnSolid: string;
  /** Focus rings. */
  ring: string;
  /** line: hairlines, card and sheet edges. line2: secondary button and quality chip edges, every track. */
  hairline: string;
  line2: string;
  /** Mouse hover, a secondary button's fill on touch, past guide cells. */
  wash: string;
  /** washHi: a selected chip or segment, the on-air guide cell, ripples, buffered on media. */
  cardFocus: string;
  /** Top 10 numerals at rest. */
  numeral: string;
  /** HUD lines, discs over video, the title note pill, skip and gesture pills. */
  scrim: string;
  /** Play, live, focus on what plays (docs/design.md › One red). */
  accent: string;
  /** pressed: every pressed fill. */
  accentHi: string;
  /** Labels on the accent. */
  onAccent: string;
  /** Labels and glyphs on a pressed fill. */
  onPressed: string;
  /** Behind dialogs and sheets. */
  cover: string;
  /** rgb of the page (fades), of Night (scrims over media) and of the text (lines and washes). */
  pageRgb: string;
  scrimRgb: string;
  lineRgb: string;
}

const rgbOf = (h: string): string => {
  const n = parseInt(h.slice(1), 16);
  return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
};
const alpha = (hex: string, a: number): string => `rgba(${rgbOf(hex)},${a})`;

/** What is drawn: a ground in a mode (Pure black: Night on black) with a pigment. */
export interface Choice {
  ground: GroundId;
  dark: boolean;
  oled: boolean;
  pigment: PigmentId;
}

/** The palette of a choice (an unknown ground is Warm, an unknown pigment Vermilion). */
export const paletteOf = ({ ground, dark, oled, pigment }: Choice): Palette => {
  const g = groundOf(ground);
  const pg = pigmentOf(pigment);
  const { night, paper } = GROUND[g];
  const tint = PIGMENT[pg];
  const black = dark && oled;
  const [page, surface, raised] = dark ? night : paper;
  const text = dark ? paper[0]! : night[1]!;
  const onSolid = dark ? night[0]! : paper[0]!;
  const accent = dark ? tint.night : tint.paper;
  return {
    id: `${g}-${dark ? 'night' : 'paper'}${black ? '-black' : ''}`,
    ground: g,
    pigment: pg,
    dark,
    oled: black,
    ink: black ? '#000000' : page!,
    stone: surface!,
    card: raised!,
    bone: text,
    ash: dark ? '#A39A8E' : '#6B6359',
    glyph: BRAND.stone,
    solid: text,
    onSolid,
    accentOnSolid: dark ? tint.deep : accent,
    ring: text,
    hairline: alpha(text, dark ? 0.12 : 0.14),
    line2: alpha(text, dark ? 0.24 : 0.26),
    wash: alpha(text, dark ? 0.06 : 0.045),
    cardFocus: alpha(text, dark ? 0.12 : 0.09),
    numeral: alpha(text, 0.5),
    scrim: alpha(night[0]!, 0.8),
    accent,
    accentHi: tint.deep,
    onAccent: night[0]!,
    onPressed: paper[0]!,
    cover: dark ? alpha(night[0]!, 0.72) : alpha(night[1]!, 0.38),
    pageRgb: black ? '0,0,0' : rgbOf(page!),
    scrimRgb: rgbOf(night[0]!),
    lineRgb: rgbOf(text),
  };
};

const START: Choice = { ground: 'warm', dark: true, oled: false, pigment: 'vermilion' };
/** The palette in use: one object, changed in place by setTheme, read as `color.stone`. */
export const color: Palette = paletteOf(START);
/** Over video and artwork every line is Paper on the scrim, never Ash (3.88 on a scrim over a white frame): text2 is
 *  the text colour there. */
const mediaOf = (p: Palette): Palette => {
  const night = p.dark ? p : paletteOf({ ground: p.ground, dark: true, oled: false, pigment: p.pigment });
  return { ...night, ash: night.bone };
};
/** Video and artwork surfaces (the player, previews, channel logo plates): always the ground's Night (on black with
 *  Pure black), with the same pigment, and no text2. */
export const media: Palette = mediaOf(paletteOf(START));

/** Night at `a`, over video or artwork, in every theme. */
export const scrim = (a: number, p: Palette = color): string => `rgba(${p.scrimRgb},${a})`;
/** The grain tile's mean (ui/grain.png: 1.8 % of this ink), so a flat fill beside the grain is the same colour. */
const GRAIN = { rgb: [89, 74, 51], a: 0.018 };
const withGrain = (rgb: string): string =>
  rgb
    .split(',')
    .map((v, i) => Math.round(Number(v) * (1 - GRAIN.a) + GRAIN.rgb[i]! * GRAIN.a))
    .join(',');
/** The page colour at `a`: artwork fading into the page. `grained`: the page has its grain (useGrained). */
export const fade = (a: number, grained = false): string =>
  `rgba(${grained ? withGrain(color.pageRgb) : color.pageRgb},${a})`;
/** The text colour at `a` (lines and washes have their own roles: hairline, line2, wash, cardFocus). */
export const veil = (a: number, p: Palette = color): string => `rgba(${p.lineRgb},${a})`;
/** The theme's appearance as the system draws it: glass, keyboards. */
export const scheme = (): 'dark' | 'light' => (color.dark ? 'dark' : 'light');

/** A surface: its flat fill and line edge (Lines, toasts, the dock, panels). */
export const surface = (p: Palette = color): { backgroundColor: string; borderWidth: number; borderColor: string } => ({
  backgroundColor: p.stone,
  borderWidth: 1,
  borderColor: p.hairline,
});

/** Views that take no touch, or only their children's. Created styles: react-native-web applies pointerEvents only from
 *  StyleSheet.create (inline, 'box-none' is no CSS value and the view takes every touch). */
export const pe = StyleSheet.create({ none: { pointerEvents: 'none' }, boxNone: { pointerEvents: 'box-none' } });

/** Inside it, the kit's primitives (Text, Button, IconButton, Chip, Progress, the ring) draw with `media`. */
export const OnMedia = createContext(false);
/** Inside, primitives draw on the inverted row of dense lists (solid fill, onSolid text). */
export const Inverted = createContext(false);
const inverted = new Map<string, Palette>();
/** `p` for the inverted row (per palette and pigment: the palettes change in place with the theme). Its red is
 *  accentOnSolid, and labels on it are onPressed by night (it is the pressed tone there: Night on it reads 2.92). */
export function invert(p: Palette): Palette {
  const k = `${p === media ? 'm' : 'c'}:${p.id}:${p.pigment}`;
  let out = inverted.get(k);
  if (!out) {
    const on = p.onSolid;
    out = {
      ...p,
      bone: on,
      ink: p.solid,
      ash: alpha(on, 0.72),
      accent: p.accentOnSolid,
      onAccent: p.dark ? p.onPressed : p.onAccent,
      lineRgb: rgbOf(on),
      // Fills, tracks and edges of the row's own colour: a switch, a segment or a chip inside a focused row keeps its
      // shape on the solid ground instead of vanishing into it.
      solid: on,
      onSolid: p.solid,
      ring: on,
      hairline: alpha(on, p.dark ? 0.14 : 0.12),
      line2: alpha(on, p.dark ? 0.26 : 0.24),
      wash: alpha(on, p.dark ? 0.045 : 0.06),
      cardFocus: alpha(on, p.dark ? 0.09 : 0.12),
    };
    inverted.set(k, out);
  }
  return out;
}
/** The palette a primitive draws with here: `media` inside OnMedia, else `color`; inverted inside Inverted. */
export const usePalette = (): Palette => {
  const p = useContext(OnMedia) ? media : color;
  return useContext(Inverted) ? invert(p) : p;
};

/** Which palette and pigment are drawn. The shell keys its themed subtree on them. */
export const theme = createStore<{ id: string; pigment: PigmentId }>(() => ({ id: color.id, pigment: color.pigment }));

let following = false;
/** Swaps the palette, drops every cached Ui (so every themed() style is made again), tells the platform (system bars,
 *  the browser's theme colour, whether the native scheme follows the device), then re-renders the shell, which
 *  remounts its themed subtree. `auto`: the mode follows the device. `force`: at start, to set the system bars once. */
export function setTheme(choice: Partial<Choice>, { auto = following, force = false } = {}): void {
  const next = paletteOf({
    ground: color.ground,
    dark: color.dark,
    oled: color.oled,
    pigment: color.pigment,
    ...choice,
  });
  const same = next.id === color.id && next.pigment === color.pigment;
  if (!force && same && auto === following) return;
  following = auto;
  platform.setAppearance({ dark: next.dark, background: next.ink, auto });
  if (same && !force) return;
  Object.assign(color, next);
  Object.assign(media, mediaOf(next));
  uis.clear();
  theme.setState({ id: next.id, pigment: next.pigment });
}

/** Durations (ms, docs/motion.md › Tokens). Every transition is 300 ms or less, except the mark's stamp (320) and the
 *  wipe (its two halves); a held press's sink lasts its hold; nothing waits for one. */
export const motion = {
  /** The mark's lids fading as his eyes open. */
  lidsMs: 80,
  /** His eyes opening (Wake), the Seal Play fading back over the Stone one. */
  eyesMs: 160,
  /** The Play stamped (opacity and scale 1.7 → 1, with an overshoot). */
  stampMs: 320,
  /** One lap of the Drawing arc. */
  lapMs: 1400,
  /** Focus lift and grow, pressed out, rail labels, the segment pill. */
  fastMs: 140,
  /** Pressed in. */
  pressMs: 100,
  /** Tab and section crossfades, billboard text, content replacing a skeleton. */
  fadeMs: 180,
  /** Screen push and pop (phones), sheets, dialogs, toasts, rows replacing skeletons. */
  enterMs: 220,
  /** A sheet sliding off the screen as its cover fades (the 'exit' curve). */
  exitMs: 200,
  /** A TV poster opening into its wide card. */
  openMs: 280,
  /** A touch shows "pressed" only when held this long: a fling never flashes it. */
  pressDelayMs: 80,
  /** A touch or an OK held this long is a long press (a card's actions). */
  longPressMs: 500,
  /** The billboard follows the focused title after this much rest. */
  billboardRestMs: 420,
  /** Images get their source only after this much key rest. */
  imageRestMs: 120,
  /** A list rests once it has not scrolled for this long: the cards in view warm their title page (ui/Poster.tsx). */
  viewRestMs: 250,
  /** A category rail applies the focused entry after this much rest. */
  railRestMs: 200,
} as const;

/** docs/design.md › Type. `label`: a small caption over a group (capitals on phones). */
export type TypeName = 'display' | 'title' | 'heading' | 'button' | 'body' | 'caption' | 'label';
/** Allo's weights: 400 Regular, 500 Medium, 600 SemiBold, 700 Bold. */
export type Weight = '400' | '500' | '600' | '700';
type Spec = readonly [size: number, line: number, weight: Weight, tracking: number];
const WIDE: Record<TypeName, Spec> = {
  display: [64, 1.1, '700', -0.015],
  title: [40, 1.15, '600', -0.01],
  heading: [30, 1.25, '600', 0],
  button: [24, 1.2, '600', 0],
  body: [24, 1.45, '400', 0],
  caption: [22, 1.35, '500', 0],
  label: [20, 1.3, '600', 0.02],
};
const STACKED: Record<TypeName, Spec> = {
  display: [30, 1.12, '700', -0.015],
  title: [22, 1.2, '600', -0.01],
  heading: [17, 1.3, '600', 0],
  button: [15, 1.2, '600', 0],
  body: [15, 1.45, '400', 0],
  caption: [13, 1.35, '500', 0],
  label: [11, 1.3, '600', 0.12],
};

/** The style that draws `weight` in Allo: the shell's face for it (`configure({ font })`: web builds give the family
 *  and the weight, native builds the face's own name), else the system font at that weight. Every `fontWeight` in the
 *  app goes through it. */
export const font = (weight: Weight): TextStyle => config.font?.(weight) ?? { fontWeight: weight };
/** Tabular figures, for times and numbers that tick or line up (docs/design.md › Numbers). */
export const tabular: TextStyle = { fontVariant: ['tabular-nums'] };

export interface Size {
  width: number;
  height: number;
}

export interface Ui {
  width: number;
  height: number;
  /** Small viewport (a phone, a tablet held upright, a small window): one page that scrolls, bottom tabs, its own size
   *  table. */
  stacked: boolean;
  tv: boolean;
  /** Slow device: no animations. */
  low: boolean;
  /** Token px (1920×1080) → layout px. */
  px(n: number): number;
  /** `phone` on a stacked viewport, else `px(wide)`. */
  size(phone: number, wide: number): number;
  type: Record<TypeName, TextStyle>;
  gutter: number;
  /** Section rail width, collapsed and open (wide viewports). */
  rail: number;
  railOpen: number;
  /** Bottom tab bar height without the safe area (stacked). */
  tabs: number;
  button: number;
  chip: number;
  /** Corners, one shape for every theme: print (posters, stills), panels (cards, lines, dialogs), controls (22 % of a
   *  button's height), chips, sheets, stamps (LIVE, NOW) and pills (always round: knobs, progress, discs). */
  radius: { poster: number; panel: number; control: number; chip: number; sheet: number; stamp: number; pill: number };
  /** Focus ring width (the ring colour) and its distance from the element. */
  ring: number;
  ringGap: number;
  /** Room kept around a focusable for its focus: the ring, its glow and the growth of a focused element. */
  lift: number;
  /** ring + ringGap + lift: the room PosterGrid, rows and grids keep above a focusable. */
  focusRoom: number;
  poster: Size;
  wide: Size;
  /** Rank numeral area of a Top 10 card. */
  rank: number;
  gap: number;
  /** Fixed billboard height on wide viewports. */
  billboard: number;
}

/** The system's smallest text per role, where it has one (`look.minText`). */
const FLOOR: Partial<Record<TypeName, number>> = platform.look.minText ?? {};

/** A wide layout that is not a TV's never goes under this: a button is 45 px, what a finger needs, and text is read
 *  from a hand's distance (a small tablet, a small window). */
const MIN_SCALE = 0.7;

function build(width: number, height: number, tv: boolean, low: boolean): Ui {
  const stacked = !tv && (width < 900 || height < 560);
  const k = stacked ? 1 : Math.max(tv ? 0.5 : MIN_SCALE, Math.min(1.5, width / 1920, height / 1080));
  // A tablet held upright: a phone's page, with larger posters.
  const roomy = stacked && width >= 700 && height >= 700;
  const px = (n: number): number => Math.round(n * k);
  const type = {} as Ui['type'];
  for (const name of Object.keys(WIDE) as TypeName[]) {
    const [size, line, weight, tracking] = (stacked ? STACKED : WIDE)[name];
    const fontSize = stacked ? size : Math.max(12, px(size), FLOOR[name] ?? 0);
    type[name] = {
      fontSize,
      lineHeight: Math.round(fontSize * line),
      ...font(weight),
      ...(tracking ? { letterSpacing: Math.round(tracking * fontSize * 100) / 100 } : {}),
      ...(name === 'label' && stacked ? { textTransform: 'uppercase' as const } : {}),
    };
  }
  // A remote's ring is 3 at a 4 gap; touch and keyboard 2 at 2.
  const ring = tv ? Math.max(2, px(3)) : 2;
  const ringGap = tv ? Math.max(2, px(4)) : 2;
  const lift = stacked ? 0 : px(6);
  return {
    width,
    height,
    stacked,
    tv,
    low,
    px,
    size: (phone, wide) => (stacked ? phone : px(wide)),
    type,
    gutter: stacked ? 16 : px(64),
    rail: stacked ? 0 : px(112),
    railOpen: stacked ? 0 : px(360),
    tabs: 56,
    button: stacked ? 44 : px(64),
    chip: stacked ? 24 : px(36),
    radius: {
      poster: stacked ? 4 : Math.max(3, px(6)),
      panel: stacked ? 12 : Math.max(8, px(16)),
      control: Math.round(0.22 * (stacked ? 44 : px(64))),
      chip: stacked ? 6 : Math.max(4, px(6)),
      sheet: stacked ? 24 : Math.max(12, px(24)),
      stamp: 2,
      pill: 999,
    },
    ring,
    ringGap,
    lift,
    focusRoom: ring + ringGap + lift,
    poster: roomy
      ? { width: 136, height: 204 }
      : stacked
        ? { width: 108, height: 162 }
        : { width: px(200), height: px(300) },
    wide: roomy
      ? { width: 272, height: 153 }
      : stacked
        ? { width: 220, height: 124 }
        : { width: px(400), height: px(225) },
    rank: stacked ? 44 : px(96),
    gap: stacked ? 10 : px(20),
    billboard: stacked ? 0 : px(520),
  };
}

const uis = new Map<string, Ui>();
/** The same object for the same viewport, so styles and memoized components can depend on it. */
export function uiFor(width: number, height: number, tv = platform.isTV, low = platform.lowEnd): Ui {
  const key = `${width}x${height}:${tv ? 1 : 0}${low ? 1 : 0}:${color.id}:${color.pigment}`;
  let u = uis.get(key);
  if (!u) {
    if (uis.size > 8) uis.clear(); // a window being resized
    u = build(width, height, tv, low);
    uis.set(key, u);
  }
  return u;
}

/** The shell's Ui (one window listener for the app); undefined outside the shell (tests, examples). */
export const UiContext = createContext<Ui | undefined>(undefined);

export function useUi(): Ui {
  const u = useContext(UiContext);
  if (u) return u;
  const w = Dimensions.get('window');
  return uiFor(w.width, w.height);
}

/** Styles made once per Ui. */
export function themed<T>(make: (u: Ui) => T): (u: Ui) => T {
  const cache = new WeakMap<Ui, T>();
  return (u) => {
    let v = cache.get(u);
    if (!v) {
      v = make(u);
      cache.set(u, v);
    }
    return v;
  };
}

/** How this device draws its chrome (native look, item 2): metrics only; colours are the theme's. */
export interface Chrome {
  /** The idiom drawn here (a TV is always plain). */
  idiom: Look['idiom'];
  /** iOS 26 Liquid Glass under the chrome. */
  glass: boolean;
  /** Phones: 'system' = the system's own tab bar (iPhone; Liquid Glass on iOS 26), inside the safe area it gives the
   *  screens; 'm3' = a Material 3 navigation bar; 'dock' = a pill and a search circle above the bottom edge. */
  tabs: 'system' | 'm3' | 'dock';
  /** Settings is a gear at the top right of Home, pushed in the section shown (every phone), not a tab. */
  gear: boolean;
  /** The app's bar (m3, dock); 0 where the system draws it. */
  tabHeight: number;
  backIcon: IconName;
  backSize: number;
  /** A sheet's top corners (phones: attached to the left, right and bottom edges); the side sheet's corners. */
  sheetRadius: number;
  grabber: { width: number; height: number; top: number };
  dialogRadius: number;
  switch: 'system' | 'm3' | 'plain';
  /** iOS 26's glass tint under a sheet: the surface colour (stone) at 60 % (the glass keeps the system's material;
   *  docs/design.md › iOS keeps Liquid Glass). */
  sheetTint: string;
}

/** The chrome of `look` at this Ui. A TV is always plain. */
export function chromeFor(u: Ui, look: Look): Chrome {
  const idiom = u.tv ? 'plain' : look.idiom;
  const glass = idiom === 'apple' && look.material === 'glass';
  const material = idiom === 'material';
  const tabs = look.systemTabs && !u.tv ? 'system' : material ? 'm3' : 'dock';
  return {
    idiom,
    glass,
    tabs,
    gear: tabs === 'system' || u.stacked,
    tabHeight: tabs === 'system' ? 0 : tabs === 'm3' ? 64 : u.tabs,
    backIcon: material ? 'arrow-back' : 'back',
    backSize: idiom === 'apple' ? 44 : material ? 48 : u.button,
    sheetRadius: glass ? 34 : u.radius.sheet,
    // Each idiom's own grabber: iOS 36 × 5 at 9 pt from the top, Material 32 × 4 at 22 dp.
    grabber: material ? { width: 32, height: 4, top: 22 } : { width: 36, height: 5, top: 9 },
    dialogRadius: glass ? 34 : u.radius.panel,
    switch: idiom === 'apple' ? 'system' : material ? 'm3' : 'plain',
    // iOS 26's glass keeps the system's material; Ink only tints it (docs/design.md › iOS keeps Liquid Glass).
    sheetTint: alpha(color.stone, 0.6),
  };
}

/** The dock bar's distance from a bottom edge with no home indicator. */
export const DOCK_EDGE = 8;
/** Where content ends above a phone's tab bar: the system's bar is in the safe area it gives; m3 and dock pad it. */
export function tabsBottom(c: Chrome, insetBottom: number): number {
  if (c.tabs === 'system') return insetBottom;
  return c.tabHeight + (c.tabs === 'dock' ? insetBottom || DOCK_EDGE : insetBottom);
}

const chromes = themed((u) => chromeFor(u, platform.look));
/** This device's chrome; the same object for the same Ui (and theme). */
export function useChrome(): Chrome {
  return chromes(useUi());
}
