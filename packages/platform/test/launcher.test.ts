// Android TV's launcher (native/launcher.ts) with the WatchNext module and Linking replaced by stand-ins: only the app's
// own links open a title, and the link that started the app is taken once.
import { describe, expect, it, vi } from 'vitest';

const published: unknown[] = [];
const initial: string | null = 'monktv://title/tmdb%3Amovie%3A603';
const listeners: Array<(e: { url: string }) => void> = [];
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    supported: true,
    publish: (items: unknown[]) => {
      published.push(...items);
      return Promise.resolve();
    },
  }),
}));
vi.mock('react-native', () => ({
  Linking: {
    getInitialURL: () => Promise.resolve(initial),
    addEventListener: (_: string, h: (e: { url: string }) => void) => {
      listeners.push(h);
      return { remove: () => listeners.splice(listeners.indexOf(h), 1) };
    },
  },
}));

const { launcher, titleIdOf } = await import('../src/native/launcher');

describe('Android TV launcher', () => {
  it('reads only its own title links', () => {
    expect(titleIdOf('monktv://title/tmdb%3Atv%3A1399')).toBe('tmdb:tv:1399');
    expect(titleIdOf('monktv://title/')).toBeUndefined();
    expect(titleIdOf('monktv://title/%E0%A4%A')).toBeUndefined();
    expect(titleIdOf('https://evil/monktv://title/x')).toBeUndefined();
    expect(titleIdOf('monktv://play/x')).toBeUndefined();
    expect(titleIdOf(null)).toBeUndefined();
  });

  it('publishes cards with their link; the starting link is taken once, later ones until unsubscribed', async () => {
    await launcher!.publish([{ id: 'tmdb:movie:603', kind: 'movie', next: false, title: 'The Matrix', at: 0 }]);
    expect(published).toEqual([expect.objectContaining({ link: 'monktv://title/tmdb%3Amovie%3A603' })]);
    const a = vi.fn();
    const off = launcher!.onOpen(a);
    await Promise.resolve();
    expect(a).toHaveBeenCalledWith('tmdb:movie:603');
    // The root remounts: the starting link is not taken again.
    off();
    const b = vi.fn();
    const offB = launcher!.onOpen(b);
    await Promise.resolve();
    expect(b).not.toHaveBeenCalled();
    listeners.forEach((h) => h({ url: 'monktv://title/tmdb%3Atv%3A1399' }));
    listeners.forEach((h) => h({ url: 'other://x' }));
    expect(b).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledWith('tmdb:tv:1399');
    expect(a).toHaveBeenCalledTimes(1);
    offB();
    expect(listeners).toHaveLength(0);
  });
});
