/// <reference types="node" />
// A Jellyfin library end to end: the real data host, plugin, resolver and store against the local mock server. It has no
// channels, no EPG, no account check and no provider limit.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createMemoryBackend } from '@monktv/catalog-store/memory';
// eslint-disable-next-line no-restricted-imports
import { jellyfinSource } from '@monktv/source-jellyfin';
import { jellyfinResolver } from '@monktv/source-jellyfin/resolver';
import type { BuildTarget, FetchLike, LessonStore, SourceDescriptor, SourcePlugin } from '@monktv/source-core';
// @ts-ignore untyped .mjs test helper
import { PASSWORD, USER, start } from '../../../../../tests/jellyfin-mock/server.mjs';
import { createDataClient } from './client';
import { createRpcClient, localPortPair } from './rpc';
import { createDataHost } from './worker-main';

const TARGET: BuildTarget = { id: 'web', liveFormats: ['m3u8'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
let jf: { url: string; close(): Promise<void> };
beforeAll(async () => { jf = await start({ movies: 60, series: 3 }) as typeof jf; });
afterAll(() => jf.close());

it('sign-in, library, details and direct play; the password is not kept and a mistyped one can be corrected at once', async () => {
  const backend = createMemoryBackend();
  const [ui, side] = localPortPair();
  const requests: string[] = [];
  const fetchLike: FetchLike = (url, init) => { requests.push(`${init?.method ?? 'GET'} ${url}`); return fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>; };
  createDataHost({
    plugins: { target: TARGET, loadSource: () => Promise.resolve(jellyfinSource as SourcePlugin) },
    descriptors: [jellyfinSource as unknown as SourceDescriptor], inBuild: new Set(['jellyfin']), openBackend: () => Promise.resolve(backend),
    memoryBackend: createMemoryBackend, fetch: fetchLike, loadEpgAddon: () => Promise.reject(new Error('no EPG here')), thread: 'worker',
    routerPolicy: { minSpacingMs: 0 },
  }).serve(side);
  const prefs = new Map<string, string>();
  const data = createDataClient({
    boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'worker' as const }),
    prefs: { get: (k) => prefs.get(k), set: (k, v) => { prefs.set(k, v); } },
  });
  const add = (pass: string) => data.addSource({ fields: { jellyfinUrl: jf.url, jellyfinUser: USER as string, jellyfinPassword: pass } });

  expect(await add('wrong')).not.toHaveProperty('record');
  const added = await add(PASSWORD as string);
  expect(added).toHaveProperty('record');
  const source = data.activeSource()!;
  await expect.poll(() => [data.section(source, 'movie')?.count, data.section(source, 'series')?.count, data.sync.status().phase], { timeout: 10_000 })
    .toEqual([expect.any(Number), 3, 'idle']);
  expect(data.section(source, 'movie')!.count).toBeGreaterThan(30);
  expect(data.section(source, 'live')?.count ?? 0).toBe(0);

  const row = await data.row(source, 'movie', 0);
  expect(await data.detail(row.ref)).toMatchObject({ ref: row.ref });
  const cfg = await data.playCfg(source);
  expect(cfg).toMatchObject({ plugin: 'jellyfin', unlimited: true });
  expect([cfg.canAdmit, cfg.account?.startsWith('jellyfin:')]).toEqual([undefined, true]);
  const before = requests.length;
  const lessons: LessonStore = { get: () => undefined, set: () => undefined };
  const play = await jellyfinResolver.resolve({ ref: row.ref, row }, { cfg: cfg.cfg as never, target: TARGET, lessons, signal: new AbortController().signal });
  expect(String(play.url)).toContain('static=true');
  expect(requests.length).toBe(before); // resolving asks the server nothing

  const saved = JSON.stringify([Array.from(backend.kvMap), Array.from(backend.secretMap), Array.from(prefs)]);
  expect(saved).not.toContain(JSON.stringify(PASSWORD).slice(1, -1));
  const pub = JSON.stringify([Array.from(backend.kvMap), Array.from(prefs)]);
  expect(pub).not.toContain((cfg.cfg as { token: string }).token);
  expect(requests.some((r) => /transcod|master\.m3u8|main\.m3u8/i.test(r))).toBe(false);
}, 15_000);
