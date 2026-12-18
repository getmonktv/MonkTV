import { afterEach, describe, expect, it } from 'vitest';
import {
  BRAND,
  GROUND,
  GROUNDS,
  PIGMENT,
  invert,
  PIGMENTS,
  color,
  fade,
  media,
  paletteOf,
  scrim,
  setTheme,
  themed,
  uiFor,
  type Choice,
  type Palette,
} from '../src/ui/theme';

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
/** A colour as rgb and alpha (`#rrggbb` is opaque). */
const parse = (s: string): [Rgb, number] => {
  if (s[0] === '#') return [hex(s), 1];
  const n = s.slice(5, -1).split(',').map(Number);
  return [[n[0]!, n[1]!, n[2]!], n[3]!];
};
/** `top` over `under`. */
const over = (top: string, under: Rgb): Rgb => {
  const [c, a] = parse(top);
  return c.map((v, i) => v * a + under[i]! * (1 - a)) as Rgb;
};
const lum = (c: Rgb): number => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: Rgb, b: Rgb): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
const WHITE: Rgb = [255, 255, 255];
const on = (fg: string, bg: Rgb): number => ratio(over(fg, bg), bg);

/** Every pair the doc gates (docs/design.md › Colour): text 4.5, shapes 3. */
function pairs(p: Palette): [string, number, number][] {
  const page = hex(p.ink);
  const grounds: [string, Rgb][] = [
    ['page', page],
    ['surface', hex(p.stone)],
    ['raised', hex(p.card)],
  ];
  const out: [string, number, number][] = [];
  for (const [name, g] of grounds) {
    out.push([`text on ${name}`, 4.5, on(p.bone, g)]);
    out.push([`text2 on ${name}`, 4.5, on(p.ash, g)]);
    out.push([`text on wash over ${name}`, 4.5, ratio(hex(p.bone), over(p.wash, g))]);
    out.push([`text on washHi over ${name}`, 4.5, ratio(hex(p.bone), over(p.cardFocus, g))]);
    out.push([`ring on ${name}`, 3, on(p.ring, g)]);
  }
  const scrimOnWhite = over(media.scrim, WHITE);
  out.push(
    ['onAccent on accent', 4.5, ratio(hex(p.onAccent), hex(p.accent))],
    ['onPressed on pressed', 4.5, ratio(hex(p.onPressed), hex(p.accentHi))],
    ['onSolid on solid', 4.5, ratio(hex(p.onSolid), hex(p.solid))],
    ['Paper on the scrim over a white frame', 4.5, ratio(hex(media.bone), scrimOnWhite)],
    ['accent on page', 3, ratio(hex(p.accent), page)],
    ['accent on raised', 3, ratio(hex(p.accent), hex(p.card))],
    ['accentOnSolid on solid', 3, ratio(hex(p.accentOnSolid), hex(p.solid))],
    // A Seal number or a LIVE stamp on an inverted row.
    ['onAccent on accent, inverted', 4.5, ratio(hex(invert(p).onAccent), hex(invert(p).accent))],
    ['glyph on page', 3, ratio(hex(p.glyph), page)],
    ['glyph on surface', 3, ratio(hex(p.glyph), hex(p.stone))],
    ['the Stone Play on page', 3, ratio(hex(BRAND.stone), page)],
    ['the Stone Play on surface', 3, ratio(hex(BRAND.stone), hex(p.stone))],
    ['switch off knob on washHi over surface', 3, ratio(hex(p.ash), over(p.cardFocus, hex(p.stone)))],
    ['switch off knob on washHi over raised', 3, ratio(hex(p.ash), over(p.cardFocus, hex(p.card)))],
    ['progress fill on line2 over page', 3, ratio(hex(p.bone), over(p.line2, page))],
    ['progress fill on line2 over surface', 3, ratio(hex(p.bone), over(p.line2, hex(p.stone)))],
    ['seek fill on line2, on the scrim over white', 3, ratio(hex(media.bone), over(media.line2, scrimOnWhite))],
    [
      'seek fill on buffered (Paper 35 %), on the scrim over white',
      3,
      ratio(hex(media.bone), over(`rgba(${media.lineRgb},0.35)`, scrimOnWhite)),
    ],
    ['LIVE frame on Night', 3, ratio(hex(media.accent), hex(media.ink))],
    ['numeral on page', 3, ratio(over(p.numeral, page), page)],
  );
  return out;
}

const MODES = [
  [true, false],
  [true, true],
  [false, false],
] as const;
const START: Choice = { ground: 'warm', dark: true, oled: false, pigment: 'vermilion' };
afterEach(() => setTheme(START));

