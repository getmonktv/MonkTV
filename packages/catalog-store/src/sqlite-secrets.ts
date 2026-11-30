// Backend.secrets over expo-secure-store (Android Keystore, iOS/tvOS Keychain). The app passes the module in.
//
// Expo sets no size limit, but documents that some iOS releases refused values "above roughly 2048 bytes", and a source's
// secret table can be larger. Such a value is split into parts, and one short entry per key, the head, says where they
// are. Only one entry can be written at a time, so the head is the commit point:
//  - A value that fits is inside the head: one write.
//  - The parts of a larger value go into the slot (0 or 1) the head does not use. Then the head is written. A crash before
//    that leaves the old value whole, a crash after it the new one.
//  - SecureStore cannot list its entries, so the head also holds `max`: how many parts each slot may have. It is raised
//    before the parts are written and lowered after they are deleted, so the next write or delete finds what a crash left.
//  - The head has a checksum of the parts. A missing or wrong part is an error, never a partial value.
// Errors never hold a value, and nothing is logged.
import { FNV0, hStr } from './bytes';
import { StoreError, type Backend } from './types';

/** The parts of the expo-secure-store module that are used: `import * as SecureStore from 'expo-secure-store'` fits. */
export interface SecureStoreLike {
  getItemAsync(key: string, options?: object): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: object): Promise<void>;
  deleteItemAsync(key: string, options?: object): Promise<void>;
}

/** Below "roughly 2048 bytes". Entries are ASCII: one byte per character. */
const ENTRY_MAX = 2000;
/** Room in the head for what comes before a value. */
const HEAD_MAX = 64;

type Slot = 0 | 1;
interface Head { max: [number, number]; text?: string; parts?: { slot: Slot; n: number; sum: number } }

// 1|<max of slot 0>.<max of slot 1>, then =<text>, or :<slot>.<parts>.<checksum>, or nothing (being deleted, or never whole).
const HEAD_RE = /^1\|(\d+)\.(\d+)(?:=([^]*)|:([01])\.(\d+)\.(\d+))?$/;
function parseHead(raw: string | null): Head | undefined {
  const m = raw === null ? null : HEAD_RE.exec(raw);
  if (!m) return undefined;
  const head: Head = { max: [Number(m[1]), Number(m[2])] };
  if (m[3] !== undefined) head.text = m[3];
  else if (m[4] !== undefined) head.parts = { slot: Number(m[4]) as Slot, n: Number(m[5]), sum: Number(m[6]) };
  return head;
}
const headText = (h: Head): string => `1|${h.max[0]}.${h.max[1]}${h.text !== undefined ? `=${h.text}`
  : h.parts ? `:${h.parts.slot}.${h.parts.n}.${h.parts.sum}` : ''}`;

const hex4 = (c: string): string => `000${c.charCodeAt(0).toString(16)}`.slice(-4);
/** SecureStore keys may have only letters, digits, '.', '-' and '_': the rest, and '.', becomes '.' + 4 hex digits. */
const safeKey = (k: string): string => k.replace(/[^A-Za-z0-9_-]/g, (c) => `.${hex4(c)}`);
/** ASCII JSON text: it can be cut anywhere, and any string comes back as it was. */
const toText = (v: string): string => JSON.stringify(v).replace(/[^\x20-\x7e]/g, (c) => `\\u${hex4(c)}`);
const sumOf = (text: string): number => hStr(FNV0, text) >>> 0;
const damaged = (): StoreError => new StoreError('STORAGE_FAILED', 'a stored secret is incomplete or damaged');
/** JSON.parse puts the text in its error: that error never leaves here. */
function fromText(text: string): string {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw damaged(); }
  if (typeof v !== 'string') throw damaged();
  return v;
}

/** `options` (SecureStoreOptions, e.g. keychainService) go to every call: SecureStore needs the same ones to read a value
 *  as to write it. Make one per app: the calls of one instance run one at a time, which is what keeps them apart. */
export function createSecureStoreSecrets(store: SecureStoreLike, options: object = {}): Backend['secrets'] {
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const p = last.then(run);
    last = p.then(() => undefined, () => undefined);
    return p;
  }
  const headKey = (id: string): string => `tuo-secret.h.${id}`;
  const partKey = (id: string, slot: Slot, i: number): string => `tuo-secret.${slot}.${i}.${id}`;
  const readHead = (id: string): Promise<string | null> => store.getItemAsync(headKey(id), options);
  const writeHead = (id: string, h: Head): Promise<void> => store.setItemAsync(headKey(id), headText(h), options);
  /** Deletes the parts `h` does not use. */
  async function sweep(id: string, h: Head): Promise<[number, number]> {
    const used: [number, number] = [0, 0];
    if (h.parts) used[h.parts.slot] = h.parts.n;
    for (const slot of [0, 1] as const) {
      for (let i = used[slot]; i < h.max[slot]; i++) await store.deleteItemAsync(partKey(id, slot, i), options);
    }
    return used;
  }

  return {
    get: (k) => inTurn(async () => {
      const id = safeKey(k);
      const raw = await readHead(id);
      if (raw === null) return undefined;
      const head = parseHead(raw);
      if (!head) throw damaged();
      if (head.text !== undefined) return fromText(head.text);
      if (!head.parts) return undefined;
      const { slot, n, sum } = head.parts;
      let text = '';
      for (let i = 0; i < n; i++) {
        const part = await store.getItemAsync(partKey(id, slot, i), options);
        if (part === null) throw damaged();
        text += part;
      }
      if (sumOf(text) !== sum) throw damaged();
      return fromText(text);
    }),
    set: (k, v) => inTurn(async () => {
      const id = safeKey(k), text = toText(v);
      let head: Head = parseHead(await readHead(id)) ?? { max: [0, 0] };
      const max: [number, number] = [head.max[0], head.max[1]];
      if (text.length <= ENTRY_MAX - HEAD_MAX) {
        head = { max, text };
      } else {
        const slot: Slot = head.parts && head.parts.slot === 0 ? 1 : 0;
        const n = Math.ceil(text.length / ENTRY_MAX);
        if (max[slot] < n) {
          max[slot] = n;
          await writeHead(id, { ...head, max });
        }
        for (let i = 0; i < n; i++) {
          await store.setItemAsync(partKey(id, slot, i), text.slice(i * ENTRY_MAX, (i + 1) * ENTRY_MAX), options);
        }
        head = { max, parts: { slot, n, sum: sumOf(text) } };
      }
      await writeHead(id, head);
      // The value is stored: what cannot be deleted now stays in `max` for the next write or delete.
      try {
        const used = await sweep(id, head);
        if (used[0] !== max[0] || used[1] !== max[1]) await writeHead(id, { ...head, max: used });
      } catch { /* see above */ }
    }),
    del: (k) => inTurn(async () => {
      const id = safeKey(k);
      const head = parseHead(await readHead(id));
      if (head && (head.max[0] || head.max[1])) {
        const gone: Head = { max: head.max };
        await writeHead(id, gone); // from here the value reads as deleted, whatever is left of its parts
        await sweep(id, gone);
      }
      await store.deleteItemAsync(headKey(id), options);
    }),
  };
}
