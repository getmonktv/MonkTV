// Writes every build's app icons, banners and splash images from the mark's masters (docs/design/mark/*.svg,
// docs/design.md › App icon and assets), drawn by headless Chromium so each file is the master as it is. Run after a
// master changes: node scripts/icons.ts
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import zlib from 'node:zlib';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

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
const svgOf = (f: string, w: number, h: number, edit = (s: string) => s): string => sized(edit(mark(f)), w, h);

const r = (n: number): number => Math.round(n * 1000) / 1000;
/** A master's drawing fitted by its viewBox into the box at (x, y), `w` wide (its height follows): a plain group, no
 *  nested <svg>, so the brand kit's files open in any editor. */
function place(f: string, x: number, y: number, w: number, edit = (s: string) => s): string {
  const m = inner(f);
  const [bx, by, bw] = m.box.split(' ').map(Number) as [number, number, number];
  const k = w / bw;
  const body = edit(m.body.replace(/\s*<title>[\s\S]*?<\/title>/, '').trim());
  return `<g transform="translate(${r(x - bx * k)} ${r(y - by * k)}) scale(${r(k)})">${body}</g>`;
}
/** The lockup (The mark): the brush Still mark 1.83 em tall, 0.3 em before the wordmark, centred on it; its height is
 *  the mark's. Stacked (the board never drew it): the word 0.3 em under the mark, both centred. Night: Paper ink. */
