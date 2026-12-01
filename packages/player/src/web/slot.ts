import type { Slot } from '../gate';

// The newest tab wins. It names itself the holder and reads the previous one in one IndexedDB transaction: read-write
// transactions on one store run one at a time across tabs, so two tabs that open together are ordered and the second
// asks the first. The holder answers at once ('ack'), then again once its stream is closed ('done').
interface Msg { type: 'take' | 'ack' | 'done'; from: string; to: string; n: number }
export interface Channel { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null }
/** Atomic: sets the holder to `next` (null clears it) if it is `only` (or always without `only`); gives the previous one. */
export type Holder = (next: string | null, only?: string) => Promise<string | null>;

const KEY = 'holder';
/** Without an 'ack' in this time the holder is gone (crashed or closed while playing). Not a delay: only a dead holder
 *  makes anyone wait. */
const ACK_MS = 1000;
/** A holder that acknowledged but never confirms its close: the new tab gets 'busy'. */
const CLOSE_MS = 5000;

export function idbHolder(idb: IDBFactory): Holder {
  let db: Promise<IDBDatabase> | undefined;
  const open = () => (db = db || new Promise<IDBDatabase>((ok, ko) => {
    const r = idb.open('monktv.player', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('slot');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  }));
  return (next, only) => open().then((d) => new Promise<string | null>((ok, ko) => {
    const tx = d.transaction('slot', 'readwrite');
    const store = tx.objectStore('slot');
    let prev: string | null = null;
    const get = store.get(KEY);
    get.onsuccess = () => {
      prev = typeof get.result === 'string' ? get.result : null;
      if (only !== undefined && prev !== only) return;
      if (next === null) store.delete(KEY);
      else store.put(next, KEY);
    };
    tx.oncomplete = () => ok(prev);
    tx.onerror = tx.onabort = () => ko(tx.error);
  }));
}

/** `channel` is created on the first take: a tab that never played listens to nothing. */
export function createSlot(channel: () => Channel | undefined, holder: Holder | undefined): Slot {
  const me = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let n = 0;
  let ch: Channel | undefined;
  const waits = new Map<number, (type: Msg['type']) => void>();
  let onTaken: () => Promise<void> = () => Promise.resolve();
  const swap = (next: string | null, only?: string) => (holder ? holder(next, only).catch(() => null) : Promise.resolve(null));
  const post = (m: Msg) => ch?.postMessage(m);
  const listen = () => {
    if (ch) return ch;
    ch = channel();
    if (ch) ch.onmessage = (e) => {
      const m = e.data as Msg | null;
      if (!m || m.to !== me) return;
      if (m.type === 'take') {
        post({ type: 'ack', from: me, to: m.from, n: m.n });
        void onTaken().then(() => post({ type: 'done', from: me, to: m.from, n: m.n }));
      } else waits.get(m.n)?.(m.type);
    };
    return ch;
  };

  return {
    async take() {
      const c = listen();
      const prev = await swap(me);
      if (!c || !prev || prev === me) return true;
      const k = ++n;
      const ok = await new Promise<boolean>((resolve) => {
        let timer = setTimeout(() => finish(true), ACK_MS);
        const finish = (r: boolean) => { clearTimeout(timer); waits.delete(k); resolve(r); };
        waits.set(k, (type) => {
          if (type === 'done') return finish(true);
          clearTimeout(timer);
          timer = setTimeout(() => finish(false), CLOSE_MS);
        });
        post({ type: 'take', from: me, to: prev, n: k });
      });
      if (!ok) void swap(prev, me); // the holder still plays: it stays the one to ask
      return ok;
    },
    release() { void swap(null, me); },
    onTaken(handler) { onTaken = handler; },
  };
}

/** BroadcastChannel, or storage events where it is missing; undefined where neither exists. */
export function webChannel(): Channel | undefined {
  try {
    if (typeof BroadcastChannel === 'function') return new BroadcastChannel('monktv.player') as unknown as Channel;
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
  } catch { return undefined; }
  const MSG = 'monktv.player.msg';
  const ch: Channel = { postMessage: (m) => { try { localStorage.setItem(MSG, JSON.stringify([m, Math.random()])); } catch { /* blocked */ } }, onmessage: null };
  window.addEventListener('storage', (e) => {
    if (e.key === MSG && e.newValue) ch.onmessage?.({ data: (JSON.parse(e.newValue) as [unknown])[0] });
  });
  return ch;
}
