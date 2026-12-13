// A source's live channels without the list in memory. The sync stores, beside the list's pages of 1000 rows, a
// header: the categories with what Live counts of them, runs of positions by category, the numbers, and an index of
// channel ids. Live keeps the header and reads only the pages near what it shows, a few at a time.
import { lru } from '@monktv/platform';
import type { Channel, ChannelList, ChannelMatch } from '../types';
import { channelLabel } from './match';
import { kvEachPage, kvGet, kvGetPage, kvRowsGen, kvSet, PAGE, state } from './store';
import { bisect, foldText, hash, pacer, raceAbort } from './util';

/** The fields of a stored live row the list shows (library.ts LiveRow has more). */
type Row = Channel & { epg?: string; url?: string };

/** The header's kv names: JSON, then the runs and the ids as bytes. */
export const HEAD = 'liveHead';
const RUNS = 'liveRuns';
const IDS = 'liveIds';

interface HeadJson {
  /** The generation of the list it describes. */
  g: number;
  n: number;
  /** Category names, '' (none) first. */
  names: string[];
  /** Per bucket (category * 2, + 1 for adult channels): catch-up channels, and the provider tag every one has. */
  cu: number[];
  tags: string[];
}

/** A second 32-bit hash (a multiply-xor): with util's FNV-1a `hash`, an id is told by 64 bits. */
function hash2(s: string): number {
  let h = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x5bd1e995);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

/** Values (< 2^21) by string, 12 bytes each: `hash * 2^21 + value` sorted, and the second hash of each value. */
export class IdIndex {
  constructor(
    readonly keys: Float64Array,
    readonly check: Uint32Array,
  ) {}
  /** Values v0 … v1 − 1 of `ids` into the arrays, from the n-th key on; gives the keys now there. */
  private static fill(
    ids: readonly (string | undefined)[],
    k: Float64Array,
    c: Uint32Array,
    v0: number,
    v1: number,
    n: number,
  ): number {
    for (let v = v0; v < v1; v++) {
      const id = ids[v];
      if (id === undefined) continue;
      k[n++] = hash(id) * 2 ** 21 + v;
      c[v] = hash2(id);
    }
    return n;
  }
  /** At once: a small list. */
  static now(ids: readonly (string | undefined)[]): IdIndex {
    const len = Math.min(ids.length, 2 ** 21);
    const k = new Float64Array(len),
      c = new Uint32Array(len);
    return new IdIndex(k.slice(0, IdIndex.fill(ids, k, c, 0, len, 0)).sort(), c);
  }
  /** Yielding to `tick` (a pacer) every 1024 ids: a list of 300k takes long on a slow TV. */
  static async build(ids: readonly (string | undefined)[], tick: () => Promise<void>): Promise<IdIndex> {
    const len = Math.min(ids.length, 2 ** 21);
    const k = new Float64Array(len),
      c = new Uint32Array(len);
    let n = 0;
    for (let v = 0; v < len; v += 1024) {
      await tick();
      n = IdIndex.fill(ids, k, c, v, Math.min(len, v + 1024), n);
    }
    return new IdIndex(k.slice(0, n).sort(), c);
  }
  /** The last value stored for `id`, -1 when none. */
  get(id: string): number {
    const k = this.keys,
      from = hash(id) * 2 ** 21,
      h2 = hash2(id);
    const lo = bisect(k.length, (i) => k[i]! < from);
    let out = -1;
    for (let i = lo; i < k.length && k[i]! < from + 2 ** 21; i++) {
      const v = k[i]! - from;
      if (this.check[v] === h2) out = v;
    }
    return out;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(4 + this.keys.byteLength + this.check.byteLength);
    new DataView(out.buffer).setUint32(0, this.keys.length, true);
    out.set(new Uint8Array(this.keys.buffer, this.keys.byteOffset, this.keys.byteLength), 4);
    out.set(new Uint8Array(this.check.buffer, this.check.byteOffset, this.check.byteLength), 4 + this.keys.byteLength);
    return out;
  }
  static from(b: Uint8Array): IdIndex {
    const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0, true);
    const copy = b.slice(4);
    return new IdIndex(new Float64Array(copy.buffer, 0, n), new Uint32Array(copy.buffer, n * 8));
  }
}

/** Pages read once: the last `keep` kept; a read in flight is shared; a missing or failed page gives undefined and is
 *  read again next time. */
export function pageCache<T>(keep: number, read: (i: number) => Promise<T | undefined>) {
  const kept = lru<number, T>(keep);
  const reading = new Map<number, Promise<T | undefined>>();
  return {
    peek: (i: number) => kept.get(i),
    set: (i: number, v: T) => kept.set(i, v),
    get(i: number): Promise<T | undefined> {
      const got = kept.get(i);
      if (got) return Promise.resolve(got);
      let p = reading.get(i);
      if (!p) {
        p = read(i).then(
          (v) => {
            reading.delete(i);
            if (v) kept.set(i, v);
            return v;
          },
          () => {
            reading.delete(i);
            return undefined;
          },
        );
        reading.set(i, p);
      }
      return p;
    },
  };
}

