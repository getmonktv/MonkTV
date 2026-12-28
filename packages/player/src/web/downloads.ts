// Films kept by a browser: the page reads the file and writes it to its own private storage (OPFS), in parts, so a stop
// or a closed page loses at most the part being written and nothing is ever copied; the parts together are one Blob,
// which the <video> element seeks in like any file. Needs https (or localhost) and a server that lets pages read it.
import { httpError, notMedia } from '../gate';
import type { DownloadEvent, DownloadFailure, DownloadJob, Downloads } from '../types';

const PART = 32 * 1024 * 1024;
/** Its content is the file's MIME type: the file is whole. */
const DONE = 'done';
const MIME: Record<string, string> = { mp4: 'video/mp4', mkv: 'video/x-matroska', ts: 'video/mp2t' };
/** Bytes a request must give before another goes on from there. */
const ENOUGH = 65536;
const TELL_MS = 1000;

/** The provider's connection shared by the tabs (slot.ts): a download takes it only when free. */
interface Turn {
  borrow(): Promise<boolean>;
  release(): void;
}

class Failure extends Error {
  readonly reason: DownloadFailure;
  constructor(reason: DownloadFailure) {
    super(reason);
    this.reason = reason;
  }
}

/** `running`: the slot is this download's (index.ts asks before it releases it). */
export interface WebDownloads extends Downloads {
  readonly running: boolean;
  /** Another tab opened a stream: this one's download ends, as refused. */
  taken(): Promise<void>;
}

