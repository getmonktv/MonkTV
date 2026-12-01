// Test only. Drives ../entry.player-test.tsx (port 8097: commands and events) and records every media request on the wire (port 8096,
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
const ids = (await (await fetch(`${m.url}/player_api.php?username=u1&password=p%40ss%2F1&action=get_live_streams`)).json()).map((x) => x.stream_id);
const ch = (i, ext, t) => `http://localhost:8096${t ? `/x/${t}` : ''}/live/u1/p%40ss%2F1/${ids[i]}.${ext}`;
const src = (uri, o = {}) => ({ uri, hls: /\.m3u8/.test(uri), live: /\/live\//.test(uri), ...o });
const start = (uri, o) => { const p = event('playing', 15_000); cmd({ op: 'open', source: src(uri, o) }); return p; };
const halt = async () => { const p = event('stopped', 6000), t = cmd({ op: 'stop' }), e = await p; return { e, ms: e ? e.t - t : NaN }; };
const fresh = async (n = 0) => { cmd({ op: 'unmount' }); await wait(1200); m.reset(); reqs = []; evs = []; open = max = refused = sent = 0; limit = n; };
const at = () => evs.filter((e) => e.type === 'time').at(-1)?.data;
const fails = () => JSON.stringify(evs.filter((e) => e.type === 'failure').map((e) => ({ kind: e.data.kind, status: e.data.status })));
const wire = (n = 12) => reqs.slice(-n).forEach((x) => console.log(`     ${x.a}-${x.b ?? 'OPEN'} ${x.how ?? ''} ${x.status ?? ''} ${x.url.slice(0, 50)}${x.range ? ` [${x.range}]` : ''}`));
const memory = () => { try { const pid = execSync("pgrep -f 'MonkTV.app/MonkTV' | head -1").toString().trim(); return `${Math.round(Number(execSync(`ps -o rss= -p ${pid}`).toString()) / 1024)} MB`; } catch { return '?'; } };

/** stop() → open the next one at once: what was still open on the wire when stop() answered. */
async function zaps(label, url, n, gap, one) {
  await fresh(one ? 1 : 0);
  console.log(`\n${label}: first ${(await start(url(0))) ? 'plays' : `DOES NOT PLAY ${fails()}`}`); await wait(gap);
  for (let i = 1; i <= n; i++) {
    const { e, ms } = await halt(), still = open, before = reqs.length, t = now(), q = await start(url(i)), first = reqs[before];
    console.log(`  zap ${i}: stop ${ms} ms (${e?.data}); still open ${still}; next request ${first ? first.a - t : '-'} ms after; ${q ? 'plays' : `NO PICTURE ${fails()}`}`);
    await wait(gap);
  }
  console.log(`  most requests at once ${max}; refused ${refused}`);
}

const S = {
  ts: () => zaps('TS, one connection', (i) => ch(i, 'ts'), 4, 3000, true),
  fast: () => zaps('TS, fast', (i) => ch(i, 'ts'), 5, 150, true),
  hls: async () => { await zaps('HLS', (i) => ch(i, 'm3u8'), 3, 6000, true); wire(); },
  film: async () => {
    await fresh(1);
    console.log(`\nfilm of ${(filmSize / 1048576).toFixed(0)} MB, one connection: ${(await start('http://localhost:8096/film.mkv')) ? 'plays' : `DOES NOT PLAY ${fails()}`}`); await wait(3000);
    const length = evs.filter((e) => e.type === 'first').at(-1)?.data; console.log(`  length ${length} ms, tracks ${JSON.stringify(evs.filter((e) => e.type === 'tracks').at(-1)?.data)}`);
    for (const f of [0.5, 0.9, 0.1, 0.7]) { const ms = Math.round(length * f); cmd({ op: 'seek', ms }); await wait(3000); console.log(`  seek ${ms}: at ${at()}; requests so far ${reqs.length}`); }
    for (const f of [0.2, 0.8, 0.3, 0.95, 0.4, 0.6]) { cmd({ op: 'seek', ms: Math.round(length * f) }); await wait(120); }
    await wait(4000); console.log(`  six fast seeks, the last to ${Math.round(length * 0.6)}: at ${at()}`);
    cmd({ op: 'pause' }); await wait(500); const b = sent; await wait(8000);
    console.log(`  paused 8 s: ${((sent - b) / 1048576).toFixed(1)} MB more; app memory ${memory()}`);
    const { e, ms } = await halt(); console.log(`  stop ${ms} ms (${e?.data}), still open ${open}; most requests at once ${max}; refused ${refused}; ${fails()}`); wire(16);
  },
  opening: async () => { await fresh(); cmd({ op: 'open', source: src(ch(0, 'ts', 'ttfb=1500')) }); await wait(500); const { e, ms } = await halt(); const still = open; await wait(4000); console.log(`\nstop while opening: ${ms} ms (${e?.data}), still open ${still}; requests:`); wire(); },
  hlsopening: async () => { await fresh(); cmd({ op: 'open', source: src(ch(0, 'm3u8', 'ttfb=1500')) }); await wait(500); const { e, ms } = await halt(); const still = open; await wait(4000); console.log(`\nHLS, stop while opening: ${ms} ms (${e?.data}), still open ${still}; requests:`); wire(); },
  unmount: async () => { await fresh(); await start(ch(0, 'ts')); await wait(2000); const t = cmd({ op: 'unmount' }); await wait(4000); console.log(`\nunmount without stop: ${reqs.map((x) => (x.b ? `closed after ${x.b - t} ms` : 'STILL OPEN')).join(', ')}`); },
  refused: async () => { for (const ext of ['ts', 'm3u8']) { await fresh(); const p = event('failure', 12_000); cmd({ op: 'open', source: src(ch(0, ext, 'maxconn=0')) }); await p; await wait(2000); console.log(`\n${ext} refused (458): ${fails()}, requests ${reqs.length}`); } },
  headers: async () => {
    for (const ext of ['ts', 'm3u8']) {
      await fresh(); await start(ch(0, ext), { headers: { 'User-Agent': 'TestAgent/1.0', Referer: 'http://ref.example/', Authorization: 'Bearer test', 'X-Test': 'a, b' } }); await wait(4000);
      await halt(); const n = reqs.length; await start(ch(1, ext)); await wait(3000);
      const sum = (l) => [...new Set(l.map((x) => `UA=${x.ua} REF=${x.ref} AUTH=${x.auth} X=${x.extra}`))].join(' | ');
      console.log(`\n${ext} headers, first (${n} requests): ${sum(reqs.slice(0, n))}\n  next channel: ${sum(reqs.slice(n))}`);
    }
  },
  drop: async () => { for (const ext of ['ts', 'm3u8']) { await fresh(); await start(ch(0, ext)); await wait(4000); const t = now(), n = reqs.length; await fetch(`${m.url}/__drop?down=4000`); await wait(24_000); console.log(`\n${ext}, network drop: events ${evs.filter((e) => e.t > t && ['failure', 'ended', 'buffering'].includes(e.type)).map((e) => `${e.type}@${e.t - t}`).join(' ') || 'none'}; requests after it ${reqs.length - n}, most at once ${max}; ${fails()}`); reqs.slice(n).forEach((x) => console.log(`     +${x.a - t} ms ${x.how ?? ''} ${x.status ?? 'no answer'} ${x.url.slice(0, 40)}`)); } },
  memory: async () => {
    await fresh(); await start('http://localhost:8096/film.mkv'); await wait(4000);
    const length = evs.filter((e) => e.type === 'first').at(-1)?.data; let line = `playing ${memory()}`;
    for (let i = 1; i <= 30; i++) { cmd({ op: 'seek', ms: Math.round(length * ((i * 37) % 95) / 100) }); await wait(900); if (i % 10 === 0) line += `, ${i} seeks ${memory()}`; }
    await halt(); cmd({ op: 'unmount' }); await wait(3000); line += `, closed ${memory()}`;
    for (let i = 1; i <= 20; i++) { await start(ch(i % 5, 'ts')); await wait(400); await halt(); if (i % 10 === 0) line += `, ${i} zaps ${memory()}`; }
    cmd({ op: 'unmount' }); await wait(5000); console.log(`\nmemory: ${line}, closed ${memory()}; most requests at once ${max}`);
  },
  background: async () => {                                     // the module closes the stream, without JavaScript
    await fresh(); await start(ch(0, 'ts')); await wait(2500); const t = now();
    execSync('xcrun simctl launch booted com.apple.Preferences', { stdio: 'ignore' }); const launched = now() - t;
    await wait(4000);
    if (process.env.SHOTS) { try { execSync(`xcrun simctl io booted screenshot ${process.env.SHOTS}/hidden.png`, { stdio: 'ignore' }); } catch { /* no picture */ } }
    for (let i = 0; i < 52 && open; i++) await wait(500);       // up to 30 s in all
    const ticks = evs.filter((e) => e.t > t && e.type === 'time').map((e) => e.t - t);
    console.log(`\nthe other app was launched after ${launched} ms; the last position came ${ticks.at(-1) ?? '-'} ms after the switch (${ticks.length} of them)`);
    const back = now(); console.log(`\nbackground: ${reqs.map((x) => (x.b ? `closed ${x.b - t} ms after the switch` : 'STILL OPEN')).join(', ')}; events ${evs.filter((e) => e.t > t && !['time', 'first', 'tracks'].includes(e.type)).map((e) => `${e.type}:${e.data}@${e.t - t}`).join(' ')}`);
    execSync('xcrun simctl launch booted dev.tuo.iptv', { stdio: 'ignore' }); await wait(3500);
    console.log(`  shown again: events ${evs.filter((e) => e.t > back && !['time', 'first', 'tracks'].includes(e.type)).map((e) => `${e.type}:${e.data}`).join(' ')}; new requests ${reqs.filter((x) => x.a > back).length}`);
  },
  https: async () => {
    if (process.env.HTTPS_FILM) { await fresh(); const p = await start(process.env.HTTPS_FILM); await wait(3000); cmd({ op: 'seek', ms: 30_000 }); await wait(5000); console.log(`\nhttps film: ${p ? 'plays' : 'DOES NOT PLAY'}, at ${at()} after the seek to 30000; ${fails()}`); await halt(); }
    for (const u of (process.env.BAD_TLS ?? '').split(' ').filter(Boolean)) { for (const hls of [false, true]) { await fresh(); const f = event('failure', 12_000); cmd({ op: 'open', source: { uri: u, hls } }); const e = await f; console.log(`bad certificate, ${new URL(u).host}${hls ? ' (HLS path)' : ''}: ${e ? `refused, ${JSON.stringify({ kind: e.data.kind, status: e.data.status })}` : 'NO FAILURE'}`); } }
  },
};
console.log('waiting for the app');
if (!(await event('ready', 180_000))) { console.log('the app never came'); process.exit(2); }
for (const k of only.length ? only : Object.keys(S)) { try { await S[k](); } catch (e) { console.log(`${k}: driver error ${e.message}`); } }
cmd({ op: 'unmount' }); await wait(500); process.exit(0);
