import type { Slot } from '../gate';

// The newest tab wins. It names itself the holder and reads the previous one in one IndexedDB transaction: read-write
// transactions on one store run one at a time across tabs, so two tabs that open together are ordered and the second
// asks the first. The holder answers at once ('ack'), then again once its stream is closed ('done'). Where IndexedDB
// fails (private windows, some firmwares) the holder lives in localStorage; where no holder can be stored at all, the
// request goes to every tab ('*') and the one that holds a stream answers. A trailer only borrows a free slot: it asks
// the stored holder whether it is still there ('ping', answered with 'ack' while it holds), and plays nothing where no
// holder can be stored.
interface Msg {
  type: 'take' | 'ping' | 'ack' | 'done';
  from: string;
  to: string;
  n: number;
}
export interface Channel {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}
/** Atomic: sets the holder to `next` (null clears it) if it is `only` (null: if there is none; undefined: always);
 *  gives the previous one. */
export type Holder = (next: string | null, only?: string | null) => Promise<string | null>;

const KEY = 'holder';
/** Without an 'ack' in this time the holder is gone (crashed or closed while playing). Not a delay: only a dead holder
 *  makes anyone wait. */
const ACK_MS = 1000;
/** A holder that acknowledged but never confirms its close: the new tab gets 'busy'. */
const CLOSE_MS = 5000;

export function idbHolder(idb: IDBFactory): Holder {
  let db: Promise<IDBDatabase> | undefined;
  const open = () =>
    (db =
      db ||
      new Promise<IDBDatabase>((ok, ko) => {
        const r = idb.open('monktv.player', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('slot');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      }));
  return (next, only) =>
    open().then(
      (d) =>
        new Promise<string | null>((ok, ko) => {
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
        }),
    );
}

/** The holder in localStorage: not atomic across tabs, but two tabs that open within the same instant are rare. */
export function storageHolder(storage: () => Storage): Holder {
  return (next, only) =>
    new Promise<string | null>((ok) => {
      const s = storage();
      const prev = s.getItem(`monktv.player.${KEY}`);
      if (only === undefined || prev === only) {
        if (next === null) s.removeItem(`monktv.player.${KEY}`);
        else s.setItem(`monktv.player.${KEY}`, next);
      }
      ok(prev);
    });
}

/** `a` until it fails once, then `b`. */
export function fallbackHolder(a: Holder, b: Holder): Holder {
  let broken = false;
  return (next, only) =>
    broken
      ? b(next, only)
      : a(next, only).catch(() => {
          broken = true;
          return b(next, only);
        });
}

/** `channel` is created on the first take: a tab that never played listens to nothing. */
export function createSlot(channel: () => Channel | undefined, holder: Holder | undefined): Slot {
  const me = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let n = 0;
  let ch: Channel | undefined;
  const waits = new Map<number, (type: Msg['type']) => void>();
  let onTaken: () => Promise<void> = () => Promise.resolve();
  /** This tab took the slot and has not released it. */
  let holding = false;
  /** The previous holder; undefined when no holder could be read or stored (then every tab is asked). */
  const swap = (next: string | null, only?: string | null): Promise<string | null | undefined> =>
    holder ? holder(next, only).catch(() => undefined) : Promise.resolve(undefined);
  const post = (m: Msg) => ch?.postMessage(m);
  const listen = () => {
    if (ch) return ch;
    ch = channel();
    if (ch)
      ch.onmessage = (e) => {
        const m = e.data as Msg | null;
        if (!m || (m.to !== me && !(m.to === '*' && holding && m.from !== me))) return;
        if (m.type === 'ping') {
          if (holding) post({ type: 'ack', from: me, to: m.from, n: m.n });
        } else if (m.type === 'take') {
          holding = false;
          post({ type: 'ack', from: me, to: m.from, n: m.n });
          void onTaken().then(() => post({ type: 'done', from: me, to: m.from, n: m.n }));
        } else waits.get(m.n)?.(m.type);
      };
    return ch;
  };
  /** True when `id` answers within ACK_MS: it is alive and holds the slot. */
  const alive = (id: string) =>
    new Promise<boolean>((resolve) => {
      const k = ++n;
      const timer = setTimeout(() => {
        waits.delete(k);
        resolve(false);
      }, ACK_MS);
      waits.set(k, () => {
        clearTimeout(timer);
        waits.delete(k);
        resolve(true);
      });
      post({ type: 'ping', from: me, to: id, n: k });
    });

  return {
    async take() {
      const c = listen();
      const prev = await swap(me);
      holding = true;
      if (!c || prev === null || prev === me) return true;
      const k = ++n;
      const ok = await new Promise<boolean>((resolve) => {
        let timer = setTimeout(() => finish(true), ACK_MS);
        const finish = (r: boolean) => {
          clearTimeout(timer);
          waits.delete(k);
          resolve(r);
        };
        waits.set(k, (type) => {
          if (type === 'done') return finish(true);
          clearTimeout(timer);
          timer = setTimeout(() => finish(false), CLOSE_MS);
        });
        post({ type: 'take', from: me, to: prev ?? '*', n: k });
      });
      if (!ok) {
        holding = false;
        if (prev) void swap(prev, me); // the holder still plays: it stays the one to ask
      }
      return ok;
    },
    async borrow() {
      const c = listen(); // a tab that takes the slot next asks this one
      const prev = await swap(me, null);
      // No holder can be stored: nothing tells whether another tab plays, so no trailer.
      if (prev === undefined) return false;
      // A holder that does not answer is gone (a reload, a crash, a discarded tab): it is replaced, if still stored.
      if (prev !== null && prev !== me && (!c || (await alive(prev)) || (await swap(me, prev)) !== prev)) return false;
      holding = true;
      return true;
    },
    release() {
      holding = false;
      void swap(null, me);
    },
    onTaken(handler) {
      onTaken = handler;
    },
  };
}

/** BroadcastChannel, or storage events where it is missing; undefined where neither exists. */
export function webChannel(): Channel | undefined {
  try {
    if (typeof BroadcastChannel === 'function') return new BroadcastChannel('monktv.player') as unknown as Channel;
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
  } catch {
    return undefined;
  }
  const MSG = 'monktv.player.msg';
  const ch: Channel = {
    postMessage: (m) => {
      try {
        localStorage.setItem(MSG, JSON.stringify([m, Math.random()]));
      } catch {
        /* blocked */
      }
    },
    onmessage: null,
  };
  window.addEventListener('storage', (e) => {
    if (e.key === MSG && e.newValue) ch.onmessage?.({ data: (JSON.parse(e.newValue) as [unknown])[0] });
  });
  return ch;
}
