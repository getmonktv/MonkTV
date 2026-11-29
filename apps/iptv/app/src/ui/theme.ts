// Design A "Cinematic" tokens (pkg-design/w4/ui-A/TOKENS.md): one colour ramp, white = focus and nothing else, and one scale.
// Token sizes are px on a 1920x1080 TV. Everything with a wide viewport (TV, desktop, tablet) scales them by the viewport
// (0.667 at 1280x720); a small viewport ("stacked": phones) has its own table and scrolls as one page.
import { useWindowDimensions } from 'react-native';
import type { DeviceClass } from '../contracts';

export const color = {
  bg: '#08090A', s1: '#121418', s2: '#1B1E23', s3: '#262A31', line: '#2C3038',
  text: '#F2F3F5', text2: '#B9BDC6', text3: '#8E939D',
  focus: '#FFFFFF', onFocus: '#08090A', onFocus2: '#3A3F47', keyline: 'rgba(0,0,0,.85)',
  accent: '#5AA9FF', accentOnWhite: '#0A5BC4', gold: '#FFCD3C', warn: '#F0B429', danger: '#FF6B5E',
  pill: 'rgba(255,255,255,.14)', pillHover: 'rgba(255,255,255,.26)', chipOnArt: 'rgba(8,9,10,.72)', glass: 'rgba(18,20,24,.96)',
} as const;

export const motion = { fastMs: 120, backdropSettleMs: 420, backdropFadeMs: 300, imageRestMs: 120 } as const;

/** Art without an image: the title on this (never initials). */
export const ART_GRADIENT = 'linear-gradient(160deg, #2A2F38 0%, #14171C 70%)';
/** One element, static linear layers: left and bottom for the text and the rows, top for the section menu. */
export const SCRIM = [
  'linear-gradient(90deg, rgba(8,9,10,.97) 0%, rgba(8,9,10,.92) 20%, rgba(8,9,10,.8) 36%, rgba(8,9,10,.5) 50%, rgba(8,9,10,.2) 62%, rgba(8,9,10,0) 72%)',
  'linear-gradient(180deg, rgba(8,9,10,.72) 0%, rgba(8,9,10,0) 20%)',
  'linear-gradient(0deg, rgba(8,9,10,1) 0%, rgba(8,9,10,.94) 22%, rgba(8,9,10,.55) 38%, rgba(8,9,10,0) 54%)',
].join(', ');
export const SCRIM_STACKED = [
  'linear-gradient(180deg, rgba(8,9,10,.72) 0%, rgba(8,9,10,0) 30%)',
  'linear-gradient(0deg, rgba(8,9,10,1) 0%, rgba(8,9,10,.8) 30%, rgba(8,9,10,.25) 70%, rgba(8,9,10,.25) 100%)',
].join(', ');

export interface TypeStyle { fontSize: number; lineHeight: number; fontWeight: string; letterSpacing?: number; [k: string]: unknown }
type TypeName = 'display' | 'h1' | 'h2' | 'title' | 'bodyLg' | 'body' | 'meta' | 'label';
type Spec = readonly [size: number, line: number, weight: string];
const WIDE: Record<TypeName, Spec> = {
  display: [88, 1.15, '900'], h1: [56, 1.1, '800'], h2: [36, 1.2, '700'], title: [28, 1.25, '600'], bodyLg: [28, 1.45, '400'],
  body: [24, 1.45, '400'], meta: [22, 1.3, '600'], label: [20, 1.2, '700'],
};
const STACKED: Record<TypeName, Spec> = {
  display: [34, 1.15, '800'], h1: [28, 1.15, '800'], h2: [20, 1.3, '700'], title: [16, 1.3, '600'], bodyLg: [16, 1.5, '400'],
  body: [15, 1.45, '400'], meta: [13, 1.35, '600'], label: [12, 1.2, '700'],
};

export interface Ui {
  width: number; height: number; deviceClass: DeviceClass;
  /** Small viewport: one page that scrolls, its own size table. */
  stacked: boolean;
  tv: boolean;
  /** tv-low: no scale animation, hard backdrop cuts (TOKENS §9). */
  low: boolean;
  /** Token px (1920x1080) → layout px. */
  px(n: number): number;
  type: Record<TypeName, TypeStyle>;
  gutter: number;
  /** Height of the section menu: cinematic backdrops start this much above their screen. */
  bar: number;
  button: number;
  chip: number;
  radius: { chip: number; card: number };
  ring: string;
  hoverRing: string;
  wide: { width: number; height: number };
  poster: { width: number; height: number };
  channel: { width: number; height: number };
  gap: number;
}

function build(width: number, height: number, deviceClass: DeviceClass): Ui {
  const tv = deviceClass === 'tv' || deviceClass === 'tv-low';
  const stacked = !tv && (width < 700 || height < 560);
  const k = stacked ? 0.5 : Math.max(0.5, Math.min(1.5, width / 1920, height / 1080));
  const px = (n: number): number => Math.round(n * k);
  const type = {} as Ui['type'];
  for (const name of Object.keys(WIDE) as TypeName[]) {
    const [size, line, fontWeight] = (stacked ? STACKED : WIDE)[name];
    const fontSize = stacked ? size : Math.max(12, px(size));
    type[name] = { fontSize, lineHeight: Math.round(fontSize * line), fontWeight, ...(name === 'display' && !stacked ? { letterSpacing: -1.5 * k } : {}) };
  }
  const gap = Math.max(1.5, 3 * k), ring = gap + Math.max(2, 4 * k);
  return {
    width, height, deviceClass, stacked, tv, low: deviceClass === 'tv-low', px, type,
    gutter: stacked ? 16 : px(96),
    bar: stacked ? 60 : px(128),
    button: stacked ? 48 : px(72),
    chip: stacked ? 26 : px(40),
    radius: { chip: stacked ? 6 : px(10), card: stacked ? 10 : px(16) },
    ring: `0 0 0 ${gap}px ${color.keyline}, 0 0 0 ${ring}px ${color.focus}`,
    hoverRing: `0 0 0 ${gap}px ${color.keyline}, 0 0 0 ${ring}px rgba(255,255,255,.5)`,
    wide: stacked ? { width: 232, height: 130 } : { width: px(420), height: px(236) },
    poster: stacked ? { width: 112, height: 168 } : { width: px(190), height: px(285) },
    channel: stacked ? { width: 232, height: 108 } : { width: px(420), height: px(176) },
    gap: stacked ? 12 : px(28),
  };
}

const uis = new Map<string, Ui>();
/** The same object for the same viewport, so styles and memoized components can depend on it. */
export function uiFor(width: number, height: number, deviceClass: DeviceClass): Ui {
  const key = `${width}x${height}:${deviceClass}`;
  let u = uis.get(key);
  if (!u) {
    if (uis.size > 8) uis.clear(); // a window being resized
    u = build(width, height, deviceClass);
    uis.set(key, u);
  }
  return u;
}

export function useUi(deviceClass: DeviceClass): Ui {
  const { width, height } = useWindowDimensions();
  return uiFor(width, height, deviceClass);
}

/** Styles made once per Ui. */
export function themed<T>(make: (u: Ui) => T): (u: Ui) => T {
  const cache = new WeakMap<Ui, T>();
  return (u) => {
    let v = cache.get(u);
    if (!v) { v = make(u); cache.set(u, v); }
    return v;
  };
}

/** "7,4" / "7.4". */
export function ratingText(n: number, locale: 'it' | 'en'): string {
  const s = n.toFixed(1);
  return locale === 'it' ? s.replace('.', ',') : s;
}
