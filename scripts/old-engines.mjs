#!/usr/bin/env node
// The webOS build in the TVs' own old Chromium (38: webOS 3, 53: webOS 4, 68: webOS 5 and Tizen 2019-2020), driven with
// the remote's keys over the DevTools protocol, offline against the IPTV mock. Each version is a Linux x64 snapshot
// (cached in test-results/old-engines/chromium) run under Xvfb in a linux/amd64 Docker container; TMDB and its images
// come from a local HTTPS front (the mock's catalog and flat art), every other host fails to resolve.
//   node scripts/old-engines.mjs <38|53|68> [outDir] [tour…]   tours: TOURS below (all by default); also
//   `js:<expression>` (prints the page's answer) and `sleep:<ms>`. MONKTV_OLD_SIZE=1280x720: a TV that runs apps at 720p.
// Screenshots: <outDir>/<version>-<tour>-<n>.png (default test-results/old-engines). Look at them.
// MONKTV_OLD_DIST=<dir> uses a webOS build made elsewhere; otherwise one is built with the mock's TMDB key.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { extname, join } from 'node:path';
import { startMock } from '../tests/iptv-mock/server.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const [version = '38', outArg, ...tourArgs] = process.argv.slice(2);
const OUT = outArg || join(ROOT, 'test-results/old-engines');
const CACHE = join(ROOT, 'test-results/old-engines/chromium');
// Snapshot positions of each milestone's branch point (chromiumdash): 38.0.2125.0, 53.0.2785.0, 68.0.3440.0.
const SNAPSHOT = { 38: '290033', 53: '403380', 68: '561732' }[version];
const FULL = { 38: '38.0.2125.122', 53: '53.0.2785.34', 68: '68.0.3440.106' }[version];
if (!SNAPSHOT) throw new Error('version: 38, 53 or 68');
const UA = `Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${FULL} Safari/537.36 WebAppManager`;
const IMAGE = 'monktv-oldchrome';
const [W, H] = (process.env.MONKTV_OLD_SIZE || '1920x1080').split('x');
const DOCKERFILE = `FROM --platform=linux/amd64 ubuntu:16.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends xvfb socat \\
  libgtk2.0-0 libgtk-3-0 libgconf-2-4 libnss3 libxss1 libasound2 libxtst6 libcap2 libudev1 libpci3 libexif12 \\
  fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/* \\
  && ln -s /lib/x86_64-linux-gnu/libudev.so.1 /lib/x86_64-linux-gnu/libudev.so.0
`;
const sh = (cmd, args, o = {}) => String(execFileSync(cmd, args, { stdio: ['pipe', 'pipe', 'inherit'], ...o }) ?? '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- The browser and the page ---
function chromium() {
  const dir = join(CACHE, SNAPSHOT);
  if (!existsSync(join(dir, 'chrome-linux/chrome'))) {
    mkdirSync(dir, { recursive: true });
    const url = `https://www.googleapis.com/download/storage/v1/b/chromium-browser-snapshots/o/Linux_x64%2F${SNAPSHOT}%2Fchrome-linux.zip?alt=media`;
    sh('curl', ['-sfL', '-o', join(dir, 'c.zip'), url]);
    sh('unzip', ['-q', '-o', join(dir, 'c.zip'), '-d', dir]);
  }
  if (!sh('docker', ['images', '-q', IMAGE]).trim())
    sh('docker', ['build', '--load', '-q', '-t', IMAGE, '-'], { input: DOCKERFILE });
  return dir;
}

function build() {
  if (process.env.MONKTV_OLD_DIST) return process.env.MONKTV_OLD_DIST;
  const dist = join(ROOT, 'test-results/old-engines/dist');
  sh('pnpm', ['exec', 'vite', 'build', '--mode', 'webos', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: join(ROOT, 'apps/web'),
    env: { ...process.env, MONKTV_TMDB_KEY: 'tmdb-test-key' },
    stdio: 'inherit',
  });
  return dist;
}

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const listen = (srv) => new Promise((r) => srv.listen(0, () => r(srv.address().port)));
const statics = (dir) =>
  listen(
    createServer((req, res) => {
      const p = join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!p.startsWith(dir) || !existsSync(p)) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
      createReadStream(p).pipe(res);
    }),
  );
