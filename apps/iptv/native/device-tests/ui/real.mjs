// Test only, never part of the app. A real account behind a made-up address on this Mac: the app under test and every log
// know only localhost, "u1" and "p1". LINK_FILE holds the real m3u link; nothing of it is printed. At most one stream is
// open upstream: the next request goes out only after the previous socket has closed. GET /_ready: true when the panel
// counts no connection (asked for up to a minute); until it says so, no stream is opened. GET /_report: the requests.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';

const real = new URL(readFileSync(process.env.LINK_FILE, 'utf8').trim());
const user = real.searchParams.get('username'), pass = real.searchParams.get('password');
const t0 = performance.now(), now = () => Math.round(performance.now() - t0), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let allowed = false, busy = null, reqs = [], open = 0, most = 0;

function ask(url, headers, method = 'GET') {                    // no keep-alive: a closed request is a closed connection
  const u = new URL(url), lib = u.protocol === 'https:' ? https : http, h = { ...headers, host: u.host };
  delete h.connection;
  let q;
  const answer = new Promise((ok, no) => { q = lib.request(u, { method, headers: h, agent: false }, ok); q.on('error', no); q.setTimeout(20_000, () => q.destroy(new Error('timeout'))); q.end(); });
  return { answer, q };
}
const realUrl = (path) => {
  const u = new URL(path, real);
  if (u.searchParams.has('username')) { u.searchParams.set('username', user); u.searchParams.set('password', pass); return u; }
  const s = u.pathname.split('/');
  const i = s.indexOf('u1');
  if (i > 0 && s[i + 1] === 'p1') { s[i] = encodeURIComponent(user); s[i + 1] = encodeURIComponent(pass); u.pathname = s.join('/'); }
  return u;
};
const body = async (r) => { const all = []; for await (const c of r) all.push(c); return Buffer.concat(all); };
/** What the panel repeats of the account must not reach the app. */
const hide = (text) => {
  let t = text;
  for (const [a, b] of [[user, 'u1'], [pass, 'p1'], [encodeURIComponent(user), 'u1'], [encodeURIComponent(pass), 'p1'], [real.host, 'localhost:8096'], [real.hostname, 'localhost']]) if (a) t = t.replaceAll(a, b);
  return t;
};
async function count() {
  const { answer } = ask(realUrl('/player_api.php?username=u1&password=p1'), { 'user-agent': 'VLC/3.0.20 LibVLC/3.0.20' });
  return Number(JSON.parse((await body(await answer)).toString()).user_info?.active_cons);
}

http.createServer(async (q, r) => {
  try {
    if (q.url === '/_ready') {
      allowed = false;
      for (let i = 0; i < 7 && !allowed; i++) { if (i) await wait(10_000); if (!open) allowed = (await count()) === 0; }
      reqs = []; most = 0;
      r.end(String(allowed)); return;
    }
    if (q.url === '/_report') { r.end(JSON.stringify({ most, open, reqs })); return; }
    const stream = /\/(movie|series|live|timeshift)\/|\/u1\/p1\//.test(q.url);
    if (!stream) {
      const { answer } = ask(realUrl(q.url), { 'user-agent': q.headers['user-agent'] ?? 'VLC/3.0.20', accept: '*/*' }, q.method);
      const g = await answer, b = await body(g);
      console.log(q.method, new URL(q.url, 'http://x').searchParams.get('action') ?? q.url.split('?')[0], g.statusCode, b.length);
      let out = b;
      if (!/xmltv/.test(q.url) && b.length) {
        let text = hide(b.toString());
        if (/player_api/.test(q.url) && !/action=/.test(q.url)) {
          const j = JSON.parse(text);
          if (j.server_info) Object.assign(j.server_info, { url: 'localhost', port: '8096', https_port: '', server_protocol: 'http' });
          text = JSON.stringify(j);
        }
        out = Buffer.from(text);
      }
      r.writeHead(g.statusCode, { 'content-type': g.headers['content-type'] ?? 'application/json', 'content-length': out.length }); r.end(out); return;
    }
    if (!allowed || open) { reqs.push({ a: now(), status: 'kept back', why: allowed ? 'another stream is open' : 'not allowed' }); r.writeHead(458); r.end(); return; }
    open++; most = Math.max(most, open);
    const x = { a: now(), range: q.headers.range, ext: (/\.(\w+)$/.exec(q.url) ?? [])[1], sent: 0, hops: 0 };
    reqs.push(x);
    let up, gone = false;
    const done = () => { if (x.b === undefined) { x.b = now(); open--; } };
    r.on('close', () => { gone = true; if (up?.socket && !up.socket.destroyed) { up.socket.once('close', done); up.destroy(); } else { up?.destroy(); done(); } });
    try {
      let url = realUrl(q.url), g;
      for (;;) {
        const { answer, q: one } = ask(url, { 'user-agent': q.headers['user-agent'] ?? '', accept: '*/*', ...(q.headers.range ? { range: q.headers.range } : {}) });
        up = one;
        g = await answer;
        if (![301, 302, 303, 307, 308].includes(g.statusCode) || ++x.hops > 4) break;
        const closed = new Promise((ok) => { g.socket.destroyed ? ok() : g.socket.once('close', ok); });
        url = new URL(g.headers.location, url); g.destroy(); await closed;
        if (gone) return;
      }
      x.status = g.statusCode; x.first = now() - x.a;
      const h = {};
      for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (g.headers[k]) h[k] = g.headers[k];
      x.total = Number((/\/(\d+)$/.exec(g.headers['content-range'] ?? '') ?? [])[1]) || undefined;
      r.writeHead(g.statusCode, { ...h, connection: 'close' });
      g.on('data', (d) => { x.sent += d.length; }); g.on('error', () => r.destroy()); g.pipe(r);
    } catch (e) { x.status = `failed ${e.code ?? e.name}`; if (!gone) { r.writeHead(502); r.end(); } }
  } catch (e) { console.log('failed', e.code ?? e.name); if (!r.headersSent) { r.writeHead(502); } r.end(); }
}).listen(8096, '127.0.0.1', () => console.log('ready'));
