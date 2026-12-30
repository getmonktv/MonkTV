import { describe, expect, it, vi } from 'vitest';
import type { Catalog, Title } from '@monktv/catalog';
import type { DownloadEvent, DownloadJob, Downloads as Files } from '@monktv/player/types';
import { SourceError, type Candidate, type Source } from '@monktv/sources';
import { createDownloads, type Download, type DownloadsDeps } from '../src/play/downloads';
import type { SavedPages } from '../src/state/saved';
import type { UserStore } from '../src/state/user';
import { downloadRows } from '../src/screens/library/model';
import { formatSize } from '../src/i18n';
import { testKv } from './kv';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
const film = (id: string): Title => ({ id, type: 'movie', name: id });
const GB = 1e9;

/** A device: what it was asked for, one file at a time, and `emit` for what its writer tells. */
function device() {
  const log: string[] = [];
  let watcher: (e: DownloadEvent) => void = () => undefined;
  let running: DownloadJob | undefined;
  const files: Files = {
    async start(job) {
      expect(running, 'one at a time').toBeUndefined();
      running = job;
      log.push(`start ${job.url}`);
    },
    async stop() {
      if (running) log.push('stop');
      running = undefined;
      return true;
    },
    files: async () => [],
    async remove(ids) {
      log.push(`remove ${ids.length}`);
    },
    url: async (id) => `file:///${id}`,
    free: async () => 100 * GB,
    watch(h) {
      watcher = h;
      return () => undefined;
    },
  };
  const emit = async (e: { type: 'done'; size: number } | { type: 'failed'; reason: 'not-found' | 'network' }) => {
    const id = running!.id;
    running = undefined;
    watcher({ id, ...e });
    await settle();
  };
  return { files, log, emit, now: () => running };
}

const source = (id: string, keys: string[]): Source =>
  ({
    entry: { id, name: id },
    async stream(key: string) {
      return { url: `http://${id}/${key}`, format: 'mp4', live: false };
    },
    keys,
  }) as unknown as Source;

function make(over: Partial<DownloadsDeps> = {}, sources = [source('a', ['one', 'two'])]) {
  const dev = device();
  const kv = testKv();
  const store = createDownloads(
    {
      files: dev.files,
      kv,
      pages: { get: async () => undefined, keep: async () => undefined, drop: async () => undefined } as SavedPages,
      user: { get: () => undefined } as unknown as UserStore,
      profile: () => 'me',
      catalog: () => ({ knownTitle: () => undefined }) as unknown as Catalog,
      support: () => 'yes',
      sources: async () => sources,
      source: async (id) => sources.find((s) => s.entry.id === id),
      async findAll(list, _q, _s, on) {
        for (const s of list) {
          const { keys } = s as unknown as { keys: string[] };
          on(s, { candidates: keys.map((key) => ({ key, sure: true, name: key }) as unknown as Candidate) } as never);
        }
      },
      subtitles: async () => [],
      languages: () => [],
      readSubtitle: async () => '',
      pick: () => ({ qualityFilters: [] }) as never,
      checkInUse: () => true,
      blocked: () => undefined,
      mobileData: () => false,
      beforeStart: async () => undefined,
      ...over,
    },
    (l) => l ?? '',
  );
  const items = (): Array<[string, Download['state'], Download['why']]> =>
    store.getState().items.map((x) => [x.title.id, x.state, x.why]);
  return { ...dev, kv, store, items };
}