const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 360;
const art = (u) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" fill="hsl(${hue(u)},30%,30%)"/><circle cx="300" cy="380" r="150" fill="hsl(${(hue(u) + 60) % 360},35%,42%)"/></svg>`;
/** TMDB's API from the mock, its images as flat art (logos 404, so names show). */
function front(mockUrl) {
  const dir = join(ROOT, 'test-results/old-engines');
  mkdirSync(dir, { recursive: true });
  const key = join(dir, 'key.pem'),
    cert = join(dir, 'cert.pem');
  if (!existsSync(cert))
    sh(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '365',
        '-subj',
        '/CN=front',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore' },
    );
  return listen(
    createHttps({ key: readFileSync(key), cert: readFileSync(cert) }, async (req, res) => {
      const host = String(req.headers.host).split(':')[0];
      if (host === 'api.themoviedb.org') {
        const r = await fetch(`${mockUrl}/tmdb${req.url}`).catch(() => undefined);
        if (!r) return res.writeHead(502).end();
        res.writeHead(r.status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        return res.end(Buffer.from(await r.arrayBuffer()));
      }
      if (/\.png($|\?)/.test(req.url) || /\/logo\//.test(req.url)) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*' });
      res.end(art(host + req.url));
    }),
  );
}

async function browser(dir, frontPort) {
  const name = `monktv-old-${version}-${process.pid}`;
  const hosts = ['api.themoviedb.org', 'image.tmdb.org', 'images.metahub.space'];
  const run = [
    'H=$(getent hosts host.docker.internal | cut -d" " -f1)',
    `Xvfb :1 -screen 0 ${W}x${H}x24 -nolisten tcp & sleep 1`,
    'socat TCP-LISTEN:9223,fork,reuseaddr TCP:127.0.0.1:9222 &',
    `DISPLAY=:1 /c/chrome-linux/chrome --no-sandbox --test-type --disable-gpu --no-first-run --kiosk --window-size=${W},${H} --user-data-dir=/tmp/p --remote-debugging-port=9222 --ignore-certificate-errors --autoplay-policy=no-user-gesture-required --user-agent="${UA}" --host-resolver-rules="${hosts.map((h) => `MAP ${h} $H:${frontPort}`).join(', ')}, MAP * ~NOTFOUND, EXCLUDE host.docker.internal" about:blank`,
  ].join('\n');
  sh('docker', [
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    '-p',
    '127.0.0.1::9223',
    '-v',
    `${dir}:/c:ro`,
    IMAGE,
    'sh',
    '-c',
    run,
  ]);
  const port = sh('docker', ['port', name, '9223']).trim().split(':').pop();
  for (let i = 0; i < 120; i++) {
    const pages = await fetch(`http://127.0.0.1:${port}/json`).then(
      (r) => r.json(),
      () => [],
    );
    const p = pages.find((x) => x.type === 'page');
    if (p) return { name, ws: p.webSocketDebuggerUrl.replace(/ws:\/\/[^/]+/, `ws://127.0.0.1:${port}`) };
    await sleep(500);
  }
  throw new Error('the browser did not start');
}

class Page {
  constructor(ws) {
    this.ws = new WebSocket(ws);
    this.id = 0;
    this.wait = new Map();
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      const w = this.wait.get(d.id);
      if (w) {
        this.wait.delete(d.id);
        if (d.error) w[1](new Error(d.error.message));
        else w[0](d.result);
      }
      if (d.method === 'Runtime.consoleAPICalled' || d.method === 'Console.messageAdded') this.log(d.params);
      if (d.method === 'Runtime.exceptionThrown')
        console.log(
          '  page error:',
          d.params.exceptionDetails?.exception?.description ?? d.params.exceptionDetails?.text,
        );
    };
    this.open = new Promise((r) => (this.ws.onopen = r));
  }
  log(p) {
    const m = p.message ?? p;
    const text = m.text ?? (m.args || []).map((a) => a.value ?? a.description).join(' ');
    if ((m.level ?? p.type) !== 'error' || /referrer policy|Failed to load resource/.test(text)) return;
    const at = (m.stackTrace?.callFrames ?? m.stackTrace ?? []).slice(0, 4);
    console.log(
      '  console:',
      text.slice(0, 300),
      at.map((f) => `${f.functionName}@${f.url.split('/').pop()}:${f.lineNumber}`).join(' < '),
    );
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, fail) => this.wait.set(id, [ok, fail]));
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: version !== '38',
    });
    if (r.wasThrown || r.exceptionDetails) throw new Error(JSON.stringify(r.result ?? r.exceptionDetails));
    return r.result.value;
  }
  async goto(url) {
    await this.send('Page.navigate', { url });
    await sleep(1500);
  }
  /** A remote key: keyCode only (webOS 3 has no KeyboardEvent.key). */
  async key(code, times = 1, gap = 250) {
    for (let i = 0; i < times; i++) {
      for (const type of ['rawKeyDown', 'keyUp'])
        await this.send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
      await sleep(gap);
    }
  }
  async shot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(file, Buffer.from(r.data, 'base64'));
    console.log('  shot', file);
  }
  /** The pointer over the middle of the element with this test id (the Magic Remote's pointer). */
  async hover(id, types = ['mouseMoved']) {
    await this.until(`!!document.querySelector('[data-testid="${id}"]')`, 30_000);
    const [x, y] = await this.eval(
      `(function(){var b=document.querySelector('[data-testid="${id}"]').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()`,
    );
    // The pointer shows first (a shake or a move), then comes over the control.
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await sleep(100);
    for (const type of types)
      await this.send('Input.dispatchMouseEvent', {
        type,
        x: Math.round(x),
        y: Math.round(y),
        button: 'left',
        clickCount: 1,
      });
    await sleep(800);
  }
  /** A click there. */
  tap(id) {
    return this.hover(id, ['mouseMoved', 'mousePressed', 'mouseReleased']);
  }
  /** Types `value` into the text field with this test id, as the TV's keyboard does (Chromium 38 keeps `value` on the
   *  element, not its prototype). */
  async fill(id, value) {
    await this.eval(
      `(function(){var e=document.querySelector('[data-testid="${id}"]');e.focus();var v=${JSON.stringify(value)},d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');if(d)d.set.call(e,v);else e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))})()`,
    );
  }
  /** Polls until `expr` is truthy (old engines lack awaitPromise). */
  async until(expr, ms = 60_000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300))
      if (await this.eval(expr).catch(() => false)) return;
    throw new Error(`timed out: ${expr}`);
  }
}

