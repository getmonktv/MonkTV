// Fixture server (node:http/https only). Origins: A http://localhost:4000 (demo + streams),
// B http://127.0.0.1:4001 (cross-origin streams), C https://localhost:4443 (demo over https, self-signed).
// Toggles live in the path so relative playlist URIs keep them: /x/<k=v;k=v>/<file>  ("-" = none).
//   cors=on|off|segments-off  range=on|off  ctype=lie-octet|lie-html  html200
//   status=401|403|404|410|429 & after=N (N media requests per sid)  sid=<id>
//   redirect=1 (302 to origin B) & finalacao=on|off
// Live: /x/<toggles>/live/ch.ts (ffmpeg -re, chunked) with stall-after=N, drop-after=N, maxconn=1
//       /x/<toggles>/live/hls/index.m3u8 (sliding window of 6, advances in real time)
// Extensionless: /x/-/dl/<id>   Stats: /__stats  Reset: /__reset
import { createServer } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { spawn, execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STREAMS = resolve(ROOT, '../../test-streams');
const DEMO = resolve(ROOT, 'apps/demo/dist');
const PORT_A = Number(process.env.PORT_A ?? 4000);
const PORT_B = Number(process.env.PORT_B ?? 4001);
const PORT_S = Number(process.env.PORT_S ?? 4443);
const ORIGIN_B = `http://127.0.0.1:${PORT_B}`;

const MIME = { '.m3u8': 'application/vnd.apple.mpegurl', '.mpd': 'application/dash+xml', '.ts': 'video/mp2t', '.m4s': 'video/iso.segment', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.vtt': 'text/vtt', '.srt': 'text/plain', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.chk': 'application/octet-stream' };
const DL = { 'a1': 'mp4_h264_aac.mp4', 'b2': 'webm_vp9_opus.webm', 'c3': 'ts_h264_aac.ts', 'h4': 'hls_ts/master.m3u8', 'n5': 'not-media.html' };

const stats = { liveOpen: 0, liveTotal: 0, live403: 0, media: {} };
const liveProcs = new Set();

function parseToggles(seg) {
  const t = {};
  if (!seg || seg === '-') return t;
  for (const kv of decodeURIComponent(seg).split(';')) { const [k, v] = kv.split('='); if (k) t[k] = v ?? '1'; }
  return t;
}

function cors(res, t, file, req) {
  const isManifest = /\.(m3u8|mpd)$/.test(file);
  const off = t.cors === 'off' || (t.cors === 'segments-off' && !isManifest);
  if (!off && req.headers.origin) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After, Content-Length, Content-Range');
  }
}

