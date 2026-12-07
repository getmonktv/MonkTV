// Writes every build's app icons, banners and splash images from the mark's masters (docs/design/mark/*.svg,
// docs/design.md › App icon and assets), drawn by headless Chromium so each file is the master as it is. Run after a
// master changes: node scripts/icons.ts
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';

const root = new URL('..', import.meta.url);
const mark = (f: string): string => readFileSync(new URL(`docs/design/mark/${f}.svg`, root), 'utf8');
const NIGHT = '#0F0D0B';
const PAPER = '#F2EBDD';
const INK = '#1B1713';

/** A master's inner drawing (everything inside its <svg>), and its viewBox. */
function inner(f: string): { body: string; box: string } {
  const s = mark(f);
  return {
    body: s.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''),
    box: /viewBox="([^"]+)"/.exec(s)![1]!,
  };
}
/** A master in Paper ink (the Night version): Ink fills become Paper; the Play stays Seal. */
const paper = (svg: string): string => svg.replaceAll(INK, PAPER);
/** A tile master with square corners: stores and launchers apply their own mask. */
const square = (svg: string): string => svg.replace(/(<rect id="tile"[^>]*?) rx="[^"]+"/, '$1');
/** A master drawn into a box of `w` × `h` px. */
const svgOf = (f: string, w: number, h: number, edit = (s: string) => s): string =>
  edit(mark(f)).replace(/<svg([^>]*?) width="[^"]+" height="[^"]+"/, `<svg$1 width="${w}" height="${h}"`);

/** The lockup (The mark): the Still mark in Paper, 1.83 em tall, 0.3 em before the Night wordmark; its height is the
 *  mark's. */