/** Builds the header one row at a time, in list order: at the sync, or from the pages of a list stored before it. */
export class HeadBuilder {
  private names = [''];
  private at = new Map<string, number>([['', 0]]);
  private cu: number[] = [0, 0];
  private tags: Array<string | null | undefined> = [undefined, undefined];
  private runs: number[] = [];
  private nums: number[] = [];
  private ids: string[] = [];
  private n = 0;

  add(r: Row): void {
    const pos = this.n++;
    let gi = r.group ? this.at.get(r.group) : 0;
    if (gi === undefined) {
      gi = this.names.push(r.group!) - 1;
      this.at.set(r.group!, gi);
      this.cu.push(0, 0);
      this.tags.push(undefined, undefined);
    }
    const b = gi * 2 + (r.adult ? 1 : 0);
    const runs = this.runs;
    if (runs.length && runs[runs.length - 2] === b) runs[runs.length - 1]!++;
    else runs.push(b, 1);
    if (r.catchupDays) this.cu[b]!++;
    const tag = channelLabel(r.name).tag ?? null;
    const was = this.tags[b];
    this.tags[b] = was === undefined ? tag : was === tag ? was : null;
    // A run of positions whose number is position + offset (a channel without one: offset 1).
    const off = (r.number || pos + 1) - pos;
    const nums = this.nums;
    if (nums.length && nums[nums.length - 1] === off) nums[nums.length - 2]!++;
    else nums.push(pos, 1, off);
    this.ids.push(r.id);
  }

  /** At once (a small list held in memory). */
  doneNow(g: number): { head: HeadJson; runs: Uint8Array; ids: IdIndex } {
    const { head, runs } = this.parts(g);
    return { head, runs, ids: IdIndex.now(this.ids) };
  }

  async done(g: number, tick: () => Promise<void>): Promise<{ head: HeadJson; runs: Uint8Array; ids: IdIndex }> {
    const { head, runs } = this.parts(g);
    return { head, runs, ids: await IdIndex.build(this.ids, tick) };
  }

  private parts(g: number): { head: HeadJson; runs: Uint8Array } {
    const head: HeadJson = {
      g,
      n: this.n,
      names: this.names,
      cu: this.cu,
      tags: this.tags.map((t) => t || ''),
    };
    const blob = new Int32Array(2 + this.runs.length + this.nums.length);
    blob[0] = this.runs.length;
    blob[1] = this.nums.length;
    blob.set(this.runs, 2);
    blob.set(this.nums, 2 + this.runs.length);
    return { head, runs: new Uint8Array(blob.buffer) };
  }
}

/** Stores the header `b` built of the list just written as generation `g` (the sync: kvSetRows' pages went through
 *  `b.add` as they were written). */
export async function saveHead(id: string, b: HeadBuilder, g: number, signal: AbortSignal): Promise<void> {
  await storeHead(id, await b.done(g, pacer(signal)));
}

/** Stores a built header: runs and ids first, the head (which marks them current) last. */
async function storeHead(id: string, { head, runs, ids }: Awaited<ReturnType<HeadBuilder['done']>>): Promise<void> {
  await kvSet(id, RUNS, runs);
  await kvSet(id, IDS, ids.bytes());
  await kvSet(id, HEAD, head);
}

const toChannel = (r: Row, pos: number): Channel => {
  const c: Channel = { id: r.id, name: r.name, pos };
  if (r.number) c.number = r.number;
  if (r.logo) c.logo = r.logo;
  if (r.group) c.group = r.group;
  if (r.catchupDays) c.catchupDays = r.catchupDays;
  if (r.adult) c.adult = true;
  return c;
};

/** Pages of channels kept by a list (1000 each): the one in view and the one beside it. */
const KEEP = 2;
/** Channels read one by one that a list keeps beyond its pages: Favourites, Recent and results spread over many
 *  pages stay readable without their pages. */
const KEEP_READ = 256;
/** How long the ids index (read again from storage) and the folded names stay after their last use. */
const IDS_IDLE = 3 * 60_000;
const TEXT_IDLE = 60_000;

/** `load` once, kept until `ms` without a call (or a failure). */
function idle<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (!p) {
      const mine = (p = load());
      mine.then(undefined, () => {
        if (p === mine) p = undefined;
      });
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      p = undefined;
    }, ms);
    return p;
  };
}

/** `' name\tlabel'` per channel of a page (label only when the name has a provider tag), joined by '\n'. */
type Folded = string[];