// --- Seeding and tours ---
const K = { left: 37, up: 38, right: 39, down: 40, ok: 13, back: 461 };
/** Writes the app's kv before its first start (as apps/web/tests/e2e/helpers.ts putKv), ES5 for the old engines. */
const putKv = (k, v) =>
  `(function(){var o=indexedDB.open('monktv',1);o.onupgradeneeded=function(){['kv','secrets'].forEach(function(s){if(!o.result.objectStoreNames.contains(s))o.result.createObjectStore(s)})};o.onsuccess=function(){var t=o.result.transaction('kv','readwrite');t.objectStore('kv').put(${JSON.stringify(JSON.stringify(v))},${JSON.stringify(k)});t.oncomplete=function(){o.result.close();window.__kv=(window.__kv||0)+1}}})()`;
const focused = `(function(){var r=document.querySelector('[data-testid=ring]');var e=r&&r.parentElement;while(e&&!e.getAttribute('data-testid'))e=e.parentElement;return e?e.getAttribute('data-testid'):null})()`;
/** Where the focused element sits against the window: off screen is the reported bug. */
const ringBox = `(function(){var r=document.querySelector('[data-testid=ring]');if(!r)return null;var b=r.getBoundingClientRect();return [Math.round(b.top),Math.round(b.bottom),innerHeight].join(',')})()`;

/** Each tour: where it starts (a section, or a title page from Home's first row) and the keys pressed, a screenshot
 *  after each. */
const TOURS = {
  home: ['home', 'down*5', 'up*5'],
  title: ['title', 'right*3', 'down*6', 'up*6'],
  sources: ['title', 'right', 'ok', 'down*2', 'back'],
  browse: ['movies', 'down*7', 'right*12', 'up*7'],
  grid: ['movies', 'down', 'right*25', 'ok', 'down*5'],
  search: ['search', 'down*6'],
  library: ['library', 'down*3', 'right*3'],
  tv: ['tv', 'right', 'down*12', 'right', 'down*3', 'left*2'],
  // A channel full screen (the snapshots have no H.264: the player says it cannot play), its HUD and the list over it.
  player: ['tv', 'right', 'down*2', 'ok', 'ok', 'left', 'down*3', 'back', 'back'],
  // The pointer over a card (it only rests there) or a row (it takes the focus, nothing scrolls), then the arrows.
  pointerHome: ['home', 'down*4', 'hover:card-home-services-2', 'down*2', 'up*4'],
  pointerSettings: ['settings', 'down*4', 'right', 'down*8', 'hover:settings-tab-home', 'down*2', 'right', 'down*3'],
  settings: ['settings', 'down*3', 'right', 'down*12', 'left', 'down*3', 'right', 'down*12'],
};

