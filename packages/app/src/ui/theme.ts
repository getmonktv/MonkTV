// Tokens, themes and viewport scaling. Sizes are px on a 1920×1080 TV; wide viewports (TV, desktop, tablet) scale them,
// a small viewport ("stacked": phones) has its own table and scrolls as one page. Colours come from the theme in use:
// one `color` object, changed in place by setTheme, after which the shell remounts everything themed once.
import { createContext, useContext } from 'react';
import { useWindowDimensions, type TextStyle } from 'react-native';
import { createStore } from 'zustand/vanilla';
import type { Look } from '@monktv/platform/types';
import { platform } from '../platform';
import { config } from '../config';
import type { IconName } from './Icon';

export type ThemeId = 'blue' | 'oled' | 'light';
/** One theme. `accent` (the logo's orange) is only the focus ring and the primary action; `sky` (its blue) only fills
 *  progress. */
export interface Palette {
  id: ThemeId;
  /** Dark page: light text, light status-bar icons, the native dark scheme. */
  dark: boolean;
  /** Page background; text on bone fills. */
  ink: string;
  /** Surfaces, placeholders, skeletons, dialogs. */
  stone: string;
  /** Text, icons, the "selected" fill. */
  bone: string;
  /** Secondary text and icons. */
  ash: string;
  accent: string;
  /** Text and icons on accent. */
  onAccent: string;
  sky: string;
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
}

const BLUE: Palette = {
  id: 'blue',
  dark: true,
  ink: '#0A1326',
  stone: '#15223D',
  bone: '#EEF2F8',
  ash: '#97A6C0',
  accent: '#F7802A',
  onAccent: '#0A1326',
  sky: '#6CBDE9',
  ember: '#F25F5C',
  emberFill: '#C62F35',
  pageRgb: '10,19,38',
  scrimRgb: '10,19,38',
  lineRgb: '238,242,248',
  dimK: 1,
};
const OLED: Palette = {
  id: 'oled',
  dark: true,
  ink: '#000000',
  stone: '#15171C',
  bone: '#F2F4F8',
  ash: '#9AA3B2',
  accent: '#F7802A',
  onAccent: '#000000',
  sky: '#6CBDE9',
  ember: '#F25F5C',
  emberFill: '#C62F35',
  pageRgb: '0,0,0',
  scrimRgb: '0,0,0',
  lineRgb: '242,244,248',
  dimK: 1,
};
const LIGHT: Palette = {
  id: 'light',
  dark: false,
  ink: '#FFFFFF',
  stone: '#EEF1F6',
  bone: '#0A1326',
  ash: '#4E5B72',
  accent: '#C2410C',
  onAccent: '#FFFFFF',
  sky: '#0B6BA8',
  ember: '#C62F35',
  emberFill: '#C62F35',
  pageRgb: '255,255,255',
  scrimRgb: '10,19,38',
  lineRgb: '10,19,38',
  dimK: 0.6,
};
export const PALETTES: Readonly<Record<ThemeId, Palette>> = { blue: BLUE, oled: OLED, light: LIGHT };
/** Text on emberFill, in every theme. */
export const ON_EMBER = '#FFFFFF';

/** The palette in use: one object, changed in place by setTheme, read as `color.stone`. */
export const color: Palette = { ...BLUE };
/** Video and artwork surfaces (the player, previews, channel logo plates, rank badges): always dark (the theme's own
 *  palette when it is dark, else Blue). */
export const media: Palette = { ...BLUE };

/** Dark over video or artwork, in every theme (HUD, badges, previews). */
export const scrim = (a: number, p: Palette = color): string => `rgba(${p.scrimRgb},${a})`;
/** The page colour at `a`: artwork fading into the page, bars over the page. */
export const fade = (a: number): string => `rgba(${color.pageRgb},${a})`;
/** A modal cover over the page (sheets, the open rail). */
export const dim = (a: number): string => `rgba(${color.scrimRgb},${a * color.dimK})`;
/** Bone at `a`: hairlines and focus fills. */
export const veil = (a: number, p: Palette = color): string => `rgba(${p.lineRgb},${a})`;
/** The theme's appearance as the system draws it: glass, keyboards. */
export const scheme = (): 'dark' | 'light' => (color.dark ? 'dark' : 'light');

