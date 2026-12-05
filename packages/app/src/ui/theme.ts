// Tokens, themes and viewport scaling. Sizes are px on a 1920×1080 TV; wide viewports (TV, desktop, tablet) scale them,
// a small viewport ("stacked": phones) has its own table and scrolls as one page. Colours come from the theme in use:
// one `color` object, changed in place by setTheme, after which the shell remounts everything themed once. A theme is a
// family (its colours in a dark and a light mode, and its shape: corners, controls, glows, glass) with an accent.
import { createContext, useContext } from 'react';
import { useWindowDimensions, type TextStyle } from 'react-native';
import { createStore } from 'zustand/vanilla';
import type { Look } from '@monktv/platform/types';
import { platform } from '../platform';
import { config } from '../config';
import type { IconName } from './Icon';

/** A theme family: a dark and a light palette, a default accent and a shape (corners, glows, glass). */
export type FamilyId = 'navy' | 'graphite' | 'nord' | 'ocean' | 'forest' | 'ember' | 'rose';
export const FAMILIES: readonly FamilyId[] = ['navy', 'graphite', 'nord', 'ocean', 'forest', 'ember', 'rose'];
export type AccentId = 'gold' | 'blue' | 'violet' | 'green' | 'rose' | 'orange';
export const ACCENTS: readonly AccentId[] = ['gold', 'blue', 'violet', 'green', 'rose', 'orange'];

/** What a family changes beyond its colours, all through tokens (Ui.radius, surface(), glow(), PageGlow). */
export interface Shape {
  /** Corners of art and panels, × the base (sharp 0.45 … round 1.7). */
  round: number;
  /** Buttons, chips and choice tracks: pills, or rectangles with the family's corners. */
  controls: 'pill' | 'rect';
  /** The page's glows and the focus glow, × (0: none). */
  glow: number;
  /** A card's light from the top, × (0: flat cards). */
  glass: number;
}

/** One family in one mode with its accent. The accent is the one colour of primary actions, selection, links, progress
 *  and the focus; every other colour is the family's greys. Surfaces are translucent fills with a top light and a
 *  hairline edge over a page with soft glows: glass without blur, cheap on slow TVs. */
export interface Palette extends Shape {
  /** family-mode(-oled): what Ui and the themed subtree are keyed on. */
  id: string;
  family: FamilyId;
  accentId: AccentId;
  /** Dark page: light text, light status-bar icons, the native dark scheme. */
  dark: boolean;
  /** The dark mode on a true black page. */
  oled: boolean;
  /** Page background; text on bone fills. */
  ink: string;
  /** Solid surfaces: placeholders, skeletons, art boxes. */
  stone: string;
  /** Text, icons. */
  bone: string;
  /** Secondary text and icons. */
  ash: string;
  accent: string;
  /** The lit top of the accent's gradient (primary buttons). */
  accentHi: string;
  /** rgb of the accent: tints (selected pills, badges) and the focus glow. */
  accentRgb: string;
  /** Text and icons on accent. */
  onAccent: string;
  /** The live dot, the now-line, error text. */
  ember: string;
  /** The LIVE chip and a danger button, with ON_EMBER text. */
  emberFill: string;
  /** rgb of the page (fade), of dark over media (scrim, dim) and of hairlines (veil). */
  pageRgb: string;
  scrimRgb: string;
  lineRgb: string;
  /** dim(a) = scrim(a · dimK): a lighter modal cover on a light page. */
  dimK: number;
  /** A card's fill, the top of its light, a focused card's fill and the hairline around cards. */
  card: string;
  cardHi: string;
  cardFocus: string;
  hairline: string;
  /** rgb of the page's neutral glow, and how strong glows are (0 = none). */
  glowRgb: string;
  glowK: number;
}

/** A mode's own colours: the page, solid surfaces, text, secondary text, the neutral glow (rgb) and, light modes, the
 *  opaque card. */
interface Tones {
  ink: string;
  stone: string;
  bone: string;
  ash: string;
  glow: string;
  card?: string;
}
export interface Family {
  accent: AccentId;
  dark: Tones;
  light: Tones;
  shape: Shape;
}

/** Each family has a personality: Navy (deep blue, soft, glowing: the default), Graphite (neutral grey, sharp, flat, no
 *  glow), Nord (arctic slate, square controls, faint glow), Ocean (deep teal, the glassiest), Forest (green, rounder),
 *  Ember (warm brown and cream, round, warm glows), Rosé (plum and blush, the roundest). */
