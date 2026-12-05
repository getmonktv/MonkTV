import { afterEach, describe, expect, it } from 'vitest';
import {
  ACCENTS,
  FAMILIES,
  FAMILY,
  color,
  fade,
  media,
  paletteOf,
  scrim,
  setTheme,
  themed,
  tint,
  uiFor,
  veil,
  type Choice,
  type Palette,
} from '../src/ui/theme';

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const rgba = (s: string): [Rgb, number] => {
  const n = s.slice(5, -1).split(',').map(Number);
  return [[n[0]!, n[1]!, n[2]!], n[3]!];
};
/** `top` (rgba) over `under`. */
const over = (top: string, under: Rgb): Rgb => {
  const [c, a] = rgba(top);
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

/** A card's fill over the page (a translucent one, or an opaque one). */
const card = (p: Palette): Rgb => (p.card[0] === '#' ? hex(p.card) : over(p.card, hex(p.ink)));

/** Every pair the UI draws (text 4.5:1, the ring and progress 3:1). */
function pairs(p: Palette): [string, number, number][] {
  const m = p.dark ? p : paletteOf({ family: p.family, dark: true, oled: false, accent: p.accentId });
  return [
    ['bone on a card', 4.5, ratio(hex(p.bone), card(p))],
    ['ash on a card', 4.5, ratio(hex(p.ash), card(p))],
    ['accent text on ink', 4.5, ratio(hex(p.accent), hex(p.ink))],
    ['accent text on a selected tint', 4.5, ratio(hex(p.accent), over(tint(0.16, p), hex(p.ink)))],
    ['onAccent on the lit top', 4.5, ratio(hex(p.onAccent), hex(p.accentHi))],
    ['ring on a card', 3, ratio(hex(p.accent), card(p))],
    ['bone on ink', 4.5, ratio(hex(p.bone), hex(p.ink))],
    ['bone on stone', 4.5, ratio(hex(p.bone), hex(p.stone))],
    ['ash on ink', 4.5, ratio(hex(p.ash), hex(p.ink))],
    ['ash on stone', 4.5, ratio(hex(p.ash), hex(p.stone))],
    ['ash on a focus fill over stone', 4.5, ratio(hex(p.ash), over(veil(0.1, p), hex(p.stone)))],
    ['bone on a focus fill over ink', 4.5, ratio(hex(p.bone), over(veil(0.1, p), hex(p.ink)))],
    ['ember on ink', 4.5, ratio(hex(p.ember), hex(p.ink))],
    ['ember on stone', 4.5, ratio(hex(p.ember), hex(p.stone))],
    ['onAccent on accent', 4.5, ratio(hex(p.onAccent), hex(p.accent))],
    ['ink on bone', 4.5, ratio(hex(p.ink), hex(p.bone))],
    ['white on emberFill', 4.5, ratio(WHITE, hex(p.emberFill))],
    ['ring on ink', 3, ratio(hex(p.accent), hex(p.ink))],
    ['ring on stone', 3, ratio(hex(p.accent), hex(p.stone))],
    ['ring inside media', 3, ratio(hex(m.accent), hex(m.ink))],
    ['progress on its track over ink', 3, ratio(hex(p.accent), over(veil(0.2, p), hex(p.ink)))],
    ['progress on its track over stone', 3, ratio(hex(p.accent), over(veil(0.2, p), hex(p.stone)))],
    ['media text on a 0.85 scrim over white art', 4.5, ratio(hex(m.bone), over(scrim(0.85, m), WHITE))],
    ['media ash on a 0.85 scrim over white art', 4.5, ratio(hex(m.ash), over(scrim(0.85, m), WHITE))],
    ['a media icon on a 0.55 scrim over white art', 3, ratio(hex(m.bone), over(scrim(0.55, m), WHITE))],
  ];
}

const NAVY: Choice = { family: 'navy', dark: true, oled: false, accent: 'gold' };
afterEach(() => setTheme(NAVY));

describe('themes', () => {
  it('every pair the UI draws is readable in every family, mode and accent (WCAG 2.2)', () => {
    const low: string[] = [];
    for (const family of FAMILIES)
      for (const [dark, oled] of [
        [true, false],
        [true, true],
        [false, false],
      ] as const)
        for (const a of ACCENTS) {
          const p = paletteOf({ family, dark, oled, accent: a });
          for (const [name, min, got] of pairs(p))
            if (got < min) low.push(`${p.id} ${a}: ${name} ${got.toFixed(2)} < ${min}`);
        }
    expect(low).toEqual([]);
  });

  it('each family has both modes, its accent and its shape; OLED is its dark mode on black', () => {
    for (const family of FAMILIES) {
      const dark = paletteOf({ family, dark: true, oled: false, accent: 'nope' as never });
      const light = paletteOf({ family, dark: false, oled: true, accent: 'nope' as never });
      const black = paletteOf({ family, dark: true, oled: true, accent: 'gold' });
      expect(dark.accentId).toBe(FAMILY[family].accent);
      expect([dark.dark, light.dark, light.oled]).toEqual([true, false, false]);
      expect(dark.ink).toBe(FAMILY[family].dark.ink);
      expect(light.ink).toBe(FAMILY[family].light.ink);
      expect(black.ink).toBe('#000000');
      expect(black.pageRgb).toBe('0,0,0');
      expect(dark.round).toBe(FAMILY[family].shape.round);
    }
    // Graphite is flat and sharp; Rosé round with pill controls.
    setTheme({ family: 'graphite' });
    const sharp = uiFor(1920, 1080);
    expect(color.card).toBe(color.cardHi);
    expect(sharp.radius.control).toBeLessThan(sharp.button / 2);
    setTheme({ family: 'rose' });
    const round = uiFor(1920, 1080);
    expect(round.radius.panel).toBeGreaterThan(sharp.radius.panel);
    expect(round.radius.control).toBe(999);
  });

  it('switches the palette in place, keeps media dark, and makes every themed style again', () => {
    const styles = themed(() => ({ bg: color.ink }));
    const navy = uiFor(390, 844);
    expect(styles(navy).bg).toBe('#0A1020');
    setTheme({ dark: false });
    expect(color.ink).toBe(FAMILY.navy.light.ink);
    expect(media.ink).toBe(FAMILY.navy.dark.ink);
    const light = uiFor(390, 844);
    expect(light).not.toBe(navy);
    expect(styles(light).bg).toBe(FAMILY.navy.light.ink);
    // The same theme again changes nothing.
    setTheme({ dark: false });
    expect(uiFor(390, 844)).toBe(light);
    setTheme({ family: 'ember' });
    expect(media.ink).toBe(FAMILY.ember.dark.ink);
    setTheme({ dark: true, oled: true });
    expect(media.ink).toBe('#000000');
    setTheme({ family: 'nope' as never });
    expect(color.family).toBe('navy');
  });

  it('the accent is chosen apart from the theme, kept across theme changes, and media follow it', () => {
    setTheme({ accent: 'violet' });
    const violet = color.accent;
    expect(color.accentId).toBe('violet');
    setTheme({ dark: false });
    expect(color.accentId).toBe('violet');
    // Darker on a light page; media stay dark with the dark tone.
    expect(color.accent).not.toBe(violet);
    expect(media.accent).toBe(violet);
    setTheme({ accent: 'nope' as never });
    expect(color.accentId).toBe('gold');
  });

  it('fades keep the page colour; dim is lighter on a light page', () => {
    setTheme({ dark: false });
    expect(fade(0)).toBe(`rgba(${color.pageRgb},0)`);
    expect(color.pageRgb).toBe('243,245,249');
    expect(scrim(0.5)).toBe('rgba(10,16,32,0.5)');
    setTheme({ dark: true });
    expect(fade(0.5)).toBe(scrim(0.5));
  });
});
