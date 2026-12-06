// What a sync tells as it goes: the list it works on, items found or rows stored, bytes received, and a share of the
// whole sync that never goes back. Cheap to call per item: it keeps numbers and reports at most every REPORT_MS.
import type { SyncList, SyncProgress } from '../types';

export const REPORT_MS = 250;

/** A stage of a sync: a list downloading (`saving` false) or being stored, and its share of the whole (any unit). */
export type Stage = readonly [list: SyncList, saving: boolean, weight: number];

/** Items each download found, kept from one sync to the next: a download that says no length moves by them. */
export type Counts = Partial<Record<SyncList, number>>;

/** The most a share from the last sync's count gives a download: it may hold more this time. */
const GUESS_MAX = 0.95;

export class Meter {
  private at = -1;
  private before = 0;
  private sum: number;
  private p: SyncProgress = { list: 'account', saving: false, count: 0, bytes: 0, ratio: 0 };
  private parts: [number, number] = [0, 1];
  private last = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** What each download of this sync found (see Counts). */
  readonly counts: Counts = {};
  private last_: Counts = {};

  constructor(
    private plan: readonly Stage[],
    private emit: (p: SyncProgress) => void,
    private now: () => number = Date.now,
  ) {
    this.sum = plan.reduce((n, s) => n + s[2], 0) || 1;
  }

  /** What each download of the last sync found. */
  guess(counts: Counts | undefined): void {
    this.last_ = counts ?? {};
  }

  /** A new stage. One the plan has not (a fallback download) only changes what is shown: its share stays the stage
   *  at hand's. */
  stage(list: SyncList, saving: boolean): void {
    this.done();
    const i = this.plan.findIndex((s) => s[0] === list && s[1] === saving);
    if (i > this.at) {
      this.at = i;
      this.before = 0;
      for (let k = 0; k < i; k++) this.before += this.plan[k]![2];
    }
    this.p = { list, saving, count: 0, bytes: 0, ratio: this.p.ratio };
    this.parts = [0, 1];
    this.flush();
  }

  /** Items found so far in this stage (rows stored, while saving), and their total when known. */
  count(n: number, total?: number): void {
    this.p.count = n;
    this.p.total = total;
    this.tick();
  }

  /** Bytes received of the download at hand, and its length when it can be trusted (see byteMeter). */
  bytes(n: number, size?: number): void {
    this.p.bytes = n;
    this.p.size = size;
    this.tick();
  }

  /** The stage works through `of` parts (guide links, categories): `done` of them are behind. A new part's bytes count
   *  from 0. */
  part(done: number, of: number): void {
    this.parts = [done, Math.max(1, of)];
    this.p.bytes = 0;
    this.p.size = undefined;
    this.tick();
  }

  /** The sync is over: 100 %, said at once, nothing after. */
  end(): void {
    this.done();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.p.ratio = 1;
    this.emit({ ...this.p });
    this.emit = () => undefined;
  }

  /** Stops a pending report (the sync failed or stopped). */
  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.emit = () => undefined;
  }

  /** A download is over: what it found is kept for the next sync. */
  private done(): void {
    if (!this.p.saving && this.p.count) this.counts[this.p.list] = this.p.count;
  }

  /** How far the stage at hand is, 0–1, from what is known: rows stored of their total, bytes of a trusted length,
   *  items of their total; else items of what the last sync found (at most GUESS_MAX), else only its parts. */
  private inStage(): number {
    const p = this.p;
    const guess = this.last_[p.list];
    if (!p.saving && !p.size && !p.total && guess) return Math.min(GUESS_MAX, p.count / guess);
    const within = p.saving
      ? p.total
        ? p.count / p.total
        : 0
      : p.size
        ? p.bytes / p.size
        : p.total
          ? p.count / p.total
          : 0;
    return Math.min(1, (this.parts[0] + Math.min(1, within)) / this.parts[1]);
  }

  private ratio(): number {
    const w = this.at >= 0 ? this.plan[this.at]![2] : 0;
    return Math.min(1, Math.max(this.p.ratio, (this.before + w * this.inStage()) / this.sum));
  }

  private tick(): void {
    // A report is due already: it takes the latest numbers.
    if (this.timer === undefined) this.flush();
  }

  /** Reports now, or once REPORT_MS has passed since the last report (the latest numbers then). */
  private flush(): void {
    this.p.ratio = this.ratio();
    const wait = REPORT_MS - (this.now() - this.last);
    if (wait > 0) {
      if (this.timer === undefined)
        this.timer = setTimeout(() => {
          this.timer = undefined;
          this.flush();
        }, wait);
      return;
    }
    this.last = this.now();
    this.emit({ ...this.p });
  }
}

/** A meter that tells nothing (a sync nobody watches). */
export const quietMeter = (): Meter => new Meter([], () => undefined);

/**
 * Counts a download's bytes as they arrive and says its length when it can be trusted. Content-Length counts the
 * bytes sent: with a Content-Encoding the body arrives decoded, larger, and a browser hides that header on a
 * cross-origin answer (`seesHeaders` false) unless the server exposes it. So the length is trusted when the answer shows
 * it was sent as it is (the header seen, identity), or when the body is a gzip file (it starts with gzip's magic: it was
 * not decoded on the way); never once more bytes arrive than it said.
 */
export function byteMeter(
  length: string | null,
  encoding: string | null,
  seesHeaders: boolean,
  report: (received: number, size?: number) => void,
): (chunk: Uint8Array) => void {
  const n = length && /^\s*\d+\s*$/.test(length) ? Number(length) : 0;
  const plain = seesHeaders && (!encoding || /^\s*identity\s*$/i.test(encoding));
  let size: number | undefined = n > 0 && plain ? n : undefined;
  let received = 0,
    first = true;
  return (chunk) => {
    if (first && chunk.length) {
      first = false;
      if (n > 0 && size === undefined && chunk[0] === 0x1f && chunk[1] === 0x8b) size = n;
    }
    received += chunk.length;
    if (size !== undefined && received > size) size = undefined;
    report(received, size);
  };
}