export const FAMILY: Readonly<Record<FamilyId, Family>> = {
  navy: {
    accent: 'gold',
    dark: { ink: '#0A1020', stone: '#151D31', bone: '#F1F4F9', ash: '#9AA7BE', glow: '56,92,168' },
    light: { ink: '#F3F5F9', stone: '#E9ECF2', bone: '#0B1324', ash: '#4B566B', glow: '120,150,210' },
    shape: { round: 1, controls: 'pill', glow: 1, glass: 1 },
  },
  graphite: {
    accent: 'violet',
    dark: { ink: '#101113', stone: '#1C1D20', bone: '#F2F2F3', ash: '#A0A2A8', glow: '90,92,100' },
    light: { ink: '#F5F5F6', stone: '#E8E8EA', bone: '#121316', ash: '#50525A', glow: '150,150,160' },
    shape: { round: 0.45, controls: 'rect', glow: 0, glass: 0 },
  },
  nord: {
    accent: 'blue',
    dark: { ink: '#171A21', stone: '#20242D', bone: '#ECEFF4', ash: '#A9B1C1', glow: '94,129,172' },
    light: { ink: '#EFF2F6', stone: '#E2E6ED', bone: '#2E3440', ash: '#4A5468', glow: '129,161,193', card: '#F8F9FB' },
    shape: { round: 0.7, controls: 'rect', glow: 0.5, glass: 0.6 },
  },
  ocean: {
    accent: 'green',
    dark: { ink: '#05151A', stone: '#0D2329', bone: '#EAF5F6', ash: '#93B1B6', glow: '30,120,140' },
    light: { ink: '#EFF6F7', stone: '#DFECEE', bone: '#08232A', ash: '#41585C', glow: '110,180,195' },
    shape: { round: 1.1, controls: 'pill', glow: 1.2, glass: 1.5 },
  },
  forest: {
    accent: 'gold',
    dark: { ink: '#0A1410', stone: '#14221B', bone: '#EEF3EF', ash: '#9BB0A3', glow: '52,110,80' },
    light: { ink: '#F1F5F1', stone: '#E3EAE3', bone: '#0F1D15', ash: '#46574C', glow: '120,170,135' },
    shape: { round: 1.25, controls: 'pill', glow: 0.9, glass: 1 },
  },
  ember: {
    accent: 'orange',
    dark: { ink: '#150E0C', stone: '#231815', bone: '#F7EFEA', ash: '#B5A197', glow: '160,72,40' },
    light: { ink: '#FAF5F0', stone: '#EFE6DD', bone: '#24160F', ash: '#5D4B41', glow: '225,150,110', card: '#FFFDFB' },
    shape: { round: 1.4, controls: 'pill', glow: 1.4, glass: 1.1 },
  },
  rose: {
    accent: 'rose',
    dark: { ink: '#150D13', stone: '#241722', bone: '#F8EEF3', ash: '#B6A0AD', glow: '150,60,110' },
    light: { ink: '#FBF4F6', stone: '#F1E5EA', bone: '#27131D', ash: '#614A56', glow: '220,150,180' },
    shape: { round: 1.7, controls: 'pill', glow: 1.2, glass: 1.2 },
  },
};

type Tone = Pick<Palette, 'accent' | 'accentHi' | 'accentRgb' | 'onAccent'>;
const rgbOf = (h: string): string => {
  const n = parseInt(h.slice(1), 16);
  return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
};
const tone = (accent: string, accentHi: string, onAccent: string): Tone => ({
  accent,
  accentHi,
  onAccent,
  accentRgb: rgbOf(accent),
});
/** Each accent on a dark page (dark text on it) and on a light one (darker, white text on it), so both stay legible. */
export const ACCENT_TONES: Readonly<Record<AccentId, { dark: Tone; light: Tone }>> = {
  gold: { dark: tone('#E2B45C', '#F0CD85', '#1C1405'), light: tone('#7A530A', '#8C6110', '#FFFFFF') },
  blue: { dark: tone('#5E9EFF', '#8AB9FF', '#06101F'), light: tone('#1A55BA', '#1F5FCC', '#FFFFFF') },
  violet: { dark: tone('#A08BFF', '#BDAEFF', '#130B2B'), light: tone('#5B3CC4', '#6646D6', '#FFFFFF') },
  green: { dark: tone('#3FCB8C', '#6EDDAA', '#04170E'), light: tone('#0F663D', '#127547', '#FFFFFF') },
  rose: { dark: tone('#F4738F', '#F89AAF', '#2A0710'), light: tone('#A8264B', '#BB2E55', '#FFFFFF') },
  orange: { dark: tone('#F7802A', '#FFA25C', '#1A0C02'), light: tone('#A8380A', '#B83F0E', '#FFFFFF') },
};
/** Text on emberFill, in every theme. */
export const ON_EMBER = '#FFFFFF';