/** Inside it, the kit's primitives (Text, Button, IconButton, Chip, Progress, the ring) draw with `media`. */
export const OnMedia = createContext(false);
/** The palette a primitive draws with here: `media` inside OnMedia, else `color`. */
export const usePalette = (): Palette => (useContext(OnMedia) ? media : color);

/** Which theme is drawn. The shell keys its themed subtree on it. */
export const theme = createStore<{ id: ThemeId }>(() => ({ id: 'blue' }));

/** Swaps the palette, drops every cached Ui (so every themed() style is made again), tells the platform (system bars,
 *  the browser's theme colour), then re-renders the shell, which remounts its themed subtree. An unknown id is Blue.
 *  `force`: at start, to set the system bars once. */
export function setTheme(id: ThemeId, force = false): void {
  const next = PALETTES[id] ?? BLUE;
  if (!force && next.id === color.id) return;
  Object.assign(color, next);
  Object.assign(media, next.dark ? next : BLUE);
  uis.clear();
  platform.setAppearance({ dark: next.dark, background: next.ink });
  theme.setState({ id: next.id });
}

/** Durations (ms). Every transition is 300 ms or less; nothing waits for one. */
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

export type TypeName = 'display' | 'title' | 'heading' | 'body' | 'caption';
type Spec = readonly [size: number, line: number, weight: TextStyle['fontWeight']];
const WIDE: Record<TypeName, Spec> = {
  display: [64, 1.1, '700'],
  title: [40, 1.15, '600'],
  heading: [28, 1.25, '600'],
  body: [22, 1.45, '400'],
  caption: [18, 1.35, '500'],
};
const STACKED: Record<TypeName, Spec> = {
  display: [30, 1.12, '700'],
  title: [22, 1.2, '600'],
  heading: [17, 1.3, '600'],
  body: [15, 1.45, '400'],
  caption: [13, 1.35, '500'],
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
  radius: { poster: number; panel: number; pill: number };
  /** Focus ring width and its distance from the element. */
  ring: number;
  ringGap: number;
  /** How far a focused element rises. */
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
      ...(name === 'display' ? { letterSpacing: -0.02 * fontSize } : {}),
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
    radius: { poster: stacked ? 6 : Math.max(4, px(6)), panel: stacked ? 12 : px(16), pill: 999 },
    ring: stacked ? 2 : Math.max(2, px(3)),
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
  const key = `${width}x${height}:${tv ? 1 : 0}${low ? 1 : 0}:${color.id}`;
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
  /** An iPhone (its system bar, or the dock where the system cannot set Search apart): the bar holds four sections and
   *  Search, as Apple's own apps do (a compact UITabBarController shows five items, the search tab included, and puts
   *  the rest under "More"), and Settings is a gear at the top right of Home, pushed in the section shown. */
  gear: boolean;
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
  /** Chrome colours, from the theme: bars, sheets, the selected tab's indicator, outlines. (The ripple: press.tsx.) */
  colors: { chrome: string; sheet: string; indicator: string; outline: string };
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
    gear: tabs === 'system' || (idiom === 'apple' && u.stacked),
    tabHeight: tabs === 'system' ? 0 : tabs === 'm3' ? 64 : u.tabs,
    backIcon: material ? 'arrow-back' : 'back',
    backSize: idiom === 'apple' ? 44 : material ? 48 : u.button,
    sheetRadius: glass ? 34 : material ? 28 : 16,
    sheetInset: glass ? 8 : 0,
    grabber: material ? { width: 32, height: 4, top: 22 } : { width: 36, height: 5, top: 5 },
    dialogRadius: glass || material ? 28 : u.radius.panel,
    cover: glass ? 0.35 : material ? 0.32 : 0.72,
    switch: idiom === 'apple' ? 'system' : material ? 'm3' : 'plain',
    colors: { chrome: color.stone, sheet: color.ink, indicator: veil(0.16), outline: color.ash },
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
