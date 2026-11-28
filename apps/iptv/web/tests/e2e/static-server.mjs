// Minimal static file server for dist/<target> (node:http / node:https only, test code). Serves GET/HEAD with a
// content type per extension, no directory listing, no caching. The https variant uses the mock's self-signed cert
// (tests/iptv-mock/.certs, created by startMock with an https port) so the NETWORK_MIXED_CONTENT spec has a secure origin.
import { createServer } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.map': 'application/json', '.json': 'application/json',
  '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.xml': 'application/xml', '.ico': 'image/x-icon',
};

/** Starts a server for `root` on `port` (0 = ephemeral). `tls` = {key, cert} for https. Resolves to {url, close}. */
export function serveStatic(root, { port = 0, tls } = {}) {
  const base = resolve(root);
  const handler = (req, res) => {
    const u = new URL(req.url, 'http://x');
    let p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, '');
    if (!p || p.endsWith('/')) p += 'index.html';
    const file = join(base, p);
    if (!file.startsWith(base) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Length': statSync(file).size });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  };
  const srv = tls ? createHttps(tls, handler) : createServer(handler);
  return new Promise((ok, ko) => {
    srv.once('error', ko);
    srv.listen(port, 'localhost', () => {
      srv.keepAliveTimeout = 1000;
      ok({ url: `${tls ? 'https' : 'http'}://localhost:${srv.address().port}`, close: () => new Promise((d) => { srv.close(() => d()); srv.closeAllConnections?.(); }) });
    });
  });
}