/** What is drawn: a family in a mode (OLED: the dark one on black) with an accent. */
export interface Choice {
  family: FamilyId;
  dark: boolean;
  oled: boolean;
  accent: AccentId;
}

const a3 = (n: number): number => Math.round(n * 1000) / 1000;
/** `hex` darkened toward black by `k`. */
const darker = (hex: string, k: number): string =>
  '#' +
  rgbOf(hex)
    .split(',')
    .map((v) =>
      Math.round(Number(v) * (1 - k))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase();

/** The palette of a choice (an unknown family is Navy, an unknown accent the family's). */
export const paletteOf = ({ family, dark, oled, accent }: Choice): Palette => {
  const id = FAMILY[family] ? family : 'navy';
  const f = FAMILY[id];
  const accentId = ACCENT_TONES[accent] ? accent : f.accent;
  const black = dark && oled;
  const t = dark ? f.dark : f.light;
  const g = f.shape.glass;
  const card = a3(0.025 + 0.01 * g + (black ? 0.005 : 0));
  const white = (a: number): string => `rgba(255,255,255,${a3(a)})`;
  return {
    ...f.shape,
    id: `${id}-${dark ? 'dark' : 'light'}${black ? '-oled' : ''}`,
    family: id,
    accentId,
    dark,
    oled: black,
    ink: black ? '#000000' : t.ink,
    stone: black ? darker(t.stone, 0.3) : t.stone,
    bone: t.bone,
    ash: t.ash,
    ...ACCENT_TONES[accentId][dark ? 'dark' : 'light'],
    ember: dark ? '#F25F5C' : '#B3272D',
    emberFill: '#C62F35',
    pageRgb: black ? '0,0,0' : rgbOf(t.ink),
    scrimRgb: black ? '0,0,0' : rgbOf(f.dark.ink),
    lineRgb: rgbOf(t.bone),
    dimK: dark ? 1 : 0.6,
    ...(dark
      ? {
          card: white(card),
          cardHi: white(card + 0.035 * g),
          cardFocus: white(card + 0.065 + (black ? 0.005 : 0)),
          hairline: white(0.08 + 0.02 * Math.max(0, g - 1) + (black ? 0.01 : 0)),
        }
      : {
          card: t.card ?? '#FFFFFF',
          cardHi: t.card ?? '#FFFFFF',
          cardFocus: t.card ?? '#FFFFFF',
          hairline: `rgba(${rgbOf(t.bone)},0.1)`,
        }),
    glowRgb: t.glow,
    glowK: a3(f.shape.glow * (black ? 0.55 : dark ? 1 : 0.8)),
  };
};

const START: Choice = { family: 'navy', dark: true, oled: false, accent: 'gold' };
/** The palette in use: one object, changed in place by setTheme, read as `color.stone`. */
export const color: Palette = paletteOf(START);
/** Video and artwork surfaces (the player, previews, channel logo plates, rank badges): always dark (the family's dark
 *  mode, OLED when chosen, with the same accent). */
export const media: Palette = paletteOf(START);

/** Dark over video or artwork, in every theme (HUD, badges, previews). */
export const scrim = (a: number, p: Palette = color): string => `rgba(${p.scrimRgb},${a})`;
/** The page colour at `a`: artwork fading into the page, bars over the page. */
export const fade = (a: number): string => `rgba(${color.pageRgb},${a})`;
/** A modal cover over the page (sheets, the open rail). */
export const dim = (a: number): string => `rgba(${color.scrimRgb},${a * color.dimK})`;
/** Bone at `a`: hairlines and focus fills. */
export const veil = (a: number, p: Palette = color): string => `rgba(${p.lineRgb},${a})`;
/** The accent at `a`: selected pills, tinted badges, the focus glow. */
export const tint = (a: number, p: Palette = color): string => `rgba(${p.accentRgb},${a})`;
/** The theme's appearance as the system draws it: glass, keyboards. */
export const scheme = (): 'dark' | 'light' => (color.dark ? 'dark' : 'light');

/** A card or panel: its fill with a light from the top and a hairline edge (react-native-web and React Native both
 *  draw `backgroundImage` gradients). `flat`: no light (long lists: one fill per line is cheaper; a flat family). */
export const surface = (p: Palette = color, flat = false): object => ({
  backgroundColor: p.card,
  ...(flat || p.card === p.cardHi ? {} : { backgroundImage: `linear-gradient(to bottom, ${p.cardHi}, ${p.card})` }),
  borderWidth: 1,
  borderColor: p.hairline,
});
/** An opaque panel's light from the top (sheets, dialogs, the open rail), over its own fill; with its hairline edge. */
export const panelLight = (p: Palette = color): object => ({
  ...(p.card === p.cardHi
    ? {}
    : { backgroundImage: `linear-gradient(to bottom, ${p.cardHi}, ${p.card} 45%, rgba(${p.lineRgb},0))` }),
  borderColor: p.hairline,
});
/** The primary action's fill: the accent lit from the top. */
export const accentFill = (p: Palette = color): object => ({
  backgroundColor: p.accent,
  backgroundImage: `linear-gradient(to bottom, ${p.accentHi}, ${p.accent})`,
});
/** A soft glow under the focus and primary actions, as strong as the family's glows (none on slow devices: one shadow
 *  is cheap, many are not; none in a family without glows). */
export const glow = (u: Ui, a: number, p: Palette = color): object =>
  u.low || !p.glow
    ? {}
    : { boxShadow: `0 0 ${u.stacked ? 12 : u.px(20)}px rgba(${p.accentRgb},${a3(Math.min(1, a * p.glow))})` };

/** Inside it, the kit's primitives (Text, Button, IconButton, Chip, Progress, the ring) draw with `media`. */
export const OnMedia = createContext(false);
/** Inside, primitives draw on the inverted focus card of dense lists (a bone ground, as ARVIO's guide): bone and ink
 *  swap, ash is a softer ink. */
export const Inverted = createContext(false);
const inverted = new Map<string, Palette>();
/** `p` for the inverted card (per palette and accent: the palettes change in place with the theme). */
export function invert(p: Palette): Palette {
  const k = `${p === media ? 'm' : 'c'}:${p.id}:${p.accentId}`;
  let out = inverted.get(k);
  if (!out) inverted.set(k, (out = { ...p, bone: p.ink, ink: p.bone, ash: `rgba(${p.pageRgb},0.62)` }));
  return out;
}
/** The palette a primitive draws with here: `media` inside OnMedia, else `color`; inverted inside Inverted. */
export const usePalette = (): Palette => {
  const p = useContext(OnMedia) ? media : color;
  return useContext(Inverted) ? invert(p) : p;
};

/** Which palette and accent are drawn. The shell keys its themed subtree on them. */
export const theme = createStore<{ id: string; accent: AccentId }>(() => ({ id: color.id, accent: color.accentId }));

let following = false;
/** Swaps the palette, drops every cached Ui (so every themed() style is made again), tells the platform (system bars,
 *  the browser's theme colour, whether the native scheme follows the device), then re-renders the shell, which
 *  remounts its themed subtree. `auto`: the mode follows the device. `force`: at start, to set the system bars once. */
export function setTheme(choice: Partial<Choice>, { auto = following, force = false } = {}): void {
  const next = paletteOf({
    family: color.family,
    dark: color.dark,
    oled: color.oled,
    accent: color.accentId,
    ...choice,
  });
  const same = next.id === color.id && next.accentId === color.accentId;
  if (!force && same && auto === following) return;
  following = auto;
  platform.setAppearance({ dark: next.dark, background: next.ink, auto });
  if (same && !force) return;
  Object.assign(color, next);
  Object.assign(
    media,
    next.dark ? next : paletteOf({ family: next.family, dark: true, oled: false, accent: next.accentId }),
  );
  uis.clear();
  theme.setState({ id: next.id, accent: next.accentId });
}

/** Durations (ms). Every transition is 300 ms or less (a held press's sink lasts its hold); nothing waits for one. */
export const motion = {
  /** Focus lift and grow, pressed out, rail labels, the segment pill. */
  fastMs: 140,
  /** Pressed in. */
  pressMs: 100,
  /** Tab and section crossfades, billboard text, content replacing a skeleton. */
  fadeMs: 180,
  /** Screen push and pop (phones), sheets, dialogs, toasts, rows replacing skeletons. */
  enterMs: 220,
  /** A TV poster opening into its wide card. */
  openMs: 280,
  /** The billboard's backdrop crossfade, the longest transition. */
  heroMs: 300,
  /** The skeleton pulse's period (a loop). */
  pulseMs: 1000,
  /** A touch shows "pressed" only when held this long: a fling never flashes it. */
  pressDelayMs: 80,
  /** A touch or an OK held this long is a long press (a card's actions). */
  longPressMs: 500,
  /** The billboard follows the focused title after this much rest. */
  billboardRestMs: 420,
  /** Images get their source only after this much key rest. */
  imageRestMs: 120,
  /** A category rail applies the focused entry after this much rest. */
  railRestMs: 200,
  /** CH± presses become one open after this much rest. */
  zapRestMs: 350,
} as const;

/** `label`: a small, spaced, upper-case caption over a group ("GUIDE"). */
export type TypeName = 'display' | 'title' | 'heading' | 'body' | 'caption' | 'label';
type Spec = readonly [size: number, line: number, weight: TextStyle['fontWeight']];
const WIDE: Record<TypeName, Spec> = {
  display: [64, 1.1, '700'],
  title: [40, 1.15, '600'],
  heading: [28, 1.25, '600'],
  body: [22, 1.45, '400'],
  caption: [18, 1.35, '500'],
  label: [16, 1.3, '600'],
};
const STACKED: Record<TypeName, Spec> = {
  display: [30, 1.12, '700'],
  title: [22, 1.2, '600'],
  heading: [17, 1.3, '600'],
  body: [15, 1.45, '400'],
  caption: [13, 1.35, '500'],
  label: [11, 1.3, '600'],
};

export interface Size {
  width: number;
  height: number;
}

export interface Ui {
  width: number;
  height: number;
  /** Small viewport: one page that scrolls, bottom tabs, its own size table. */
  stacked: boolean;
  tv: boolean;
  /** Slow device: no animations. */
  low: boolean;
  /** Token px (1920×1080) → layout px. */
  px(n: number): number;
  type: Record<TypeName, TextStyle>;
  gutter: number;
  /** Section rail width, collapsed and open (wide viewports). */
  rail: number;
  railOpen: number;
  /** Bottom tab bar height without the safe area (stacked). */
  tabs: number;
  button: number;
  chip: number;
  /** Corners, in the family's shape: art (posters, stills), panels (cards, lines, sheets, dialogs), controls (buttons,
   *  chips, choice tracks: a pill or the family's rectangle) and pills (always round: knobs, progress, badges). */
  radius: { poster: number; panel: number; control: number; pill: number };
  /** Focus ring width (a thin accent line) and its distance from the element. */
  ring: number;
  ringGap: number;
  /** Room kept around a focusable for its focus: the ring, its glow and the growth of a focused element. */
  lift: number;
  poster: Size;
  wide: Size;
  /** Rank numeral area of a Top 10 card. */
  rank: number;
  gap: number;
  /** Fixed billboard height on wide viewports. */
  billboard: number;
}

function build(width: number, height: number, tv: boolean, low: boolean): Ui {
  const stacked = !tv && (width < 700 || height < 560);
  const k = stacked ? 1 : Math.max(0.5, Math.min(1.5, width / 1920, height / 1080));
  const px = (n: number): number => Math.round(n * k);
  const type = {} as Ui['type'];
  for (const name of Object.keys(WIDE) as TypeName[]) {
    const [size, line, fontWeight] = (stacked ? STACKED : WIDE)[name];
    const fontSize = stacked ? size : Math.max(12, px(size));
    type[name] = {
      fontSize,
      lineHeight: Math.round(fontSize * line),
      fontWeight,
      ...(config.fontFamily ? { fontFamily: config.fontFamily } : {}),
      ...(name === 'display' || name === 'title' ? { letterSpacing: -0.015 * fontSize } : {}),
      ...(name === 'label' ? { letterSpacing: 0.12 * fontSize, textTransform: 'uppercase' as const } : {}),
    };
  }
  return {
    width,
    height,
    stacked,
    tv,
    low,
    px,
    type,
    gutter: stacked ? 16 : px(64),
    rail: stacked ? 0 : px(112),
    railOpen: stacked ? 0 : px(360),
    tabs: 56,
    button: stacked ? 44 : px(64),
    chip: stacked ? 24 : px(36),
    radius: {
      poster: Math.max(3, Math.round((stacked ? 8 : Math.max(6, px(12))) * Math.min(color.round, 1.4))),
      panel: Math.max(4, Math.round((stacked ? 16 : Math.max(12, px(22))) * color.round)),
      control: color.controls === 'pill' ? 999 : Math.max(4, Math.round((stacked ? 44 : px(64)) * 0.2 * color.round)),
      pill: 999,
    },
    ring: stacked ? 2 : Math.max(2, px(2.5)),
    ringGap: stacked ? 2 : Math.max(2, px(3)),
    lift: stacked ? 0 : px(6),
    poster: stacked ? { width: 108, height: 162 } : { width: px(200), height: px(300) },
    wide: stacked ? { width: 220, height: 124 } : { width: px(400), height: px(225) },
    rank: stacked ? 44 : px(96),
    gap: stacked ? 10 : px(20),
    billboard: stacked ? 0 : px(600),
  };
}

const uis = new Map<string, Ui>();
/** The same object for the same viewport, so styles and memoized components can depend on it. */
export function uiFor(width: number, height: number, tv = platform.isTV, low = platform.lowEnd): Ui {
  const key = `${width}x${height}:${tv ? 1 : 0}${low ? 1 : 0}:${color.id}:${color.accentId}`;
  let u = uis.get(key);
  if (!u) {
    if (uis.size > 8) uis.clear(); // a window being resized
    u = build(width, height, tv, low);
    uis.set(key, u);
  }
  return u;
}

export function useUi(): Ui {
  const { width, height } = useWindowDimensions();
  return uiFor(width, height);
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
  /** Settings is a gear at the top right of Home, pushed in the section shown (every phone, as ARVIO leaves it behind
   *  the avatar), not a tab. */
  gear: boolean;
  /** An iPhone (its system bar, or the dock where the system cannot set Search apart): the bar holds four sections and
   *  Search, as Apple's own apps do (a compact UITabBarController shows five items, the search tab included, and puts
   *  the rest under "More"); Series shares Movies' tab. */
  four: boolean;
  /** The app's bar (m3, dock); 0 where the system draws it. */
  tabHeight: number;
  backIcon: IconName;
  backSize: number;
  sheetRadius: number;
  /** Auto-height sheets float this far inside the screen (iOS 26). */
  sheetInset: number;
  grabber: { width: number; height: number; top: number };
  dialogRadius: number;
  /** Alpha of the cover behind sheets and dialogs. */
  cover: number;
  switch: 'system' | 'm3' | 'plain';
  /** Chrome colours, from the theme: bars, sheets (solid, and the glass's tint), the selected tab's indicator,
   *  outlines. (The ripple: press.tsx.) */
  colors: { chrome: string; sheet: string; sheetTint: string; indicator: string; outline: string };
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
    four: tabs === 'system' || (idiom === 'apple' && u.stacked),
    tabHeight: tabs === 'system' ? 0 : tabs === 'm3' ? 64 : u.tabs,
    backIcon: material ? 'arrow-back' : 'back',
    backSize: idiom === 'apple' ? 44 : material ? 48 : u.button,
    sheetRadius: glass
      ? 34
      : material
        ? 28
        : idiom === 'apple'
          ? 16
          : Math.round((u.stacked ? 20 : u.px(28)) * color.round),
    sheetInset: glass ? 8 : 0,
    // iOS 26's floating sheets: the grabber sits lower under their larger corners.
    grabber: material ? { width: 32, height: 4, top: 22 } : { width: 36, height: 5, top: 9 },
    dialogRadius: glass || material ? 28 : Math.round((u.stacked ? 20 : u.px(28)) * color.round),
    cover: glass ? 0.35 : material ? 0.32 : 0.72,
    switch: idiom === 'apple' ? 'system' : material ? 'm3' : 'plain',
    colors: {
      chrome: color.stone,
      // Raised above the page as iOS's and Material's dark sheets are: on the page's own colour (black on a true black
      // page) a sheet had no edge, and the page showed beside a floating one as if it were cut.
      sheet: color.dark ? color.stone : color.card,
      sheetTint: `rgba(${rgbOf(color.dark ? color.stone : color.card)},0.9)`,
      indicator: tint(0.18),
      outline: color.ash,
    },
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