async function tour(page, name, base) {
  let n = 0;
  const step = async (what) => {
    await sleep(900);
    const f = await page.eval(focused);
    const box = await page.eval(ringBox);
    const [top, bottom, h] = (box || '0,0,1').split(',').map(Number);
    const off = box && (top < 0 || bottom > h) ? '  OFF SCREEN' : '';
    console.log(`  ${what}: ${f} ${box ?? 'no ring'}${off}`);
    await page.shot(join(OUT, `${version}-${name}-${++n}.png`));
  };
  const [start, ...keys] = TOURS[name];
  await page.goto(base);
  await page.until(`!!document.querySelector('[data-testid=home-play]')`);
  await sleep(1500);
  if (start === 'title') {
    await page.key(K.down);
    await sleep(600);
    await page.key(K.ok);
    await sleep(2500);
  } else if (start !== 'home') {
    // The menu by Left, then Up or Down to the section, as a remote does.
    for (let i = 0; i < 4 && !/^menu-/.test((await page.eval(focused)) || ''); i++) await page.key(K.left);
    const order = ['search', 'home', 'movies', 'series', 'tv', 'library', 'settings'];
    for (let i = 0; i < 8; i++) {
      const at = order.indexOf(((await page.eval(focused)) || '').replace('menu-', ''));
      if (at === order.indexOf(start) || at < 0) break;
      await page.key(at < order.indexOf(start) ? K.down : K.up);
    }
    await page.key(K.ok);
    await sleep(1500);
  }
  await step(start);
  for (const k of keys) {
    // The Magic Remote's pointer: over a control, or a click on it.
    const [how, id] = k.split(':');
    if (id) {
      await page[how === 'click' ? 'tap' : 'hover'](id);
      await step(k);
      continue;
    }
    const [key, times = '1'] = k.split('*');
    for (let i = 0; i < Number(times); i++) {
      await page.key(K[key], 1, 0);
      await step(`${key} ${i + 1}`);
    }
  }
}

/** Adds the mock panel as a user does: Settings › Add a source › Paste any link; waits for its first sync. */
async function addSource(page, base, mockUrl) {
  await page.goto(base);
  await page.until(`!!document.querySelector('[data-testid=home-play]')`);
  await page.tap('menu-settings');
  await page.tap('settings-add');
  await page.tap('add-kind-link');
  await page.fill(
    'add-url',
    `${mockUrl}/get.php?username=u1&password=${encodeURIComponent('p@ss/1')}&type=m3u_plus&output=ts`,
  );
  await page.tap('add-go');
  await page.until(`!document.querySelector('[data-testid=settings-form]')`);
  await sleep(8000);
}

const mock = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 });
const mockLocal = mock.url.replace(/\/\/[^:/]+/, '//127.0.0.1');
const mockDocker = mock.url.replace(/\/\/[^:/]+/, '//host.docker.internal');
const dist = build();
const webPort = await statics(dist);
const frontPort = await front(mockLocal);
const b = await browser(chromium(), frontPort);
mkdirSync(OUT, { recursive: true });
const base = `http://host.docker.internal:${webPort}/index.html`;
try {
  const page = new Page(b.ws);
  await page.open;
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  // Chromium 38 reports console messages through the old Console domain.
  await page.send('Console.enable').catch(() => undefined);
  await page.goto(`http://host.docker.internal:${webPort}/icon.png`);
  await page.eval(putKv('app:profiles', { list: [{ id: 'main', name: '', color: 0 }], current: 'main' }));
  await page.eval(
    putKv('app:settings', { hints: ['home-hold', 'tv-hold', 'player-gestures', 'order-hold', 'live-keys'] }),
  );
  await page.until('window.__kv===2');
  const tours = tourArgs.length ? tourArgs : Object.keys(TOURS);
  if (tours.some((t) => t === 'tv' || t === 'sources' || t === 'player')) await addSource(page, base, mockDocker);
  for (const t of tours) {
    if (t.startsWith('sleep:')) {
      await sleep(Number(t.slice(6)));
      continue;
    }
    if (t.startsWith('js:')) {
      console.log(' ', JSON.stringify(await page.eval(t.slice(3)).catch((e) => e.message)));
      continue;
    }
    console.log(`${version}: ${t}`);
    await tour(page, t, base).catch((e) => console.log(`  ${t} failed: ${e.message}`));
  }
} finally {
  execFileSync('docker', ['rm', '-f', b.name], { stdio: 'ignore' });
  await mock.close();
  process.exit(0);
}