/** How well a channel matches folded `q`: 0 its number, 1 its name, 2 its name starts with it, 3 each word starts a
 *  word of the name, 4 the name has each word; -1 no match. Name and label are folded with a leading space; the label
 *  (the name without the provider tag) counts for 1 and 2. */
function channelRank(name: string, label: string, q: string, numHit: boolean): number {
  if (numHit) return 0;
  const sq = ` ${q}`;
  if (name === sq || label === sq) return 1;
  if (name.indexOf(sq) === 0 || label.indexOf(sq) === 0) return 2;
  let starts = true;
  for (const w of q.split(' ')) {
    if (name.indexOf(w) < 0) return -1;
    if (starts && name.indexOf(` ${w}`) < 0) starts = false;
  }
  return starts ? 3 : 4;
}

class PagedList implements ChannelList {
  readonly count: number;
  readonly groups: readonly string[];
  readonly buckets: ChannelList['buckets'];
  readonly runs: Int32Array;
  /** Where each run starts. */
  private readonly starts: Int32Array;
  private readonly nums: Int32Array;
  private readonly pages = pageCache<Channel[]>(KEEP, (i) =>
    this.readPage(i).then((rows) => rows && rows.map((r, k) => toChannel(r, i * PAGE + k))),
  );
  private readonly kept = lru<number, Channel>(KEEP_READ);

  constructor(
    id: string,
    g: number,
    head: HeadJson,
    runs: Int32Array,
    private readonly idsOf: () => Promise<IdIndex | undefined>,
    private readonly readPage: (i: number) => Promise<Row[] | undefined> = (i) => kvGetPage<Row>(id, 'live', g, i),
  ) {
    this.count = head.n;
    this.groups = head.names;
    const r = runs[0]!;
    this.runs = runs.subarray(2, 2 + r);
    this.nums = runs.subarray(2 + r, 2 + r + runs[1]!);
    const nb = head.names.length * 2;
    const count = new Int32Array(nb),
      first = new Int32Array(nb).fill(-1);
    this.starts = new Int32Array(this.runs.length / 2);
    for (let i = 0, at = 0; i < this.runs.length; i += 2) {
      const b = this.runs[i]!,
        len = this.runs[i + 1]!;
      this.starts[i / 2] = at;
      if (first[b]! < 0) first[b] = at;
      count[b]! += len;
      at += len;
    }
    this.buckets = { count, first, catchup: Int32Array.from(head.cu), tag: head.tags };
  }

  bucketAt(pos: number): number {
    return this.runs[(bisect(this.starts.length, (i) => this.starts[i]! <= pos) - 1) * 2] ?? 0;
  }

  withNumber(n: number): number[] {
    const out: number[] = [];
    const m = this.nums;
    for (let i = 0; i < m.length; i += 3) {
      const p = n - m[i + 2]!;
      if (p >= m[i]! && p < m[i]! + m[i + 1]!) out.push(p);
    }
    return out.sort((a, b) => a - b);
  }

  peek(pos: number): Channel | undefined {
    const page = this.pages.peek(Math.floor(pos / PAGE));
    return page ? page[pos % PAGE] : this.kept.get(pos);
  }

  /** Holds a page read elsewhere. */
  seed(i: number, rows: readonly Row[]): void {
    this.pages.set(
      i,
      rows.map((r, k) => toChannel(r, i * PAGE + k)),
    );
  }

  async read(pos: number): Promise<Channel | undefined> {
    if (pos < 0 || pos >= this.count) return undefined;
    const c = (await this.pages.get(Math.floor(pos / PAGE)))?.[pos % PAGE];
    if (c) this.kept.set(pos, c);
    return c;
  }

  async find(ids: readonly string[]): Promise<number[]> {
    const ix = await this.idsOf();
    return ids.map((id) => (ix ? ix.get(id) : -1));
  }

  /** The folded names, page by page, while searches come. Built to the end even when the search that asked is gone
   *  (typing aborts each query). */
  private readonly folded = idle(TEXT_IDLE, async (): Promise<Folded | undefined> => {
    const tick = pacer(new AbortController().signal);
    const out: Folded = [];
    for (let i = 0; i * PAGE < this.count; i++) {
      await tick();
      const rows = await this.readPage(i);
      if (!rows) return undefined;
      let t = '';
      for (const r of rows) {
        const name = foldText(r.name);
        const label = foldText(channelLabel(r.name).name);
        t += `\n ${name}\t${label === name ? '' : ` ${label}`}`;
      }
      out.push(t);
    }
    return out;
  });

