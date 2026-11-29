/// <reference types="node" />
// DataClient against a real data host (DESIGN §2.7): user writes over both kinds of port.
import { afterEach, describe, expect, it } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import { createMemoryBackend } from '@tuo/catalog-store/memory';
import type { ItemKey } from '@tuo/source-core';
import { createDataClient } from './client';
import { createRpcClient, localPortPair, type PortLike } from './rpc';
import { createDataHost } from './worker-main';

const closers: (() => void)[] = [];
afterEach(() => { closers.splice(0).forEach((f) => f()); });

/** Structured clone as across a Worker boundary (MessageChannel), or values by reference (the no-worker fallback). */
const PORTS: Record<string, () => [PortLike, PortLike]> = {
  'local pair': localPortPair,
  MessageChannel: () => {
    const ch = new MessageChannel();
    closers.push(() => { ch.port1.close(); ch.port2.close(); });
    return [ch.port1, ch.port2].map((p) => {
      const port: PortLike = { onmessage: null, postMessage: (m, tr) => p.postMessage(m, tr as never) };
      p.on('message', (data: unknown) => port.onmessage?.({ data }));
      return port;
    }) as [PortLike, PortLike];
  },
};

function memPrefs() { const m = new Map<string, string>(); return { get: (k: string) => m.get(k), set: (k: string, v: string) => { m.set(k, v); } }; }

describe.each(Object.keys(PORTS))('user state over %s', (kind) => {
  const backend = createMemoryBackend();
  /** A client on a new host over the same storage, and the number of `user` calls it sent. */
  async function open() {
    const [ui, side] = PORTS[kind]!();
    createDataHost({
      plugins: { target: { id: 'web', liveFormats: ['ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' }, loadSource: () => Promise.reject(new Error('none')) },
      descriptors: [], inBuild: new Set(), openBackend: () => Promise.resolve(backend), memoryBackend: () => createMemoryBackend(),
      fetch: () => Promise.reject(new Error('no network')), loadEpgAddon: () => Promise.reject(new Error('none')), thread: 'ui',
    }).serve(side);
    const post = ui.postMessage;
    const sent = { user: 0 };
    ui.postMessage = (msg, tr) => { if ((msg as { m: string }).m === 'user') sent.user++; post(msg, tr); };
    const data = createDataClient({ boot: Promise.resolve({ port: ui, rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
    await data.ready;
    return { user: data.user, sent };
  }
  const LIVE = 'src_a|live|1' as ItemKey, FILM = 'src_a|movie|2' as ItemKey;

  it('every write is saved, shown at once, and sends its own copy of the values', async () => {
    const { user, sent } = await open();
    sent.user = 0;
    let seen = '';
    let notified = 0;
    user.on(() => { notified++; seen = JSON.stringify([user.favorites(), user.history(), user.progress(FILM), user.isWatched(LIVE), user.groups('src_a')]); });
    const now = (): string => { const s = seen; seen = ''; return s; };

    const fav = user.setFavorite(LIVE, true);
    expect(now()).toContain(LIVE);                                         // before any answer
    await fav;
    await user.setFavorite(LIVE, true);                                    // unchanged: still sent
    expect(sent.user).toBe(2);
    const hist = user.pushHistory(FILM);
    expect(now()).toContain(`["${FILM}"]`);
    await hist;
    const p = { pos: 10, dur: 1000, at: 5 };
    const prog = user.setProgress(FILM, p);
    p.pos = 99;
    expect(now()).toContain('{"pos":10,"dur":1000,"at":5}');
    await prog;
    const keys: ItemKey[] = [LIVE];
    const watched = user.setWatched(keys, true);
    keys.push(FILM);
    expect(now()).toContain('true');
    await watched;
    const prefs = { hidden: ['h'], renamed: { a: 'b' } as Record<string, string>, order: ['o'], locked: ['l'] };
    const groups = user.setGroups('src_a', prefs);
    prefs.hidden.push('x'); prefs.renamed.c = 'd'; prefs.order.push('x'); prefs.locked.push('x');
    const saved = { hidden: ['h'], renamed: { a: 'b' }, locked: ['l'], order: ['o'] };
    expect(now()).toContain(JSON.stringify(saved));
    await groups;
    const match = user.setEpgMatch('src_a', 7, 'uno.it');
    expect(user.epgMatch('src_a', 7)).toBeUndefined();                     // waits for the answer
    await match;
    expect(user.epgMatch('src_a', 7)).toBe('uno.it');
    expect(user.epgMatch('src_a', '7')).toBe('uno.it');
    await user.pin.set('1234');
    expect(user.pin.isSet()).toBe(true);
    expect([await user.pin.verify('1234'), await user.pin.verify('0000')]).toEqual([true, false]);
    expect(sent.user).toBe(8);
    expect(notified).toBeGreaterThanOrEqual(16);                           // each write: at once, and with its answer

    const again = (await open()).user;                                     // what was really saved
    expect([again.favorites(), again.history(), again.progress(FILM)]).toEqual([[LIVE], [FILM], { pos: 10, dur: 1000, at: 5 }]);
    expect([again.isWatched(LIVE), again.isWatched(FILM)]).toEqual([true, false]);
    expect(again.groups('src_a')).toEqual(saved);
    expect([again.epgMatch('src_a', 7), again.pin.isSet()]).toEqual(['uno.it', true]);
  });

  it('false, undefined and clear remove what was saved', async () => {
    const { user } = await open();
    expect([user.isFavorite(LIVE), user.isWatched(LIVE), user.epgMatch('src_a', 7), user.pin.isSet()]).toEqual([true, true, 'uno.it', true]);
    await user.setFavorite(LIVE, false);
    await user.setWatched([LIVE], false);
    await user.setEpgMatch('src_a', 7, undefined);
    await user.pin.clear();
    for (const u of [user, (await open()).user]) {
      expect([u.isFavorite(LIVE), u.isWatched(LIVE), u.epgMatch('src_a', 7), u.pin.isSet()]).toEqual([false, false, undefined, false]);
    }
    expect((backend.kvMap.get('user') as { epg: unknown }).epg).toEqual({ src_a: {} });
  });
});