function lockup(height: number, master: 'brush-still' | 'still'): { svg: string; width: number } {
  const em = height / 1.83;
  const word = inner('wordmark-night');
  const [, , bw, bh] = word.box.split(' ').map(Number) as [number, number, number, number];
  const ww = (bw * em) / 100;
  const wh = (bh * em) / 100;
  const m = inner(master);
  const width = Math.round(height + 0.3 * em + ww);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<svg x="0" y="0" width="${height}" height="${height}" viewBox="${m.box}">${paper(m.body)}</svg>
<svg x="${height + 0.3 * em}" y="${(height - wh) / 2}" width="${ww}" height="${wh}" viewBox="${word.box}">${word.body}</svg>
</svg>`;
  return { svg, width };
}

/** A page of `w` × `h` px with `bg` (CSS) and `svg` centred at `scale` of the box. */
const page = (w: number, h: number, bg: string, svg: string): string =>
  `<!doctype html><html><body style="margin:0;width:${w}px;height:${h}px;background:${bg};display:flex;align-items:center;justify-content:center;overflow:hidden">${svg}</body></html>`;

/** Night with the first board's soft light (the TV tile and the Night lockup in store art). */
const LIGHT = `radial-gradient(120% 90% at 30% 20%, #221D18, ${NIGHT})`;

type Job = [path: string, w: number, h: number, html: string, transparent?: boolean];
const jobs: Job[] = [];
const square1024 = (f: string, edit = (s: string) => s): string =>
  page(1024, 1024, 'transparent', svgOf(f, 1024, 1024, edit));
const scaled = (f: string, size: number, k: number, edit = (s: string) => s): string =>
  page(size, size, 'transparent', svgOf(f, Math.round(size * k), Math.round(size * k), edit));

// iOS: the dark icon (also the default), the light one and the tinted one (one colour at .82).
jobs.push(['apps/native/assets/icon.png', 1024, 1024, square1024('icon', square)]);
jobs.push(['apps/native/assets/icon-light.png', 1024, 1024, square1024('icon-light', square)]);
jobs.push(['apps/native/assets/icon-tinted.png', 1024, 1024, scaled('mono-white', 1024, 0.82), true]);
// Android adaptive: the foreground (the small master in its safe circle), the Night tile behind it, the monochrome mark
// at .74.
jobs.push(['apps/native/assets/adaptive-icon.png', 1024, 1024, square1024('adaptive'), true]);
jobs.push([
  'apps/native/assets/adaptive-background.png',
  1024,
  1024,
  square1024('icon', (s) => square(s).replace(/<g transform[\s\S]*<\/g>\s*(?=<\/svg>)/, '')),
]);
jobs.push(['apps/native/assets/adaptive-monochrome.png', 1024, 1024, scaled('mono-white', 1024, 0.74 * 0.66), true]);
// Splash: iOS the Paper lockup (on Night, drawn by the splash screen); Android 12+ the mark alone inside its circle.
const splash = lockup(300, 'brush-still');
jobs.push([
  'apps/native/assets/splash.png',
  splash.width,
  300,
  page(splash.width, 300, 'transparent', splash.svg),
  true,
]);
jobs.push(['apps/native/assets/splash-android.png', 1024, 1024, scaled('brush-still', 1024, 0.6, paper), true]);
// Android TV banner: the brush lockup centred on Night with its soft light.
const banner = lockup(96, 'brush-still');
jobs.push(['apps/native/assets/tv_banner.png', 320, 180, page(320, 180, LIGHT, banner.svg)]);
// Apple TV: the icon's three layers drawn as one (back, middle, front) and the Top Shelf (the lockup on the TV tile).
const tvosIcon = (w: number, h: number): string =>
  page(
    w,
    h,
    NIGHT,
    `<div style="position:relative;width:${w}px;height:${h}px">${['tvos-back', 'tvos-middle', 'tvos-front']
      .map((f) => `<div style="position:absolute;inset:0">${svgOf(f, w, h)}</div>`)
      .join('')}</div>`,
  );
for (const [name, w, h] of [
  ['icon', 1280, 768],
  ['iconSmall', 400, 240],
  ['iconSmall2x', 800, 480],
] as const)
  jobs.push([`apps/native/assets/tvos/${name}.png`, w, h, tvosIcon(w, h)]);
for (const [name, w, h] of [
  ['topShelf', 1920, 720],
  ['topShelf2x', 3840, 1440],
  ['topShelfWide', 2320, 720],
  ['topShelfWide2x', 4640, 1440],
] as const) {
  const l = lockup(Math.round(h * 0.4), 'brush-still');
  jobs.push([`apps/native/assets/tvos/${name}.png`, w, h, page(w, h, LIGHT, l.svg)]);
}
// The web builds: the square icon at each manifest's size; webOS's splash the lockup on Night.
for (const [t, size] of [
  ['web', 180],
  ['desktop', 180],
  ['tizen', 512],
  ['vidaa', 512],
  ['webos', 80],
] as const)
  jobs.push([
    `apps/web/targets/${t}/icon.png`,
    size,
    size,
    page(size, size, 'transparent', svgOf('icon', size, size, square)),
  ]);
jobs.push([
  'apps/web/targets/webos/largeIcon.png',
  130,
  130,
  page(130, 130, 'transparent', svgOf('icon', 130, 130, square)),
]);
const tvSplash = lockup(240, 'brush-still');
jobs.push(['apps/web/targets/webos/splash.png', 1920, 1080, page(1920, 1080, NIGHT, tvSplash.svg)]);

// Playwright is CommonJS: Node's ESM loader finds none of its named exports.
const { chromium } = createRequire(import.meta.url)('@playwright/test') as typeof import('@playwright/test');
const browser = await chromium.launch();
const tab = await browser.newPage();
for (const [path, w, h, html, transparent] of jobs) {
  await tab.setViewportSize({ width: w, height: h });
  await tab.setContent(html);
  const out = new URL(path, root).pathname;
  mkdirSync(dirname(out), { recursive: true });
  await tab.screenshot({ path: out, omitBackground: !!transparent, clip: { x: 0, y: 0, width: w, height: h } });
}
await browser.close();
console.log(`${jobs.length} images written`);
