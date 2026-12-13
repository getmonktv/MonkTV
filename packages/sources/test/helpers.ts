// Shared test setup: the IPTV mock, and a record of every kv write (credentials must never land there).
import { platform } from '@monktv/platform';
import { startMock, type IptvMock } from '../../../tests/iptv-mock/server.ts';
import { addSource } from '../src/index';
import { spacing } from '../src/core/http';
import { kvEachPage } from '../src/core/store';
import type { SourceEntry, SourceInput } from '../src/index';

export const U = 'u1',
  P = 'p@ss/1',
  PE = encodeURIComponent(P);

export type Mock = IptvMock;

// Hosts are spaced 200 ms apart in the app; a sync of many requests would wait seconds here (core.test.ts checks it).
spacing.ms = 5;

export const startIptvMock = (): Promise<Mock> => startMock({ port: 0, port2: 0, httpsPort: false });

export const signal = (): AbortSignal => new AbortController().signal;

export async function add(input: SourceInput): Promise<SourceEntry> {
  const r = await addSource(input, signal());
  if (!('entry' in r)) throw new Error('needs' in r ? `needs ${r.needs.join(',')}` : 'a twin');
  return r.entry;
}

/** Every value written to kv, as stored. */
export const kvWrites: string[] = [];
const set = platform.kv.set.bind(platform.kv);
platform.kv.set = (key: string, value: unknown) => {
  kvWrites.push(`${key}=${value instanceof Uint8Array ? '' : JSON.stringify(value)}`);
  return set(key, value);
};

export const leaked = (): string[] =>
  kvWrites.filter((w) => w.indexOf(P) >= 0 || w.indexOf(PE) >= 0 || w.indexOf('p%40ss') >= 0);

/** Every channel of a source's stored list, read page by page (tests only: the app reads the pages it shows). */
export async function allChannels(
  src: { channels?(signal: AbortSignal): Promise<import('../src/index').ChannelList | undefined> },
  signal = new AbortController().signal,
): Promise<import('../src/index').Channel[]> {
  const list = await src.channels!(signal);
  const out: import('../src/index').Channel[] = [];
  for (let i = 0; list && i < list.count; i++) out.push((await list.read(i))!);
  return out;
}

/** A stored list whole, undefined when none was stored completely (tests only: the app reads it page by page). */
export async function kvGetRows<T>(id: string, name: string): Promise<T[] | undefined> {
  let rows: T[] = [];
  const g = await kvEachPage<T>(id, name, (page, i) => {
    rows = (i === 0 ? [] : rows).concat(page);
  });
  return g === undefined ? undefined : rows;
}
