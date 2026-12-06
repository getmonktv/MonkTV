/// <reference types="node" />
// A server whose every path answers an endless MPEG-TS stream, as a panel's short links do. Records paths and the
// connections still open.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface TsServer {
  url: string;
  /** Every path asked, in order. */
  paths: string[];
  /** Connections still open. */
  open(): number;
  close(): Promise<void>;
}

export async function startTsServer(): Promise<TsServer> {
  const paths: string[] = [];
  let open = 0;
  const srv = createServer((req, res) => {
    paths.push(req.url ?? '');
    open++;
    res.on('close', () => {
      open--;
    });
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    res.write(Buffer.alloc(188 * 50, 0x47));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`,
    paths,
    open: () => open,
    close: () => {
      srv.closeAllConnections();
      return new Promise<void>((r) => srv.close(() => r()));
    },
  };
}
