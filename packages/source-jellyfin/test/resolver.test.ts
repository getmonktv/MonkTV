import { describe, expect, it } from 'vitest';
import { Ext, createLessonStore, createMemoryKv } from '@monktv/source-core';
import type { BuildTarget, PlayRequest } from '@monktv/source-core';
import { jellyfinResolver } from '../src/resolver';
import type { JellyfinCfg } from '../src/descriptor';
import { ANDROID, NEVER, WEB } from './helpers';

const CFG: JellyfinCfg = { base: 'https://media.example.invalid/jelly fin/', token: 'to&k=en/1', userId: 'user1', deviceId: 'tuo-abc' };
const ctx = (cfg: JellyfinCfg = CFG, target: BuildTarget = WEB) =>
  ({ cfg, target, lessons: createLessonStore(createMemoryKv()), signal: NEVER });
const film = (rid: string, ext: number, more: Partial<PlayRequest> = {}): PlayRequest => {
  const ref = { source: 'src_a', kind: 'movie' as const, rid };
  return { ref, row: { ref, name: 'Film', ext }, ...more };
};

describe('jellyfin resolver', () => {
  it('a film: the static stream of its own file, encoded, with the sub-path, the token and nothing else', async () => {
    const s = await jellyfinResolver.resolve(film('a/b c', Ext.mkv), ctx());
    expect(s.url).toBe('https://media.example.invalid/jelly fin/Videos/a%2Fb%20c/stream?static=true&mediaSourceId=a%2Fb%20c&ApiKey=to%26k%3Den%2F1');
    expect(s).toMatchObject({ id: 'src_a|movie|a/b c', live: false, mimeType: 'video/x-matroska', hints: { filename: 'a/b c.mkv' }, metadata: { title: 'Film' } });
    expect(s.headers).toBeUndefined();
    expect(s.refresh).toBeUndefined();
    const q = Array.from(new URL(s.url).searchParams.keys());
    expect(q).toEqual(['static', 'mediaSourceId', 'ApiKey']);
  });
  it('native: the token is in the header and not in the URL', async () => {
    const s = await jellyfinResolver.resolve(film('f1', Ext.mp4), ctx(CFG, ANDROID));
    expect(s.url).toBe('https://media.example.invalid/jelly fin/Videos/f1/stream?static=true&mediaSourceId=f1');
    expect(s.headers).toEqual({ Authorization: 'MediaBrowser Client="MonkTV", Device="android", DeviceId="tuo-abc", Version="0.1.0", Token="to%26k%3Den%2F1"' });
  });
  it('an episode plays its own item', async () => {
    const ref = { source: 'src_a', kind: 'series' as const, rid: 's1' };
    const s = await jellyfinResolver.resolve({ ref, row: { ref, name: 'Show', ext: 0 }, episode: { rid: 'e9', ext: Ext.avi } }, ctx());
    expect(s.url).toContain('/Videos/e9/stream?static=true&mediaSourceId=e9&');
    expect(s).toMatchObject({ id: 'src_a|series|s1|e|e9', hints: { filename: 'e9.avi' } });
    await expect(jellyfinResolver.resolve({ ref, row: { ref, name: 'Show', ext: 0 } }, ctx())).rejects.toThrow(/episode/);
  });
  it('the container of the detail wins; an unknown one gives no hint', async () => {
    const r = film('f1', Ext.other);
    expect((await jellyfinResolver.resolve(r, ctx())).hints).toBeUndefined();
    expect((await jellyfinResolver.resolve(r, ctx())).mimeType).toBeUndefined();
    expect(await jellyfinResolver.resolve({ ...r, row: { ...r.row, containerExt: Ext.mp4 } }, ctx())).toMatchObject({ mimeType: 'video/mp4', hints: { filename: 'f1.mp4' } });
  });
  it('refuses an alternate, live, catch-up and a missing sign-in; no error names the token', async () => {
    const bad = [
      jellyfinResolver.resolve(film('f1', Ext.mp4, { alternate: true }), ctx()),
      jellyfinResolver.resolve(film('f1', Ext.mp4, { catchup: { start: 1, durationSec: 60 } }), ctx()),
      jellyfinResolver.resolve({ ...film('f1', 0), ref: { source: 'src_a', kind: 'live', rid: 'x' } }, ctx()),
      jellyfinResolver.resolve(film('f1', 0), ctx({ base: CFG.base })),
    ];
    for (const r of await Promise.allSettled(bad)) {
      expect(r.status).toBe('rejected');
      expect(String((r as PromiseRejectedResult).reason)).not.toContain(CFG.token);
    }
  });
});