describe('themes', () => {
  it('every pair the doc gates is readable on every ground, pigment and mode (WCAG 2)', () => {
    const low: string[] = [];
    for (const ground of GROUNDS)
      for (const [dark, oled] of MODES)
        for (const pigment of PIGMENTS) {
          const p = paletteOf({ ground, dark, oled, pigment });
          // media follows the palette as setTheme sets it.
          setTheme({ ground, dark, oled, pigment });
          for (const [name, min, got] of pairs(p))
            if (got < min) low.push(`${p.id} ${pigment}: ${name} ${got.toFixed(2)} < ${min}`);
        }
    expect(low).toEqual([]);
  });

  it('a switch in a focused (inverted) row keeps its track: on and off read against the row (3:1)', () => {
    for (const g of GROUNDS)
      for (const dark of [true, false]) {
        const p = paletteOf({ ground: g, dark, oled: false, pigment: 'vermilion' });
        const i = invert(p);
        const row = hex(p.solid);
        expect(on(i.solid, row), `${g} ${dark} on`).toBeGreaterThanOrEqual(3);
        expect(on(i.onSolid, hex(i.solid)), `${g} ${dark} knob`).toBeGreaterThanOrEqual(3);
        expect(on(i.line2, row), `${g} ${dark} off edge`).toBeGreaterThan(1.3);
      }
  });

  it('the doc measures Warm and Vermilion as it says', () => {
    const night = paletteOf(START);
    const day = paletteOf({ ...START, dark: false });
    const r = (a: string, b: string): number => Math.round(ratio(hex(a), hex(b)) * 100) / 100;
    expect(r(night.onAccent, night.accent)).toBe(4.62);
    expect(r(night.onPressed, night.accentHi)).toBe(5.15);
    expect(r(day.accent, day.ink)).toBe(3.54);
    expect(r(day.ash, day.card)).toBe(4.5);
    expect([night.ink, night.stone, night.card, day.ink, day.stone, day.card]).toEqual([
      '#0F0D0B',
      '#1B1713',
      '#2A241F',
      '#F2EBDD',
      '#FAF6EE',
      '#E8E0D0',
    ]);
    // Night's text is Paper, Day's is Ink; the focus ring is the text colour, never the accent.
    expect([night.bone, day.bone, night.ring, day.ring]).toEqual(['#F2EBDD', '#1B1713', '#F2EBDD', '#1B1713']);
  });

  it('each ground has its tones; Pure black only changes the page; pigments change only the accent role', () => {
    for (const ground of GROUNDS) {
      const night = paletteOf({ ground, dark: true, oled: false, pigment: 'vermilion' });
      const black = paletteOf({ ground, dark: true, oled: true, pigment: 'vermilion' });
      const day = paletteOf({ ground, dark: false, oled: true, pigment: 'vermilion' });
      expect([night.ink, day.ink, day.oled]).toEqual([GROUND[ground].night[0], GROUND[ground].paper[0], false]);
      expect(black.ink).toBe('#000000');
      const { id: _a, ink: _b, oled: _c, pageRgb: _d, ...rest } = black;
      const { id: _e, ink: _f, oled: _g, pageRgb: _h, ...same } = night;
      expect(rest).toEqual(same);
      for (const pigment of PIGMENTS) {
        const p = paletteOf({ ground, dark: true, oled: false, pigment });
        expect(p.accent).toBe(PIGMENT[pigment].night);
        expect({ ...p, accent: '', accentHi: '', accentOnSolid: '', pigment: '' }).toEqual({
          ...night,
          accent: '',
          accentHi: '',
          accentOnSolid: '',
          pigment: '',
        });
      }
    }
    // Unknown names draw the defaults.
    expect(paletteOf({ ground: 'nope' as never, dark: true, oled: false, pigment: 'nope' as never })).toEqual(
      paletteOf(START),
    );
  });

  it('one shape for every theme: corners, controls and rings come from the input, not the ground', () => {
    const tv = uiFor(1920, 1080, true);
    expect(tv.radius).toMatchObject({ poster: 6, panel: 16, chip: 6, sheet: 24, stamp: 2 });
    expect(tv.radius.control).toBe(Math.round(0.22 * tv.button));
    expect([tv.ring, tv.ringGap]).toEqual([3, 4]);
    const phone = uiFor(390, 844, false);
    expect(phone.radius).toMatchObject({ poster: 4, panel: 12 });
    expect([phone.ring, phone.ringGap]).toEqual([2, 2]);
    const desk = uiFor(1920, 1080, false);
    expect([desk.ring, desk.ringGap]).toEqual([2, 2]);
    setTheme({ ground: 'graphite', dark: false });
    expect(uiFor(1920, 1080, true).radius).toEqual(tv.radius);
  });

  it('switches the palette in place, keeps media Night, and makes every themed style again', () => {
    const styles = themed(() => ({ bg: color.ink }));
    const warm = uiFor(390, 844);
    expect(styles(warm).bg).toBe('#0F0D0B');
    setTheme({ dark: false });
    expect(color.ink).toBe('#F2EBDD');
    expect(media.ink).toBe('#0F0D0B');
    const day = uiFor(390, 844);
    expect(day).not.toBe(warm);
    expect(styles(day).bg).toBe('#F2EBDD');
    // The same theme again changes nothing.
    setTheme({ dark: false });
    expect(uiFor(390, 844)).toBe(day);
    setTheme({ ground: 'indigo', pigment: 'cobalt' });
    expect(media.ink).toBe(GROUND.indigo.night[0]);
    expect(media.accent).toBe(PIGMENT.cobalt.night);
    expect(color.accent).toBe(PIGMENT.cobalt.paper);
    setTheme({ dark: true, oled: true });
    expect(media.ink).toBe('#000000');
  });

  it('fades keep the page colour; scrims are Night', () => {
    setTheme({ dark: false });
    expect(fade(0)).toBe(`rgba(${color.pageRgb},0)`);
    expect(color.pageRgb).toBe('242,235,221');
    expect(scrim(0.5)).toBe('rgba(15,13,11,0.5)');
    expect(color.scrim).toBe('rgba(15,13,11,0.8)');
    setTheme({ dark: true });
    expect(fade(0.5)).toBe(scrim(0.5));
  });
});
