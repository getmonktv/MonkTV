// Test only. The IPTV mock behind a front that answers like a panel far away: every film request waits DELAY ms, is
// redirected, waits DELAY ms again, and gets at most RATE bytes/s. FILMS=<dir or files, comma separated>; the touch test
// picks one with GET /_film/<n> and reads what was asked with GET /_report. One film request at a time, else 458.
import { createReadStream, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';

await startMock({ port: 4400, port2: 4401, httpsPort: 0, scale: 'small' });
const films = (process.env.FILMS ?? '').split(',').filter(Boolean), DELAY = Number(process.env.DELAY ?? 600), RATE = Number(process.env.RATE ?? 4e6);
let film = 0, open = 0, most = 0, reqs = [];
const t0 = performance.now(), now = () => Math.round(performance.now() - t0);
createServer((q, r) => {
  const ctl = /^\/_film\/(\d+)/.exec(q.url);
  if (ctl) { film = Number(ctl[1]); reqs = []; most = open; r.end('ok'); return; }
  if (q.url === '/_report') { r.end(JSON.stringify({ now: now(), most, open, reqs })); return; }
  if (/\/movie\//.test(q.url) || q.url === '/edge') {
    const x = { step: q.url === '/edge' ? 'edge' : 'panel', a: now(), range: q.headers.range };
    reqs.push(x);
    if (open >= 1) { x.status = 458; r.writeHead(458); r.end(); return; }
    open++; most = Math.max(most, open);
    let up, gone = false;
    const timer = setTimeout(() => {
      if (gone) return;
      if (x.step === 'panel') { x.status = 302; r.writeHead(302, { location: 'http://localhost:8096/edge', 'content-length': 0, connection: 'close' }); r.end(); return; }
      const size = statSync(films[film]).size, a = Number(/bytes=(\d+)/.exec(q.headers.range ?? '')?.[1] ?? 0);
      x.status = 206; x.sent = 0;
      r.writeHead(206, { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': size - a, 'content-range': `bytes ${a}-${size - 1}/${size}`, connection: 'close' });
      up = createReadStream(films[film], { start: a, highWaterMark: 65536 });
      const start = performance.now();
      up.on('data', (d) => {
        x.sent += d.length; up.pause();
        const go = () => { const ahead = x.sent / RATE * 1000 - (performance.now() - start); if (gone) return; if (ahead > 5) setTimeout(go, ahead); else up.resume(); };
        if (r.write(d)) go(); else r.once('drain', go);
      });
      up.on('end', () => r.end()); up.on('error', () => r.destroy());
    }, DELAY);
    r.on('close', () => { gone = true; clearTimeout(timer); open--; x.b = now(); up?.destroy(); });
    return;
  }
  console.log(q.method, q.url.slice(0, 120));
  const up = request({ host: '127.0.0.1', port: 4400, path: q.url, method: q.method, headers: { ...q.headers, host: 'localhost:8096' } }, (g) => { r.writeHead(g.statusCode, g.headers); g.pipe(r); g.on('error', () => r.destroy()); });
  up.on('error', () => r.destroy()); r.on('close', () => up.destroy()); q.pipe(up);
}).listen(8096, '127.0.0.1', () => console.log('ready'));
