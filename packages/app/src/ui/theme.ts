// Tokens and viewport scaling. Sizes are px on a 1920×1080 TV; wide viewports (TV, desktop, tablet) scale them, a small
// viewport ("stacked": phones) has its own table and scrolls as one page.
import { useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import { platform } from '../platform';
import { config } from '../config';

/** The logo's colours. `accent` (its orange) is only the focus ring and the primary action; `sky` (its blue) only fills
 *  progress. */
export const color = {
  ink: '#0A1326',
  stone: '#15223D',
  accent: '#F7802A',
  sky: '#6CBDE9',
  bone: '#EEF2F8',
  ash: '#97A6C0',
  ember: '#E5484D',
} as const;

/** Ink at `alpha`: every scrim. */
export const scrim = (alpha: number): string => `rgba(10,19,38,${alpha})`;
/** Bone at `alpha`: hairlines and hover fills on stone. */
export const veil = (alpha: number): string => `rgba(238,242,248,${alpha})`;

export const motion = {
  fastMs: 140,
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
  /** Slow device: no transitions. */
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
  const key = `${width}x${height}:${tv ? 1 : 0}${low ? 1 : 0}`;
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

/** A CSS transition where the renderer animates them and the device is fast; nothing elsewhere. */
export function transition(u: Ui, property: string, ms: number = motion.fastMs): ViewStyle {
  if (u.low || !config.cssTransitions) return {};
  return {
    transitionProperty: property,
    transitionDuration: `${ms}ms`,
    transitionTimingFunction: 'ease-out',
  } as ViewStyle;
}

/** The focused element rises; only `transform` changes. */
export function lifted(u: Ui, focused: boolean): ViewStyle {
  return { transform: [{ translateY: focused ? -u.lift : 0 }], ...transition(u, 'transform') };
}
