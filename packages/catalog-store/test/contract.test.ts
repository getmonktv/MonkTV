import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createIdbBackend } from '../src/idb';
import { createMemoryBackend } from '../src/memory';
import { CASES, runContract } from './contract';

describe('store contract', () => {
  for (const [label, make] of [
    ['./memory', async () => createMemoryBackend()],
    ['./idb (fake-indexeddb)', (n: string) => createIdbBackend({ name: `vitest-${n}-${Math.random().toString(36).slice(2)}` })],
  ] as const) {
    it(`${label}: ${Object.keys(CASES).length} cases`, async () => {
      const res = await runContract(make as (n: string) => Promise<never>, label.replace(/\W/g, ''));
      const failed = res.filter((r) => !r.ok);
      expect(failed.map((f) => `${f.name}: ${f.error}`)).toEqual([]);
    }, 30_000);
  }
});