  async search(
    text: string,
    limit: number,
    keep: (pos: number) => boolean,
    signal: AbortSignal,
  ): Promise<ChannelMatch[]> {
    const q = foldText(text);
    if (!q || limit <= 0) return [];
    const pages = await raceAbort(this.folded(), signal);
    if (!pages) return [];
    const tick = pacer(signal);
    const byNum = new Set(/^\d+$/.test(q) ? this.withNumber(Number(q)) : []);
    const words = q.split(' ');
    const buckets: number[][] = [[], [], [], [], []];
    for (let i = 0; i < pages.length; i++) {
      await tick();
      const t = pages[i]!;
      // A page where a word is missing has no name match: only its numbers can.
      const names = words.every((w) => t.indexOf(w) >= 0);
      let pos = i * PAGE - 1;
      if (!names) {
        if (byNum.size) for (const p of byNum) if (p >= i * PAGE && p < (i + 1) * PAGE && keep(p)) buckets[0]!.push(p);
        continue;
      }
      for (let at = 0; at < t.length;) {
        const end = t.indexOf('\n', at + 1);
        const row = t.slice(at + 1, end < 0 ? t.length : end);
        at = end < 0 ? t.length : end;
        pos++;
        const tab = row.indexOf('\t');
        const name = row.slice(0, tab);
        const label = row.length > tab + 1 ? row.slice(tab + 1) : name;
        const r = channelRank(name, label, q, byNum.has(pos));
        if (r < 0 || buckets[r]!.length >= limit || !keep(pos)) continue;
        buckets[r]!.push(pos);
      }
    }
    const best = buckets[0]!.sort((a, b) => a - b).slice(0, limit);
    const ranks = best.map(() => 0);
    for (let r = 1; r < 5 && best.length < limit; r++)
      for (const p of buckets[r]!) {
        if (best.length >= limit) break;
        best.push(p);
        ranks.push(r);
      }
    // Read in list order, so each page is read once; channels already in memory are not read again. The results stay
    // in rank order.
    const got = new Map<number, Channel | undefined>();
    for (const p of best.slice().sort((a, b) => a - b)) {
      await tick();
      got.set(p, this.peek(p) ?? (await this.read(p)));
    }
    const out: ChannelMatch[] = [];
    for (let i = 0; i < best.length; i++) {
      const channel = got.get(best[i]!);
      if (channel) out.push({ channel, rank: ranks[i]! });
    }
    return out;
  }
}

/** The ids index of generation `g`: read from storage when asked, dropped after IDS_IDLE unused. One built from the
 *  pages (a list stored before headers, while a sync runs) is kept: building it again would read every page. */
function idsOf(id: string, g: number, built?: IdIndex): () => Promise<IdIndex | undefined> {
  if (built) return async () => built;
  return idle(IDS_IDLE, async () => {
    const [b, head] = await Promise.all([kvGet<Uint8Array>(id, IDS), kvGet<HeadJson>(id, HEAD)]);
    return b instanceof Uint8Array && head && head.g === g ? IdIndex.from(b) : undefined;
  });
}

/** The stored list of a source, undefined when none is. A list stored before headers existed has its header built from
 *  its pages (once, while nothing syncs it is also stored). */
export async function openList(id: string): Promise<ChannelList | undefined> {
  const [g, head, runs] = await Promise.all([
    kvRowsGen(id, 'live'),
    kvGet<HeadJson>(id, HEAD),
    kvGet<Uint8Array>(id, RUNS),
  ]);
  if (g === undefined) return undefined;
  // Copied: Int32Array needs an aligned buffer of its own.
  if (head && head.g === g && runs instanceof Uint8Array)
    return new PagedList(id, g, head, new Int32Array(runs.slice().buffer), idsOf(id, g));
  let b = new HeadBuilder();
  const built = await kvEachPage<Row>(id, 'live', (rows, page) => {
    // Page 0 again: a sync replaced the list meanwhile.
    if (!page) b = new HeadBuilder();
    for (const r of rows) b.add(r);
  });
  if (built === undefined) return undefined;
  const done = await b.done(built, pacer(new AbortController().signal));
  // Kept in memory only when it cannot be stored.
  if (!state(id).sync && !state(id).gone) await storeHead(id, done).catch(() => undefined);
  return new PagedList(id, built, done.head, new Int32Array(done.runs.slice().buffer), idsOf(id, built, done.ids));
}

let held = 0;
/** A list held in memory, every page read already: an add-on's channels (a few hundred), and tests. */
export function listOf(channels: readonly Channel[]): ChannelList {
  const b = new HeadBuilder();
  for (const c of channels) b.add(c);
  const { head, runs, ids } = b.doneNow(0);
  const pages: Row[][] = [];
  for (let i = 0; i < channels.length; i += PAGE) pages.push(channels.slice(i, i + PAGE));
  const l = new PagedList(
    `mem:${++held}`,
    0,
    head,
    new Int32Array(runs.buffer),
    async () => ids,
    async (i) => pages[i],
  );
  pages.forEach((rows, i) => l.seed(i, rows));
  return l;
}
