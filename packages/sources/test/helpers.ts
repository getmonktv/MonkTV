// Shared test setup: the IPTV mock, and a record of every kv write (credentials must never land there).
import { platform } from '@monktv/platform';
// @ts-ignore -- plain ESM module without types
import { startMock } from '../../../tests/iptv-mock/server.mjs';
import { addSource } from '../src/index';
import { spacing } from '../src/core/http';
import type { SourceEntry, SourceInput } from '../src/index';

export const U = 'u1',
  P = 'p@ss/1',
  PE = encodeURIComponent(P);

export interface Mock {
  url: string;
  url2: string;
  stats(): {
    apiByAction: Record<string, number>;
    streamOpens: number;
    byClass: Record<string, number>;
    requests: Array<{ cls: string; action?: string }>;
  };
  reset(): void;
  close(): Promise<void>;
  fixture(): {
    catalog: Record<string, (...a: number[]) => Record<string, unknown>> & {
      S: Record<string, number>;
      vod: { unique: number };
    };
  };
}

// Hosts are spaced 200 ms apart in the app; a sync of many requests would wait seconds here (core.test.ts checks it).
spacing.ms = 5;

export const startIptvMock = (): Promise<Mock> => startMock({ port: 0, port2: 0, httpsPort: false });

export const signal = (): AbortSignal => new AbortController().signal;

export async function add(input: SourceInput): Promise<SourceEntry> {
  const r = await addSource(input, signal());
  if (!('entry' in r)) throw new Error(`needs ${r.needs.join(',')}`);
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
