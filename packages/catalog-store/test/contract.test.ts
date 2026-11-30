import 'fake-indexeddb/auto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createIdbBackend } from '../src/idb';
import { createMemoryBackend } from '../src/memory';
import { createSecureStoreSecrets, createSqliteBackend } from '../src/sqlite';
import { CASES, runContract } from './contract';
import { ShimDatabase } from './expo-sqlite-shim';
import { FakeSecureStore } from './secure-store-fake';

const dir = mkdtempSync(join(tmpdir(), 'catalog-contract-'));
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('store contract', () => {
  for (const [label, make] of [
    ['./memory', async () => createMemoryBackend()],
    ['./idb (fake-indexeddb)', (n: string) => createIdbBackend({ name: `vitest-${n}-${Math.random().toString(36).slice(2)}` })],
    ['./sqlite (node:sqlite)', (n: string) => createSqliteBackend(new ShimDatabase(join(dir, `${n}.db`)), { secrets: createSecureStoreSecrets(new FakeSecureStore()) })],
  ] as const) {
    it(`${label}: ${Object.keys(CASES).length} cases`, async () => {
      const res = await runContract(make as (n: string) => Promise<never>, label.replace(/\W/g, ''));
      const failed = res.filter((r) => !r.ok);
      expect(failed.map((f) => `${f.name}: ${f.error}`)).toEqual([]);
    }, 30_000);
  }
});
