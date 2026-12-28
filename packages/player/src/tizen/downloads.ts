// Films kept by a Samsung TV: the system's downloader (tizen.download) writes the file to the app's own folder, goes on
// from where it was paused, and works while the app is not on screen. What it is asked for is kept in localStorage,
// since it only knows its own numbers.
import type { DownloadEvent, DownloadFailure, DownloadJob, Downloads } from '../types';

/** The parts of Samsung's Download, Filesystem and SystemInfo APIs used here. */
interface Task {
  onprogress(task: number, received: number, total: number): void;
  onpaused(task: number): void;
  oncanceled(task: number): void;
  oncompleted(task: number, path: string): void;
  onfailed(task: number, error: { name?: string }): void;
}
export interface TizenDownloads {
  download: {
    start(request: unknown, on: Task): number;
    pause(task: number): void;
    resume(task: number): void;
    cancel(task: number): void;
    getState(task: number): 'QUEUED' | 'DOWNLOADING' | 'PAUSED' | 'CANCELED' | 'COMPLETED' | 'FAILED';
    getMIMEType(task: number): string;
    setListener(task: number, on: Task): void;
  };
  DownloadRequest: new (
    url: string,
    folder: string,
    name: string,
    network: 'ALL',
    headers: Record<string, string>,
  ) => unknown;
  filesystem: {
    createDirectory(path: string, parents: boolean, ok?: () => void, no?: () => void): void;
    deleteFile(path: string, ok: () => void, no: () => void): void;
    pathExists(path: string): boolean;
    toURI(path: string): string;
  };
  systeminfo: {
    getCapability(key: string): unknown;
    getPropertyValue(
      name: 'STORAGE',
      ok: (s: { units: Array<{ type: string; availableCapacity: number }> }) => void,
      no: () => void,
    ): void;
  };
}

const FOLDER = 'wgt-private/downloads';
const KEY = 'monktv.downloads';
const STOP_MAX_MS = 5000;

/** One film: the system's number for it, its file, what was received, and whether that is all. */
interface Kept {
  task: number;
  path: string;
  size: number;
  done?: boolean;
}

function attempt<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}

const REASON: Record<string, DownloadFailure> = {
  NotFoundError: 'not-found',
  QuotaExceededError: 'no-space',
  SecurityError: 'refused',
};

