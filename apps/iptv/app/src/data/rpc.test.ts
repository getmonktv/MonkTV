/// <reference types="node" />
// RPC round trip (DESIGN §2.7): requests/answers, typed errors, events, and ArrayBuffers moved through the transfer
// list — over the local port pair and over a real MessageChannel (structured clone, as with a Worker).
import { describe, expect, it } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import { createRpcClient, localPortPair, serveRpc, type HostImpl, type PortLike } from './rpc';

function impl(): HostImpl {
  return {
    ping: () => ({ pong: true, thread: 'worker' }),
    hot: (source: string, kind: string) => {
      const buf = new Uint32Array([1, 2, 3]).buffer;
      return { source, kind, gen: 1, rev: 0, meta: { count: 3, widths: {}, chunks: {} }, prefixes: [], columns: { 'ord.provider': buf }, transfer: [buf] } as never;
    },
    row: async () => { throw Object.assign(new Error('no snapshot'), { name: 'StoreError', code: 'NOT_LOADED' }); },
    diagnostics: () => ['a', 'b'],
  } as unknown as HostImpl;
}

/** Node MessagePort → PortLike (onmessage gets { data }). */
function nodePort(p: import('node:worker_threads').MessagePort): PortLike {
  const port: PortLike = {
    onmessage: null,
    postMessage: (m, tr) => p.postMessage(m, tr as never),
  };
  p.on('message', (data: unknown) => port.onmessage?.({ data }));
  return port;
}

describe('rpc', () => {
  for (const kind of ['local pair', 'MessageChannel'] as const) {
    it(`round trip over ${kind}`, async () => {
      let a: PortLike, b: PortLike, close = () => {};
      if (kind === 'local pair') [a, b] = localPortPair();
      else { const ch = new MessageChannel(); a = nodePort(ch.port1); b = nodePort(ch.port2); close = () => { ch.port1.close(); ch.port2.close(); }; }
      const emit = serveRpc(b, impl());
      const c = createRpcClient(a);
      expect(await c.call('ping')).toEqual({ pong: true, thread: 'worker' });
      expect(await c.call('diagnostics')).toEqual(['a', 'b']);
      const x = await c.call('hot', 'src_a', 'live');
      expect(x && new Uint32Array(x.columns['ord.provider']!)).toEqual(new Uint32Array([1, 2, 3]));
      await expect(c.call('row', 'src_a', 'live', 0)).rejects.toMatchObject({ name: 'StoreError', code: 'NOT_LOADED', message: 'no snapshot' });
      const got: unknown[] = [];
      c.on('status', (s) => got.push(s));
      emit('status', { source: 'src_a', phase: 'live' });
      await new Promise((r) => setTimeout(r, 20));
      expect(got).toEqual([{ source: 'src_a', phase: 'live' }]);
      close();
    });
  }

  it('the transfer list moves the buffer (sender side detached) over MessageChannel', async () => {
    const ch = new MessageChannel();
    const a = nodePort(ch.port1), b = nodePort(ch.port2);
    let sent: ArrayBuffer | undefined;
    serveRpc(b, { hot: () => { const buf = new ArrayBuffer(16); sent = buf; return { columns: { x: buf }, transfer: [buf] } as never; } } as unknown as HostImpl);
    const x = await createRpcClient(a).call('hot', 's', 'live');
    expect(x?.columns.x!.byteLength).toBe(16);
    expect(sent!.byteLength).toBe(0);
    ch.port1.close(); ch.port2.close();
  });

  it('unknown methods reject', async () => {
    const [a, b] = localPortPair();
    serveRpc(b, {} as HostImpl);
    await expect(createRpcClient(a).call('ping')).rejects.toThrow(/unknown method/);
  });
});