function serveFile(req, res, path, t) {
  if (!existsSync(path) || statSync(path).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  const size = statSync(path).size;
  let type = MIME[extname(path)] ?? 'application/octet-stream';
  if (t.ctype === 'lie-octet') type = 'application/octet-stream';
  if (t.ctype === 'lie-html') type = 'text/html';
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  const range = req.headers.range;
  if (range && t.range !== 'off') {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m && m[1] ? Number(m[1]) : 0;
    const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(path, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'Content-Length': size, ...(t.range === 'off' ? {} : { 'Accept-Ranges': 'bytes' }) });
  if (req.method === 'HEAD') return res.end();
  createReadStream(path).pipe(res);
}

function liveTs(req, res, t) {
  if (t.maxconn && stats.liveOpen >= Number(t.maxconn)) { stats.live403++; res.writeHead(403); res.end('too many connections'); return; }
  stats.liveOpen++; stats.liveTotal++;
  res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-re', '-stream_loop', '-1', '-i', join(STREAMS, 'ts_h264_aac.ts'), '-c', 'copy', '-f', 'mpegts', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
  liveProcs.add(ff);
  let stalled = false;
  ff.stdout.on('data', (chunk) => { if (!stalled) res.write(chunk); });
  const timers = [];
  if (t['stall-after']) timers.push(setTimeout(() => { stalled = true; }, Number(t['stall-after']) * 1000));
  if (t['drop-after']) timers.push(setTimeout(() => { res.socket?.destroy(); }, Number(t['drop-after']) * 1000));
  const done = () => { if (ff.exitCode === null) ff.kill('SIGKILL'); liveProcs.delete(ff); timers.forEach(clearTimeout); };
  let counted = true;
  const close = () => { if (counted) { counted = false; stats.liveOpen--; } done(); };
  res.on('close', close);
  req.on('close', close);
}

const LIVE_START = Date.now();
function liveHls(req, res, t) {
  const segs = readdirSync(join(STREAMS, 'hls_live_src')).filter((f) => f.endsWith('.ts')).sort();
  const now = Math.floor((Date.now() - LIVE_START) / 2000);
  const first = Math.max(0, now - 6);
  let out = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:${first}\n#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor(first / segs.length)}\n`;
  for (let i = first; i < now; i++) {
    if (i > first && i % segs.length === 0) out += '#EXT-X-DISCONTINUITY\n';
    out += `#EXTINF:2.0,\n../../hls_live_src/${segs[i % segs.length]}\n`;
  }
  res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
  res.end(out);
}

function handler(origin) {
  return (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, HEAD' });
      return res.end();
    }
    if (url.pathname === '/__stats') { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); return res.end(JSON.stringify(stats)); }
    if (url.pathname === '/__reset') { stats.liveTotal = 0; stats.live403 = 0; stats.media = {}; res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); return res.end('ok'); }
    const m = /^\/x\/([^/]+)\/(.*)$/.exec(url.pathname);
    if (!m) {
      // Demo static files
      const p = join(DEMO, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
      if (!p.startsWith(DEMO)) { res.writeHead(403); return res.end(); }
      return serveFile(req, res, p, {});
    }
    const t = parseToggles(m[1]);
    let file = decodeURIComponent(m[2]);
    cors(res, t, file, req);
    if (file.startsWith('dl/')) file = DL[file.slice(3)] ?? 'missing';
    if (t.redirect && origin === 'A') {
      const rest = { ...t }; delete rest.redirect;
      if (t.finalacao === 'off') rest.cors = 'off';
      const seg = Object.entries(rest).map(([k, v]) => `${k}=${v}`).join(';') || '-';
      res.writeHead(302, { Location: `${ORIGIN_B}/x/${encodeURIComponent(seg)}/${file}` });
      return res.end();
    }
    if (t.html200) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><html><body>Login required</body></html>'); }
    const isMedia = /\.(ts|m4s|mp4|webm|mkv)$/.test(file) && !file.startsWith('live/');
    if (isMedia && t.status) {
      const sid = t.sid ?? 'default';
      stats.media[sid] = (stats.media[sid] ?? 0) + 1;
      if (stats.media[sid] > Number(t.after ?? 0)) {
        const code = Number(t.status);
        res.writeHead(code, code === 429 ? { 'Retry-After': '3' } : {});
        return res.end(`status ${code}`);
      }
    }
    if (file === 'live/ch.ts') return liveTs(req, res, t);
    if (file === 'live/hls/index.m3u8') return liveHls(req, res, t);
    serveFile(req, res, join(STREAMS, file), t);
  };
}

function cert() {
  const dir = resolve(ROOT, 'fixtures/certs');
  const key = join(dir, 'key.pem');
  const crt = join(dir, 'cert.pem');
  if (!existsSync(key)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '30', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  }
  return { key: readFileSync(key), cert: readFileSync(crt) };
}

const servers = [
  createServer(handler('A')).listen(PORT_A, () => console.log(`A http://localhost:${PORT_A}`)),
  createServer(handler('B')).listen(PORT_B, () => console.log(`B ${ORIGIN_B}`)),
  createHttps(cert(), handler('S')).listen(PORT_S, () => console.log(`S https://localhost:${PORT_S}`)),
];
const shutdown = () => { for (const p of liveProcs) p.kill('SIGKILL'); for (const s of servers) s.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