/** Undefined on a set without the Download API. */
export function tizenDownloads(tizen: TizenDownloads | undefined): Downloads | undefined {
  if (!tizen?.download || !attempt(() => tizen.systeminfo.getCapability('http://tizen.org/feature/download')))
    return undefined;
  const { download, filesystem } = tizen;
  const handlers = new Set<(e: DownloadEvent) => void>();
  const tell = (e: DownloadEvent): void => handlers.forEach((h) => h(e));
  const kept: Record<string, Kept> =
    attempt(() => JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Kept>) ?? {};
  const keep = (): void => void attempt(() => localStorage.setItem(KEY, JSON.stringify(kept)));
  const state = (k: Kept) => attempt(() => download.getState(k.task));
  const working = (k: Kept): boolean => {
    const s = state(k);
    return s === 'DOWNLOADING' || s === 'QUEUED';
  };

  /** The film whose events reach the app; `closed` answers a stop. */
  let run: { id: string; closed?: () => void } | undefined;
  const listen = (id: string): Task => {
    const k = kept[id]!;
    const mine = (f: () => void) => (): void => {
      if (kept[id] === k) f();
    };
    /** The connection is closed: a stop is answered, else `e` is told. */
    const over = (e?: DownloadEvent): void => {
      keep();
      if (run?.id !== id) return;
      const { closed } = run;
      run = undefined;
      if (closed) closed();
      else if (e) tell(e);
    };
    return {
      onprogress: (_t, received, total) =>
        mine(() => {
          k.size = received;
          if (run?.id === id && !run.closed) tell({ id, type: 'progress', received, ...(total > 0 ? { total } : {}) });
        })(),
      onpaused: mine(() => over()),
      oncanceled: mine(() => over()),
      oncompleted: mine(() => {
        const mime = attempt(() => download.getMIMEType(k.task)) ?? '';
        if (/^(text|image)\/|json|mpegurl|dash\+xml/i.test(mime)) {
          // A page or a playlist in place of the film.
          void drop(id);
          return over({ id, type: 'failed', reason: 'not-a-file' });
        }
        k.done = true;
        over({ id, type: 'done', size: k.size });
      }),
      onfailed: (_t, e) => mine(() => over({ id, type: 'failed', reason: REASON[e?.name ?? ''] ?? 'network' }))(),
    };
  };
  const drop = async (id: string): Promise<void> => {
    const k = kept[id];
    if (!k) return;
    delete kept[id];
    keep();
    attempt(() => download.cancel(k.task));
    await new Promise<void>((r) => {
      if (attempt(() => (filesystem.deleteFile(k.path, r, r), true)) !== true) r();
    });
  };
  // The one the system went on with while the app was closed.
  for (const id of Object.keys(kept)) {
    const k = kept[id]!;
    if (state(k) === 'COMPLETED') k.done = true;
    else if (working(k)) {
      run = { id };
      attempt(() => download.setListener(k.task, listen(id)));
    }
  }

  const stop = (): Promise<boolean> => {
    const r = run;
    if (!r) return Promise.resolve(true);
    const k = kept[r.id];
    return new Promise((resolve) => {
      const late = setTimeout(() => resolve(false), STOP_MAX_MS);
      r.closed = () => {
        clearTimeout(late);
        resolve(true);
      };
      if (!k || !working(k) || attempt(() => (download.pause(k.task), true)) !== true) {
        run = undefined;
        r.closed();
      }
    });
  };
  return {
    async start(job: DownloadJob) {
      await stop();
      const { id } = job;
      const old = kept[id];
      if (old && state(old) === 'PAUSED') {
        run = { id };
        attempt(() => download.setListener(old.task, listen(id)));
        if (attempt(() => (download.resume(old.task), true))) return;
      }
      await drop(id);
      const name = `${id}.${job.format === 'other' ? 'mp4' : job.format}`;
      const k: Kept = { task: -1, path: `${FOLDER}/${name}`, size: 0 };
      kept[id] = k;
      run = { id };
      attempt(() => filesystem.createDirectory(FOLDER, true));
      const request = attempt(() => new tizen.DownloadRequest(job.url, FOLDER, name, 'ALL', { ...job.headers }));
      k.task = request ? (attempt(() => download.start(request, listen(id))) ?? -1) : -1;
      keep();
      if (k.task >= 0) return;
      run = undefined;
      delete kept[id];
      keep();
      tell({ id, type: 'failed', reason: navigator.onLine ? 'refused' : 'network' });
    },
    stop,
    files: () =>
      Promise.resolve(
        Object.keys(kept).map((id) => {
          const k = kept[id]!;
          return {
            id,
            state: k.done ? ('done' as const) : working(k) ? ('running' as const) : ('part' as const),
            size: k.size,
          };
        }),
      ),
    async remove(ids) {
      if (run && ids.indexOf(run.id) >= 0) await stop();
      for (const id of ids) await drop(id);
    },
    url(id) {
      const k = kept[id];
      const uri = k?.done && attempt(() => filesystem.pathExists(k.path) && filesystem.toURI(k.path));
      // AVPlay opens a file by its path.
      return uri ? Promise.resolve(decodeURI(uri.replace(/^file:\/\//, ''))) : Promise.reject(new Error('not whole'));
    },
    free: () =>
      new Promise((resolve) => {
        const ask = attempt(() => {
          tizen.systeminfo.getPropertyValue(
            'STORAGE',
            ({ units }) => resolve(units.filter((u) => u.type === 'INTERNAL')[0]?.availableCapacity),
            () => resolve(undefined),
          );
          return true;
        });
        if (!ask) resolve(undefined);
      }),
    watch(h) {
      handlers.add(h);
      return () => handlers.delete(h);
    },
  };
}