describe('Downloads', () => {
  it('saves one at a time, in the order asked', async () => {
    const t = make();
    await t.store.load();
    t.store.add(film('x'));
    t.store.add(film('y'));
    await settle();
    expect(t.items()).toEqual([
      ['x', 'saving', undefined],
      ['y', 'queued', undefined],
    ]);
    await t.emit({ type: 'done', size: 5 });
    expect(t.items().map((x) => x[1])).toEqual(['done', 'saving']);
    expect(await (await t.store.saved('x'))!.stream()).toMatchObject({
      live: false,
      format: 'mp4',
    });
    expect(t.store.saved('y')).toBeUndefined();
  });

  it('says how many are left, and none while something streams', async () => {
    const t = make();
    const left: string[] = [];
    t.files.left = (n, name) => void left.push(`${n} ${name}`);
    await t.store.load();
    t.store.add(film('x'));
    t.store.add(film('y'));
    await settle();
    await t.emit({ type: 'done', size: 5 });
    await t.store.hold();
    t.store.release();
    await settle();
    await t.emit({ type: 'done', size: 5 });
    expect(left).toEqual(['1 x', '2 x', '1 y', '0 ', '1 y', '0 ']);
  });

  it('its connection is closed before a stream opens, and it goes on after', async () => {
    const t = make();
    await t.store.load();
    t.store.add(film('x'));
    await settle();
    await t.store.hold();
    expect(t.log).toEqual(['start http://a/one', 'stop']);
    expect(t.items()[0]![1]).toBe('queued');
    expect(t.store.getState().waits).toBe('stream');
    // Asked for while something plays: it waits too.
    t.store.add(film('y'));
    await settle();
    expect(t.log.length).toBe(2);
    t.store.release();
    await settle();
    expect(t.log[2]).toBe('start http://a/one');
  });

  it('a file that is not there: the next one, then the reason', async () => {
    const t = make();
    await t.store.load();
    t.store.add(film('x'));
    await settle();
    await t.emit({ type: 'failed', reason: 'not-found' });
    expect(t.now()?.url).toBe('http://a/two');
    await t.emit({ type: 'failed', reason: 'not-found' });
    expect(t.items()).toEqual([['x', 'failed', 'not-found']]);
  });

  it('no network, or only mobile data: it waits, and goes on by itself', async () => {
    let blocked: 'offline' | 'wifi' | undefined;
    const t = make({ blocked: () => blocked });
    await t.store.load();
    t.store.add(film('x'));
    await settle();
    blocked = 'offline';
    await t.emit({ type: 'failed', reason: 'network' });
    expect(t.items()[0]![1]).toBe('queued');
    blocked = 'wifi';
    t.store.connection();
    await settle();
    expect(t.store.getState().waits).toBe('wifi');
    expect(t.now()).toBeUndefined();
    blocked = undefined;
    t.store.connection();
    await settle();
    expect(t.now()?.url).toBe('http://a/one');
  });

  it('a source that did not answer is no file missing: it is asked again by itself', async () => {
    vi.useFakeTimers();
    let down = true;
    const t = make({
      async findAll(list, _q, _s, on) {
        on(list[0]!, down ? { error: new SourceError('unreachable', '') } : { candidates: [] });
      },
    });
    await t.store.load();
    t.store.add(film('x'));
    t.store.add(film('y'));
    await settle();
    expect(t.items().map((x) => x[2])).toEqual(['network', 'network']);
    down = false;
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(t.items().map((x) => x[2])).toEqual(['no-source', 'no-source']);
    vi.useRealTimers();
  });

  it('shown anew by the system, the app keeps one list', async () => {
    const t = make();
    await t.store.load();
    t.store.add(film('x'));
    await settle();
    await t.store.load();
    expect(t.items()).toHaveLength(1);
  });

  it('keeps 500 MB free', async () => {
    const t = make();
    t.files.free = async () => 1 * GB;
    await t.store.load();
    t.store.add(film('x'), undefined, {
      source: source('a', ['big']),
      candidate: { key: 'big', sure: true, sizeBytes: 0.6 * GB } as unknown as Candidate,
    });
    await settle();
    expect(t.items()).toEqual([['x', 'failed', 'no-space']]);
    expect(t.now()).toBeUndefined();
  });

  it('after a restart: a whole file is done, a part goes on, a file nobody asked for goes', async () => {
    const t = make();
    const x = { profile: 'me', at: 1, received: 0, state: 'saving' };
    await t.kv.set('app:downloads', [
      { ...x, id: '1', key: 'x', title: film('x') },
      { ...x, id: '2', key: 'y', title: film('y') },
    ]);
    t.files.files = async () => [
      { id: '1', state: 'done', size: 9 },
      { id: '2', state: 'part', size: 4 },
      { id: '3', state: 'done', size: 4 },
    ];
    await t.store.load();
    await settle();
    expect(t.items().map((i) => i[1])).toEqual(['done', 'saving']);
    expect(t.store.getState().items.map((i) => i.received)).toEqual([9, 4]);
    expect(t.log[0]).toBe('remove 1');
  });

  it('deleting the one that runs closes it, and the next starts', async () => {
    const t = make();
    await t.store.load();
    t.store.add(film('x'));
    t.store.add(film('y'));
    await settle();
    await t.store.remove([t.store.getState().items[0]!.id]);
    await settle();
    expect(t.log).toEqual(['start http://a/one', 'stop', 'remove 1', 'start http://a/one']);
    expect(t.items()).toEqual([['y', 'saving', undefined]]);
  });

  it('another profile does not see it', async () => {
    let me = 'me';
    const t = make({ profile: () => me });
    await t.store.load();
    t.store.add(film('x'));
    await settle();
    await t.emit({ type: 'done', size: 5 });
    me = 'other';
    expect(t.store.saved('x')).toBeUndefined();
  });
});

it('the Library: the title asked for last first, its episodes in order', () => {
  const ep = (id: string, at: number, episode: number) => ({ title: film(id), at, season: 1, episode }) as Download;
  expect(
    downloadRows([ep('old', 1, 1), ep('new', 5, 2), ep('new', 4, 1)]).map((x) => `${x.title.id}${x.episode}`),
  ).toEqual(['new1', 'new2', 'old1']);
});

it('sizes', () => {
  expect([formatSize(0, 'en'), formatSize(839.6e6, 'en'), formatSize(12.34e9, 'it')]).toEqual([
    '0 MB',
    '840 MB',
    '12,3 GB',
  ]);
});