function lockup(height: number, night = true, stacked = false): { svg: string; width: number; height: number } {
  const em = height / 1.83;
  const [, , bw, bh] = inner('wordmark').box.split(' ').map(Number) as [number, number, number, number];
  const ww = (bw * em) / 100;
  const wh = (bh * em) / 100;
  const ink = night ? paper : (s: string): string => s;
  const w = stacked ? Math.round(Math.max(height, ww)) : Math.round(height + 0.3 * em + ww);
  const h = stacked ? Math.round(height + 0.3 * em + wh) : height;
  const body = stacked
    ? place('brush-still', (w - height) / 2, 0, height, ink) +
      place(night ? 'wordmark-night' : 'wordmark', (w - ww) / 2, height + 0.3 * em, ww)
    : place('brush-still', 0, 0, height, ink) +
      place(night ? 'wordmark-night' : 'wordmark', height + 0.3 * em, (height - wh) / 2, ww);
  return { svg: svgDoc(w, h, body), width: w, height: h };
}
/** A standalone SVG of `w` × `h` units. */
const svgDoc = (w: number, h: number, body: string, title = ''): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n${title ? `<title>${title}</title>\n` : ''}${body}\n</svg>\n`;
/** An SVG document resized to `w` × `h` px. */
const sized = (svg: string, w: number, h: number): string =>
  svg.replace(/<svg([^>]*?) width="[^"]+" height="[^"]+"/, `<svg$1 width="${w}" height="${h}"`);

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

// iOS: the board's dark icon for Any appearance (the App Store's) and Dark, the tinted one (one colour at .82).
jobs.push(['apps/native/assets/icon.png', 1024, 1024, square1024('icon', square)]);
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
const splash = lockup(300);
jobs.push([
  'apps/native/assets/splash.png',
  splash.width,
  300,
  page(splash.width, 300, 'transparent', splash.svg),
  true,
]);
jobs.push(['apps/native/assets/splash-android.png', 1024, 1024, scaled('brush-still', 1024, 0.6, paper), true]);
// Android TV banner: the brush lockup centred on Night with its soft light.
const banner = lockup(96);
jobs.push(['apps/native/assets/tv_banner.png', 320, 180, page(320, 180, LIGHT, banner.svg)]);
// Apple TV: the icon's three layers, which tvOS moves apart under the focus (back: Night; middle: the ensō; front: the
// lids and the Play), and the Top Shelf (the lockup on the TV tile).
for (const [name, w, h] of [
  ['icon', 1280, 768],
  ['iconSmall', 400, 240],
  ['iconSmall2x', 800, 480],
] as const)
  for (const layer of ['back', 'middle', 'front'] as const)
    jobs.push([
      `apps/native/assets/tvos/${name}-${layer}.png`,
      w,
      h,
      page(w, h, layer === 'back' ? NIGHT : 'transparent', svgOf(`tvos-${layer}`, w, h)),
      layer !== 'back',
    ]);
for (const [name, w, h] of [
  ['topShelf', 1920, 720],
  ['topShelf2x', 3840, 1440],
  ['topShelfWide', 2320, 720],
  ['topShelfWide2x', 4640, 1440],
] as const) {
  const l = lockup(Math.round(h * 0.4));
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
// The web app's manifest (apps/web/targets/web/manifest.webmanifest): the square icon, and the maskable one (the
// adaptive foreground on the icon's tile).
jobs.push([
  'apps/web/targets/web/icon-512.png',
  512,
  512,
  page(512, 512, 'transparent', svgOf('icon', 512, 512, square)),
]);
const tile = svgOf('icon', 512, 512, (s) => square(s).replace(/<g transform[\s\S]*<\/g>\s*(?=<\/svg>)/, ''));
jobs.push([
  'apps/web/targets/web/maskable-512.png',
  512,
  512,
  page(
    512,
    512,
    'transparent',
    `<div style="position:relative;width:512px;height:512px"><div style="position:absolute;inset:0">${tile}</div><div style="position:absolute;inset:0">${svgOf('adaptive', 512, 512)}</div></div>`,
  ),
]);
const tvSplash = lockup(240);
jobs.push(['apps/web/targets/webos/splash.png', 1920, 1080, page(1920, 1080, NIGHT, tvSplash.svg)]);

// The favicons (web and desktop): the carved tile as it is.
for (const t of ['web', 'desktop']) writeFileSync(new URL(`apps/web/targets/${t}/favicon.svg`, root), mark('carved'));

// The brand kit (docs/design/brand/): standalone SVGs with no filter, no nested <svg> and no font, composed from the
// masters, PNGs beside them, and the README that lists them. Generated: edit the masters, never these files.
const SEAL = '#E0432A';
const brand = 'docs/design/brand/';
type Kit = { file: string; use: string; w: number; h: number; png: number[]; svg: string };
const kit: Kit[] = [];
function add(file: string, use: string, w: number, h: number, body: string, png = [512, 1024]): void {
  kit.push({ file, use, w, h, png, svg: svgDoc(w, h, body, `MonkTV: ${use}`) });
}
const MOODS = [
  ['still', 'brush-still', 'Still: lids closed, the Play inked (the logo)'],
  ['awake', 'brush-awake', 'Awake: eyes open, the Play inked'],
  ['one-eye-open', 'brush-one-eye-open', 'One eye open: the Play in Stone'],
  ['drawing', 'brush-drawing-pose', 'Drawing (still frame): the ensō 7/8 drawn, lids, no Play'],
] as const;
for (const [mood, f, what] of MOODS) {
  add(`mark-${mood}-day.svg`, `the mark, ${what}; Ink, for Paper or light grounds`, 200, 200, place(f, 0, 0, 200));
  add(
    `mark-${mood}-night.svg`,
    `the mark, ${what}; Paper ink, for Night or dark grounds`,
    200,
    200,
    place(f, 0, 0, 200, paper),
  );
}
add(
  'mark-small-day.svg',
  'the mark at its small cut (29-48 px), Still; Ink, for Paper grounds',
  200,
  200,
  place('small-still', 0, 0, 200),
  [48, 96],
);
add(
  'mark-small-night.svg',
  'the mark at its small cut (29-48 px), Still; Paper ink, for Night grounds',
  200,
  200,
  place('small-still', 0, 0, 200, paper),
  [48, 96],
);
add('wordmark-day.svg', 'the wordmark alone; Ink "Monk", for Paper grounds', 744, 188, place('wordmark', 0, 0, 744));
add(
  'wordmark-night.svg',
  'the wordmark alone; Paper "Monk", for Night grounds',
  744,
  188,
  place('wordmark-night', 0, 0, 744),
);
for (const [stacked, name] of [
  [false, 'lockup'],
  [true, 'lockup-stacked'],
] as const)
  for (const night of [false, true]) {
    const l = lockup(366, night, stacked);
    add(
      `${name}-${night ? 'night' : 'day'}.svg`,
      `the ${stacked ? 'stacked ' : ''}lockup (brush mark, Still, and the wordmark); ${night ? 'Paper ink, for Night' : 'Ink, for Paper'} grounds`,
      l.width,
      l.height,
      l.svg.replace(/^[\s\S]*?<svg[^>]*>\s*|\s*<\/svg>\s*$/g, ''),
    );
  }
for (const [file, f, use] of [
  [
    'icon-dark.svg',
    'icon',
    'the app icon: Night tile with its soft light, Paper monk, Seal Play (rounded for previews)',
  ],
  ['icon-light.svg', 'icon-light', 'the light app icon: Paper tile, Ink monk, Seal Play (store art)'],
  ['icon-mono-black.svg', 'mono', 'the mark in one colour, black (tinted and monochrome icons, print)'],
  ['icon-mono-white.svg', 'mono-white', 'the mark in one colour, white (tinted icons, dark print)'],
  ['icon-seal.svg', 'mono-seal', 'the mark on Seal: Paper ink, Ink Play (the vermilion card)'],
] as const)
  add(file, use, 200, 200, place(f, 0, 0, 200));
// The TV tile (16:9) and the 3:1 banner: Night with the board's soft light, or Paper; the lockup centred, the banner's
// beside a large faint monk running off its right edge (the board's banner).
const soft = (w: number, h: number): string =>
  `<defs><radialGradient id="light" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(${w * 0.3} ${h * 0.2}) scale(${w * 1.2} ${h * 0.9})"><stop offset="0" stop-color="#221D18"/><stop offset="1" stop-color="${NIGHT}"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#light)"/>`;
{
  const l = lockup(432);
  add(
    'tv-tile.svg',
    'the 16:9 TV tile: the Paper lockup centred on Night with its soft light (Android TV banner, Apple TV Top Shelf)',
    1920,
    1080,
    soft(1920, 1080) +
      `<g transform="translate(${r((1920 - l.width) / 2)} ${r((1080 - l.height) / 2)})">${l.svg.replace(/^[\s\S]*?<svg[^>]*>\s*|\s*<\/svg>\s*$/g, '')}</g>`,
    [1280, 1920],
  );
}
for (const night of [false, true]) {
  const l = lockup(250, night);
  const ink = night ? paper : (s: string): string => s;
  const ground = night ? soft(1500, 500) : `<rect width="1500" height="500" fill="${PAPER}"/>`;
  add(
    `banner-${night ? 'night' : 'day'}.svg`,
    `the 3:1 banner: the lockup on ${night ? 'Night with its soft light' : 'Paper'}, a large faint monk off its right edge (headers, store and social art)`,
    1500,
    500,
    ground +
      `<g opacity="${night ? 0.07 : 0.08}">${place('brush-still', 1020, -60, 620, ink)}</g><g transform="translate(120 125)">${l.svg.replace(/^[\s\S]*?<svg[^>]*>\s*|\s*<\/svg>\s*$/g, '')}</g>`,
    [1500, 3000],
  );
}
add('seal.svg', "the Play seal alone: the brush mark's Seal triangle", 200, 200, place('seal', 0, 0, 200));
mkdirSync(new URL(brand, root), { recursive: true });
for (const k of kit) {
  writeFileSync(new URL(brand + k.file, root), k.svg);
  for (const w of k.png) {
    const h = Math.round((w * k.h) / k.w);
    jobs.push([
      `${brand}${k.file.replace('.svg', `-${w}.png`)}`,
      w,
      h,
      page(w, h, 'transparent', sized(k.svg, w, h)),
      true,
    ]);
  }
}
writeFileSync(
  new URL(`${brand}README.md`, root),
  `# Brand kit

Generated by \`node scripts/icons.ts\` from the mark's masters in [\`docs/design/mark/\`](../mark) (the brush masters
\`brush-*.svg\`, their small cut \`small-still.svg\`, the icon tiles and the wordmark): do not edit these files, edit the
masters and run the script again. Every SVG stands alone: no filter, no nested \`<svg>\`, no font (the wordmark is
outlined). PNGs are named by width in px and have transparent corners and grounds unless the file draws one.
Rules: [\`docs/design.md\`](../../design.md) › The mark.

Colours: Ink \`${INK}\` (the mark on Paper), Paper \`${PAPER}\` (the mark on Night), Night \`${NIGHT}\` (dark grounds),
Seal \`${SEAL}\` (the Play and the TV box, on both grounds), Stone \`#7A7166\` (the Play with one eye open).
Never recolour, outline, shadow or rotate the mark; below 29 px use the small cut, below 20 px font size the mark alone.

| File | Use | Size (units) | PNGs (px wide) |
| ---- | --- | ------------ | -------------- |
${kit.map((k) => `| \`${k.file}\` | ${k.use[0]!.toUpperCase()}${k.use.slice(1)} | ${k.w} × ${k.h} | ${k.png.join(', ')} |`).join('\n')}
`,
);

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
// The grain (docs/design.md › Texture): one tile per density, the noise 1 device px at each, at the layer's .45. One
// colour in a few alphas, so a palette PNG: a screenshot's RGBA would be 9 times larger.
for (const [suffix, size] of [
  ['', 240],
  ['@2x', 480],
  ['@3x', 720],
] as const) {
  await tab.setViewportSize({ width: size, height: size });
  await tab.setContent(
    `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" style="display:block"><filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .35  0 0 0 0 .29  0 0 0 0 .2  0 0 0 .09 0"/></filter><rect width="100%" height="100%" filter="url(#g)" opacity=".45"/></svg></body>`,
  );
  const shot = await tab.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  const alphas = await tab.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    return Array.from({ length: d.length / 4 }, (_, i) => d[i * 4 + 3]!);
  }, shot.toString('base64'));
  writeFileSync(new URL(`packages/app/src/ui/grain${suffix}.png`, root), palettePng(size, alphas, [89, 74, 51]));
}
await browser.close();
// The README in the repo's format (its table aligned), as `pnpm check` wants it.
execFileSync(new URL('node_modules/.bin/oxfmt', root).pathname, [new URL(`${brand}README.md`, root).pathname]);
console.log(`${jobs.length + 3} images written`);

/** An indexed PNG of `size` × `size` px in one colour, each pixel's index its alpha. */
function palettePng(size: number, alphas: number[], rgb: [number, number, number]): Buffer {
  const top = alphas.reduce((a, b) => Math.max(a, b), 0);
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 3, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size + 1));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) rows[y * (size + 1) + 1 + x] = alphas[y * size + x]!;
  const levels = Array.from({ length: top + 1 }, (_, a) => a);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('PLTE', Buffer.from(levels.flatMap(() => rgb))),
    chunk('tRNS', Buffer.from(levels)),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
