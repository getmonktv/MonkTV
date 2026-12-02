import { afterEach, describe, expect, it } from 'vitest';
import { PALETTES, color, fade, media, scrim, setTheme, themed, uiFor, veil, type Palette } from '../src/ui/theme';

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

/** Every pair the UI draws (text 4.5:1, the ring and progress 3:1). */
function pairs(p: Palette): [string, number, number][] {
  const m = p.dark ? p : PALETTES.blue;
  return [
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
    ['progress on its track over ink', 3, ratio(hex(p.sky), over(veil(0.2, p), hex(p.ink)))],
    ['progress on its track over stone', 3, ratio(hex(p.sky), over(veil(0.2, p), hex(p.stone)))],
    ['media text on a 0.85 scrim over white art', 4.5, ratio(hex(m.bone), over(scrim(0.85, m), WHITE))],
    ['media ash on a 0.85 scrim over white art', 4.5, ratio(hex(m.ash), over(scrim(0.85, m), WHITE))],
    ['a media icon on a 0.55 scrim over white art', 3, ratio(hex(m.bone), over(scrim(0.55, m), WHITE))],
  ];
}

afterEach(() => setTheme('blue'));

describe('themes', () => {
  it('every pair the UI draws is readable in every theme (WCAG 2.2)', () => {
    for (const p of Object.values(PALETTES))
      for (const [name, min, got] of pairs(p)) expect(got, `${p.id}: ${name}`).toBeGreaterThanOrEqual(min);
  });

  it('switches the palette in place, keeps media dark, and makes every themed style again', () => {
    const styles = themed(() => ({ bg: color.ink }));
    const blue = uiFor(390, 844);
    expect(styles(blue).bg).toBe('#0A1326');
    setTheme('light');
    expect(color.ink).toBe('#FFFFFF');
    expect(media.ink).toBe('#0A1326');
    const light = uiFor(390, 844);
    expect(light).not.toBe(blue);
    expect(styles(light).bg).toBe('#FFFFFF');
    // The same theme again changes nothing.
    setTheme('light');
    expect(uiFor(390, 844)).toBe(light);
    setTheme('oled');
    expect(media.ink).toBe('#000000');
    setTheme('nope' as never);
    expect(color.id).toBe('blue');
  });

  it('fades keep the page colour; dim is lighter on a light page', () => {
    setTheme('light');
    expect(fade(0)).toBe('rgba(255,255,255,0)');
    expect(scrim(0.5)).toBe('rgba(10,19,38,0.5)');
    setTheme('blue');
    expect(fade(0.5)).toBe(scrim(0.5));
  });
});
