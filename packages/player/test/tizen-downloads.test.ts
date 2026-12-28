import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tizenDownloads, type TizenDownloads } from '../src/tizen/downloads';
import type { DownloadEvent, DownloadJob } from '../src/types';

type Listener = Parameters<TizenDownloads['download']['start']>[1];
type State = ReturnType<TizenDownloads['download']['getState']>;

/** The set's downloader, which outlives the app. */
function tv() {
  const tasks: Array<{ state: State; on: Listener }> = [];
  const log: string[] = [];
  const api: TizenDownloads = {
    download: {
      start(_request, on) {
        log.push('start');
        return tasks.push({ state: 'DOWNLOADING', on }) - 1;
      },
      pause(n) {
        log.push('pause');
        tasks[n]!.state = 'PAUSED';
        void Promise.resolve().then(() => tasks[n]!.on.onpaused(n));
      },
      resume(n) {
        log.push('resume');
        tasks[n]!.state = 'DOWNLOADING';
      },
      cancel: () => undefined,
      getState: (n) => tasks[n]!.state,
      getMIMEType: () => 'video/mp4',
      setListener: (n, on) => void (tasks[n]!.on = on),
    },
    DownloadRequest: class {},
    filesystem: {
      createDirectory: () => undefined,
      deleteFile(path, ok) {
        log.push(`delete ${path}`);
        ok();
      },
      pathExists: () => true,
      toURI: (path) => `file:///opt/my%20app/${path}`,
    },
    systeminfo: {
      getCapability: () => true,
      getPropertyValue: (_n, ok) => ok({ units: [{ type: 'INTERNAL', availableCapacity: 7 }] }),
    },
  };
  return { api, tasks, log };
}
const job = (id: string): DownloadJob => ({ id, url: 'http://x/1.mp4', format: 'mp4', name: 'n', mobileData: true });

describe('Downloads on Tizen', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => kept.set(k, v),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pauses, goes on from there, and the whole file has a path AVPlay opens', async () => {
    const { api, tasks, log } = tv();
    const d = tizenDownloads(api)!;
    const told: DownloadEvent[] = [];
    d.watch((e) => told.push(e));
    await d.start(job('a'));
    tasks[0]!.on.onprogress(0, 10, 20);
    expect(await d.stop()).toBe(true);
    expect(await d.files()).toEqual([{ id: 'a', state: 'part', size: 10 }]);
    await d.start(job('a'));
    expect(log).toEqual(['start', 'pause', 'resume']);
    await expect(d.url('a')).rejects.toThrow();
    tasks[0]!.on.onprogress(0, 20, 20);
    tasks[0]!.state = 'COMPLETED';
    tasks[0]!.on.oncompleted(0, '');
    expect(told.map((e) => e.type)).toEqual(['progress', 'progress', 'done']);
    expect(await d.url('a')).toBe('/opt/my app/wgt-private/downloads/a.mp4');
    expect(await d.free()).toBe(7);
    await d.remove(['a']);
    expect(await d.files()).toEqual([]);
  });

  it('finds what the set went on with while the app was closed', async () => {
    const { api, tasks } = tv();
    await tizenDownloads(api)!.start(job('a'));
    const again = tizenDownloads(api)!;
    expect(await again.files()).toEqual([{ id: 'a', state: 'running', size: 0 }]);
    const told: DownloadEvent[] = [];
    again.watch((e) => told.push(e));
    tasks[0]!.on.onfailed(0, { name: 'NetworkError' });
    expect(told).toEqual([{ id: 'a', type: 'failed', reason: 'network' }]);
  });

  it('is not there without the Download API', () => {
    expect(tizenDownloads(undefined)).toBeUndefined();
  });
});
