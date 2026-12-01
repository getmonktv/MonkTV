// Ingest of more than one batch into the real catalogue store (the store is only used here, never changed).
import { describe, expect, it } from 'vitest';
import type { MediaKind, SyncSession } from '@monktv/source-core';
import { INGEST_LIMITS } from '@monktv/source-core';
import { createCatalogStore } from '../../catalog-store/src/index';
import { createMemoryBackend } from '../../catalog-store/src/memory';
import { m3uSource } from '../src/index';
import { chunkFetch, ctxFor, never, runSync } from './helpers';

const PER_GROUP = 500, GROUPS = 5;
const PATH: Record<MediaKind, string> = { live: 'live', movie: 'movie', series: 'series' };

/** GROUPS groups of PER_GROUP rows, in order: later groups first appear after the first batch (1,000 rows). */
function playlist(kind: MediaKind): string {
  const out = ['#EXTM3U'];
  for (let i = 0; i < GROUPS * PER_GROUP; i++) {
    const g = Math.floor(i / PER_GROUP);
    out.push(`#EXTINF:-1 group-title="${kind} G${g}",${kind === 'series' ? `Show ${i} S01E01` : `Item ${i}`}`);
    out.push(`http://media.example.test/${PATH[kind]}/x/item-${i}.ts`);
  }
  return out.join('\n');
}

describe('several batches into the catalogue store', () => {
  it.each<MediaKind>(['live', 'movie', 'series'])('%s: every group once, with its own rows, also in groups that appear late', async (kind) => {
    const store = createCatalogStore(createMemoryBackend(), { deviceClass: 'desktop', now: () => Date.UTC(2026, 10, 30) });
    await store.open();
    const w = store.writer('src_m3u', [kind]);
    const session: SyncSession = m3uSource.open({ text: playlist(kind) }, ctxFor(chunkFetch(() => [])));
    await session.sync([kind], w, { signal: never, paused: () => false, limits: INGEST_LIMITS.desktop });
    await w.commit();
    const sec = store.snapshot('src_m3u')![kind]!;
    expect(sec.count).toBe(GROUPS * PER_GROUP);
    expect(sec.categories.map((c) => [c.rid, c.order])).toEqual(Array.from({ length: GROUPS }, (_, g) => [`${kind} G${g}`, g]));
    for (let g = 0; g < GROUPS; g++) {
      expect(Array.from(sec.members(g))).toEqual(Array.from({ length: PER_GROUP }, (_, i) => g * PER_GROUP + i));
    }
  });

  it('a group is sent once, before its first row', async () => {
    const r = await runSync({ text: playlist('live') }, chunkFetch(() => []), { kinds: ['live'] });
    expect(r.batches.live).toEqual([1000, 1000, 500]);
    expect(r.catCalls.live).toBe(3);
    expect(r.cats.live!.map((c) => c.rid)).toEqual(['live G0', 'live G1', 'live G2', 'live G3', 'live G4']);
  });
});
