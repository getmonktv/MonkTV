import { expect, it, vi } from 'vitest';
import { createBreather, SLICE_MS, slicedReader } from './slices';

const clock = () => {
  let t = 1000;
  const resumes: (() => void)[] = [];
  const breathe = createBreather({ now: () => t, next: (r) => { resumes.push(r); } });
  return { breathe, work: (ms: number) => { t += ms; }, resumes };
};
const bytes = (n: number, from = 0) => Uint8Array.from({ length: n }, (_x, i) => (from + i) & 255);

it('pauses only once the slice is used up; what runs side by side shares the pause', async () => {
  const c = clock();
  const first = c.breathe();
  expect(c.resumes).toHaveLength(1);
  c.resumes.shift()!();
  await first;
  expect(c.breathe()).toBeUndefined();
  c.work(SLICE_MS - 1);
  expect(c.breathe()).toBeUndefined();
  c.work(1);
  const a = c.breathe();
  expect(a).toBeInstanceOf(Promise);
  expect(c.breathe()).toBe(a);
  expect(c.resumes).toHaveLength(1);
  c.resumes.shift()!();
  await a;
  expect(c.breathe()).toBeUndefined();
});

it('one very long piece of work is followed by a pause (it is not taken for a network wait)', () => {
  const c = clock();
  void c.breathe();
  c.resumes.shift()!();
  c.work(1755);
  expect(c.breathe()).toBeInstanceOf(Promise);
});

it('timers run during a pause (a microtask would not let them)', async () => {
  const breathe = createBreather();
  const log: string[] = [];
  setTimeout(() => { log.push('key press'); }, 0);
  await breathe();
  expect(log).toEqual(['key press']);
});

it('slicedReader gives the same bytes in small pieces and reads ahead nothing', async () => {
  const chunks = [bytes(40), bytes(3, 40), new Uint8Array(0), bytes(16, 43)];
  const read = vi.fn(async () => { const value = chunks.shift(); return value ? { done: false, value } : { done: true, value: undefined }; });
  const r = slicedReader({ read, cancel: async () => undefined }, () => undefined, 16);
  expect((await r.read()).value).toEqual(bytes(16));
  expect(read).toHaveBeenCalledTimes(1);
  const all = Array.from(bytes(16));
  for (;;) {
    const x = await r.read();
    if (x.done) break;
    expect(x.value!.length).toBeLessThanOrEqual(16);
    all.push(...x.value!);
  }
  expect(all).toEqual(Array.from(bytes(59)));
});

it('slicedReader breathes before every piece; cancel reaches the body and drops the rest; errors pass', async () => {
  const breathe = vi.fn(() => undefined);
  const cancel = vi.fn(async () => undefined);
  const r = slicedReader({ read: async () => ({ done: false, value: bytes(64) }), cancel }, breathe, 16);
  await r.read();
  await r.read();
  expect(breathe).toHaveBeenCalledTimes(2);
  await r.cancel('why');
  expect(cancel).toHaveBeenCalledWith('why');
  const bad = slicedReader({ read: () => Promise.reject(new Error('lost')), cancel }, () => undefined);
  await expect(bad.read()).rejects.toThrow('lost');
});
