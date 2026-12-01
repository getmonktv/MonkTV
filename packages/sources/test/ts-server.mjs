// A server whose every path answers an endless MPEG-TS stream, as a panel's short links do. Records paths and the
// connections still open.
import { createServer } from 'node:http';

export async function startTsServer() {
  const paths = [];
  let open = 0;
  const srv = createServer((req, res) => {
    paths.push(req.url);
    open++;
    res.on('close', () => {
      open--;
    });
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    res.write(Buffer.alloc(188 * 50, 0x47));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    paths,
    open: () => open,
    close: () => {
      srv.closeAllConnections();
      return new Promise((r) => srv.close(r));
    },
  };
}
