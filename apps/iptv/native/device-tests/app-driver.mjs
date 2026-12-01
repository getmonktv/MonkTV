// Test only. Drives the real app (../entry.app-test.tsx) as driver.mjs drives the player alone: see there. Its own copy of the
// wire. Original: drives ../entry.player-test.tsx (port 8097: commands and events) and records every media request on the wire (port 8096,
// in front of the IPTV mock) on one clock. FILM=<a big MKV> for the film tests, HTTPS_FILM and BAD_TLS for the https ones.
// node device-tests/driver.mjs [test...]; device-tests/run.sh builds and starts the app.
import { createReadStream, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { startMock } from '../../../../tests/iptv-mock/server.mjs';

const only = process.argv.slice(2);
const m = await startMock({ port: 4400, port2: 4401, httpsPort: 0, scale: 'small' });
const T0 = performance.now(), now = () => Math.round(performance.now() - T0), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let reqs = [], evs = [], open = 0, max = 0, refused = 0, sent = 0, limit = 0, next;
const queue = [], listeners = new Set();
const FILM = process.env.FILM, filmSize = FILM ? statSync(FILM).size : 0;

createServer((q, r) => {                                        // the wire
  const x = { url: q.url.replace(/^\/x\/[^/]+/, '').replace(/\/u1\/[^/]+\//, '/…/'), a: now(), range: q.headers.range, ua: q.headers['user-agent'], ref: q.headers.referer, auth: q.headers.authorization, extra: q.headers['x-test'] };
  reqs.push(x);
  if (limit && open >= limit) { refused++; x.status = 458; x.b = now(); r.writeHead(458); r.end(); return; }
  open++; max = Math.max(max, open);
  let up;
  r.on('close', () => { x.b = now(); x.how = r.writableFinished ? 'done' : 'CUT'; open--; up?.destroy(); });
  if (q.url === '/film.mkv') {                                  // as fast as the player takes it
    const a = Number(/bytes=(\d+)/.exec(q.headers.range ?? '')?.[1] ?? 0);
    x.status = 206;
    r.writeHead(206, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': filmSize - a, 'content-range': `bytes ${a}-${filmSize - 1}/${filmSize}` });
    up = createReadStream(FILM, { start: a }); up.on('data', (d) => { sent += d.length; }); up.on('error', () => r.destroy()); up.pipe(r); return;
  }
  up = request({ host: '127.0.0.1', port: 4400, path: q.url, method: q.method, headers: { ...q.headers, host: 'localhost:8096' } }, (g) => {
    x.status = g.statusCode; r.writeHead(g.statusCode, g.headers); g.pipe(r); g.on('error', () => r.destroy()); g.on('aborted', () => r.destroy());
  });
  up.on('error', () => r.destroy()); up.end();
}).listen(8096, '127.0.0.1');

createServer((q, r) => {                                        // commands and events
  if (q.url === '/next') {
    const send = (c) => { next = undefined; r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(c)); };
    if (queue.length) return send(queue.shift());
    const t = setTimeout(() => send(null), 20_000);
    next = (c) => { clearTimeout(t); send(c); };
    q.on('close', () => clearTimeout(t)); return;
  }
  let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { const e = { t: now(), ...JSON.parse(b || '{}') }; evs.push(e); r.end('ok'); for (const l of [...listeners]) l(e); });
}).listen(8097, '127.0.0.1');
const cmd = (c) => { const t = now(); if (next) next(c); else queue.push(c); return t; };
const event = (type, ms = 10_000) => new Promise((res) => {
  const l = (e) => { if (e.type === type) { listeners.delete(l); clearTimeout(t); res(e); } };
  const t = setTimeout(() => { listeners.delete(l); res(null); }, ms); listeners.add(l);
});
const memory = () => { if (process.env.ANDROID) return 'not measured'; try { const pid = execSync("pgrep -f 'MonkTV.app/MonkTV' | head -1").toString().trim(); return `${Math.round(Number(execSync(`ps -o rss= -p ${pid}`).toString()) / 1024)} MB`; } catch { return '?'; } };
listeners.add((e) => { if (e.type === 'loop-error') console.log(`  error in the app: ${e.data}`); });
const ask = async (c, ms = 60_000) => { const p = event(`done:${c.op}`, ms); cmd(c); return (await p)?.data; };
const status = (want, ms = 20_000) => new Promise((res) => {
  const ok = (e) => e.type === 'state' && want.includes(e.data.status);
  const l = (e) => { if (ok(e)) { listeners.delete(l); clearTimeout(t); res(e); } };
  const t = setTimeout(() => { listeners.delete(l); res(null); }, ms); listeners.add(l);
});
const states = (from = 0) => evs.filter((e) => e.type === 'state' && e.t >= from).map((e) => `${e.data.status}${e.data.error ? `(${e.data.error.code} ${e.data.error.status ?? ''} ${e.data.error.reason ?? ''})` : ''}`).join(' ');
const at = () => evs.filter((e) => e.type === 'time').at(-1)?.data;
// ANDROID=emulator-5580: the same test on the Android emulator (device-tests/android.sh).
const A = process.env.ANDROID, adb = `adb -s ${A}`, quiet = { stdio: 'ignore' };
const shot = (name) => { if (process.env.SHOTS) { try { execSync(A ? `${adb} exec-out screencap -p > ${process.env.SHOTS}/android-${name}.png` : `xcrun simctl io booted screenshot ${process.env.SHOTS}/${name}.png`, quiet); } catch { /* no picture */ } } };
const hide = () => execSync(A ? `${adb} shell input keyevent HOME` : 'xcrun simctl launch booted com.apple.Preferences', quiet);
const show = () => execSync(A ? `${adb} shell am start -n dev.tuo.iptv/.MainActivity` : 'xcrun simctl launch booted dev.tuo.iptv', quiet);
const media = () => reqs.filter((x) => /\/(live|movie|hlsr)\//.test(x.url) || x.url.startsWith('/hlsr'));
const clear = () => { m.reset(); reqs = []; evs = []; open = max = refused = 0; };

console.log('waiting for the app');
if (!(await event('ready', 180_000))) { console.log('the app never came'); process.exit(2); }
await wait(3000); shot('app-start');
const PANEL = process.env.PANEL ?? 'maxcons=1;maxconn=1;scale=small';
const added = await ask({ op: 'add', text: `http://localhost:8096/x/${PANEL}/get.php?username=u1&password=p%40ss%2F1&type=m3u_plus&output=ts` });
console.log('source added:', added, '| requests so far:', reqs.slice(0, 8).map((x) => `${x.status ?? 'none'} ${x.url.split('?')[0]}`).join(', ') || 'none');
if (added !== 'added') { shot('app-add-failed'); process.exit(3); }
for (let i = 0; i < 40; i++) { const s = await ask({ op: 'sections' }); if (Array.isArray(s) && s.every((n) => n > 0)) { console.log('live, films, series:', s.join(', ')); break; } await wait(1000); }
await wait(4000); shot('app-library');

// Every screen once, for the pictures.
for (const id of ['home', 'live', 'guide', 'movies', 'series', 'search', 'settings']) { await ask({ op: 'open', screen: id }); await wait(2500); shot(`ui-${id}`); }
await ask({ op: 'open', screen: 'movies' }); await ask({ op: 'push', screen: 'detail', params: { kind: 'movie', idx: 0 } }); await wait(2500); shot('ui-detail'); console.log('screens:', await ask({ op: 'stack' }));
await ask({ op: 'open', screen: 'live' }); await wait(800); await ask({ op: 'push', screen: 'player', params: { idx: 2 } }); await wait(500);
if (process.env.UI_ONLY) { const q = status(['playing', 'error']); cmd({ op: 'play', i: 2 }); await q; await wait(1500); shot('ui-player-controls'); await wait(6500); shot('ui-player'); await ask({ op: 'stop' }); process.exit(0); }

// The API requests of the app also pass here: only media requests are counted.
let busy = 0, most = 0; clear();
const watch = setInterval(() => { busy = media().filter((x) => x.b === undefined && x.status !== 458).length; most = Math.max(most, busy); }, 2);
const line = (name, extra = '') => { const l = media(); let over = 0; for (let i = 1; i < l.length; i++) if (l.slice(0, i).some((p) => p.status !== 458 && (p.b === undefined || p.b > l[i].a))) over++; console.log(`${name}: ${extra}media requests ${l.length}, overlaps ${over}, still open ${l.filter((x) => x.b === undefined).length}, 458: ${l.filter((x) => x.status === 458).length}`); };

let p = status(['playing', 'error']); cmd({ op: 'play', i: 2 }); console.log(`\nfirst channel: ${(await p)?.data.status}; ${states()}`); await wait(3500); shot('app-live');
for (let i = 1; i <= 3; i++) { const t = now(), n = media().length; p = status(['playing', 'error']); cmd({ op: 'zap' }); const e = await p; const l = media(); console.log(`  zap ${i}: ${e?.data.status} after ${e ? e.t - t : '-'} ms; gap between streams ${l[n] && l[n - 1]?.b ? l[n].a - l[n - 1].b : '-'} ms`); await wait(5000); }
line('three slow zaps');
clear(); for (let i = 0; i < 5; i++) { cmd({ op: 'zap' }); await wait(150); } p = await status(['playing', 'error']); await wait(3000); line('five fast zaps', `${states().slice(-60)}; `);
await ask({ op: 'stop' }); await wait(1000); line('after stop');
clear(); cmd({ op: 'play', i: 5 }); await wait(60); await ask({ op: 'stop' }); await wait(5000); line('stop while opening');
clear(); p = status(['playing', 'error']); cmd({ op: 'play', i: 4 }); await p; await wait(3000); const t0 = now();
hide();
for (let i = 0; i < 60 && media().some((x) => x.b === undefined); i++) await wait(500);
line('background', `closed ${media().at(-1)?.b - t0} ms after the switch; `);
const t1 = now(); show(); p = await status(['playing', 'error'], 20_000); await wait(2000); line('shown again', `${states(t1)}; `);
await ask({ op: 'stop' }); await wait(1500);
for (const i of (process.env.FILMS ?? '0 4').split(' ').map(Number)) {
  clear(); p = status(['playing', 'error']); cmd({ op: 'film', i }); const e = await p; await wait(3000); const a = at(); cmd({ op: 'seek', by: 8 }); await wait(3500); const b = at(); cmd({ op: 'pause' }); await wait(1000); shot(`app-film${i}`);
  line(`film ${i}`, `${e?.data.status} ${e?.data.error?.code ?? ''}; at ${a}, after a seek of 8 s and 3.5 s at ${b}; ${states().slice(-40)}; `); await ask({ op: 'stop' }); await wait(800);
}
clearInterval(watch); console.log(`\nmost media requests at once, all tests: ${most}; app memory ${memory()}`);
await wait(500); process.exit(0);