/** Undefined where the browser has no private storage a page can write to. */
export function webDownloads(turn: Turn): WebDownloads | undefined {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage?.getDirectory ||
    typeof FileSystemFileHandle === 'undefined' ||
    !('createWritable' in FileSystemFileHandle.prototype)
  )
    return undefined;
  const handlers = new Set<(e: DownloadEvent) => void>();
  const tell = (e: DownloadEvent): void => handlers.forEach((h) => h(e));
  let run: { id: string; ctl: AbortController; over: Promise<void> } | undefined;

  const root = async (): Promise<FileSystemDirectoryHandle> =>
    (await navigator.storage.getDirectory()).getDirectoryHandle('downloads', { create: true });
  /** The parts of `dir` in order, and its MIME type once whole. */
  const read = async (dir: FileSystemDirectoryHandle): Promise<{ parts: File[]; mime?: string }> => {
    const parts: File[] = [];
    let mime: string | undefined;
    for await (const h of dir.values()) {
      if (!(h instanceof FileSystemFileHandle)) continue;
      const f = await h.getFile();
      if (h.name === DONE) mime = await f.text();
      else if (/^\d+$/.test(h.name)) parts[Number(h.name)] = f;
    }
    return { parts, mime };
  };
  const sizeOf = (parts: readonly File[]): number => parts.reduce((n, f) => n + f.size, 0);
  const clear = async (dir: FileSystemDirectoryHandle): Promise<void> => {
    const names: string[] = [];
    for await (const h of dir.values()) names.push(h.name);
    for (const n of names) await dir.removeEntry(n);
  };

  /** One request, from what is saved to the end or a drop: how much it gave, and whether the file is whole. */
  async function fetchRest(job: DownloadJob, dir: FileSystemDirectoryHandle, signal: AbortSignal) {
    let { parts } = await read(dir);
    let at = sizeOf(parts);
    const res = await fetch(job.url, {
      headers: at ? { Range: `bytes=${at}-` } : {},
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
    }).catch(() => {
      if (signal.aborted) throw signal.reason;
      // Refused by the browser itself (CORS, http in https), or no network: the browser says the same for both.
      throw new Failure(navigator.onLine ? 'browser' : 'network');
    });
    if (res.status === 416 && at) {
      await clear(dir);
      return { gave: ENOUGH, whole: false };
    }
    if (!res.ok || !res.body) {
      const { reason } = httpError(res.status);
      throw new Failure(reason === 'refused' || reason === 'not-found' ? reason : 'network');
    }
    const type = res.headers.get('content-type');
    if (notMedia('other', type) || /mpegurl|dash\+xml/i.test(type ?? '')) {
      void res.body.cancel();
      throw new Failure('not-a-file');
    }
    // The server starts over: so does the file.
    if (at && res.status !== 206) {
      await clear(dir);
      parts = [];
      at = 0;
    }
    const length = Number(res.headers.get('content-length')) || 0;
    const total = length ? at + length : undefined;
    const from = at;
    let n = parts.length;
    let told = 0;
    const reader = res.body.getReader();
    let out: FileSystemWritableFileStream | undefined;
    let inPart = 0;
    const close = async (): Promise<void> => {
      const o = out;
      out = undefined;
      await o?.close();
    };
    let whole = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          whole = total === undefined || at >= total;
          break;
        }
        if (!out) {
          out = await (await dir.getFileHandle(String(n++), { create: true })).createWritable();
          inPart = 0;
        }
        await out.write(value);
        at += value.length;
        inPart += value.length;
        if (inPart >= PART) await close();
        if (Date.now() - told >= TELL_MS) {
          told = Date.now();
          tell({ id: job.id, type: 'progress', received: at, ...(total ? { total } : {}) });
        }
      }
    } catch (e) {
      if ((e as Error).name === 'QuotaExceededError') throw new Failure('no-space');
      if (signal.aborted) throw e;
      // The connection broke: what came is kept.
    } finally {
      await close().catch(() => undefined);
      void reader.cancel().catch(() => undefined);
    }
    return { gave: at - from, whole };
  }

  async function save(job: DownloadJob, signal: AbortSignal): Promise<void> {
    const dir = await (await root()).getDirectoryHandle(job.id, { create: true });
    for (;;) {
      const { gave, whole } = await fetchRest(job, dir, signal);
      if (whole) break;
      if (gave < ENOUGH || !navigator.onLine) throw new Failure('network');
    }
    const { parts } = await read(dir);
    if (!sizeOf(parts)) throw new Failure('not-a-file');
    const mark = await (await dir.getFileHandle(DONE, { create: true })).createWritable();
    await mark.write(MIME[job.format] ?? '');
    await mark.close();
    tell({ id: job.id, type: 'done', size: sizeOf(parts) });
  }

  const end = async (why?: Failure): Promise<void> => {
    const r = run;
    r?.ctl.abort(why);
    await r?.over;
  };
  const stop = async (): Promise<boolean> => {
    await end();
    return true;
  };
  return {
    get running() {
      return !!run;
    },
    async start(job) {
      await stop();
      // Kept when the device runs low, where the browser grants it.
      void navigator.storage.persist?.().catch(() => false);
      const ctl = new AbortController();
      const me = {
        id: job.id,
        ctl,
        over: (async () => {
          if (Object.keys(job.headers ?? {}).length || (location.protocol === 'https:' && /^http:/i.test(job.url)))
            throw new Failure('browser');
          if (!(await turn.borrow())) throw new Failure('refused');
          await save(job, ctl.signal);
        })().then(
          () => undefined,
          (e) => {
            const why: unknown = ctl.signal.aborted ? ctl.signal.reason : e;
            if (why instanceof Failure) tell({ id: job.id, type: 'failed', reason: why.reason });
            else if (!ctl.signal.aborted) tell({ id: job.id, type: 'failed', reason: 'network' });
          },
        ),
      };
      run = me;
      void me.over.then(() => {
        if (run !== me) return;
        run = undefined;
        turn.release();
      });
    },
    stop,
    taken: () => end(new Failure('refused')),
    async files() {
      const out: Awaited<ReturnType<Downloads['files']>> = [];
      for await (const h of (await root()).values()) {
        if (!(h instanceof FileSystemDirectoryHandle)) continue;
        const { parts, mime } = await read(h);
        out.push({
          id: h.name,
          state: run?.id === h.name ? 'running' : mime === undefined ? 'part' : 'done',
          size: sizeOf(parts),
        });
      }
      return out;
    },
    async remove(ids) {
      if (run && ids.indexOf(run.id) >= 0) await stop();
      const dir = await root();
      for (const id of ids) await dir.removeEntry(id, { recursive: true }).catch(() => undefined);
    },
    async url(id) {
      const { parts, mime } = await read(await (await root()).getDirectoryHandle(id));
      if (mime === undefined) throw new Error('not whole');
      return URL.createObjectURL(new Blob(parts, { type: mime }));
    },
    async free() {
      const { quota, usage } = await navigator.storage.estimate();
      return quota === undefined ? undefined : Math.max(0, quota - (usage ?? 0));
    },
    watch(h) {
      handlers.add(h);
      return () => handlers.delete(h);
    },
  };
}
