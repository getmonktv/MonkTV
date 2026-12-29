import { describe, expect, it } from 'vitest';
import { createUpdate, isNewer } from '../src/state/update';
import { testKv } from './kv';

const DAY = 24 * 3600_000;

function make(tag: string, current = '0.7.0', kv = testKv()) {
  const github = { tag, asked: 0, up: true };
  const clock = { now: 1_800_000_000_000 };
  const fetch = (async () => {
    github.asked++;
    if (!github.up) throw new TypeError('Failed to fetch');
    return Response.json({ tag_name: github.tag });
  }) as typeof globalThis.fetch;
  return {
    kv,
    github,
    clock,
    update: createUpdate(
      kv,
      fetch,
      () => current,
      () => clock.now,
    ),
  };
}

describe('a new version', () => {
  it('compares versions by number', () => {
    expect(isNewer('0.10.0', '0.9.3')).toBe(true);
    expect(isNewer('1.0.0', '0.9.3')).toBe(true);
    expect(isNewer('0.7.0', '0.7.0')).toBe(false);
    expect(isNewer('0.6.9', '0.7.0')).toBe(false);
  });

  it('asks once a day, and says only a newer one', async () => {
    const { github, clock, update } = make('v0.7.0-alpha');
    await update.check();
    expect(update.getState().version).toBeUndefined();
    github.tag = 'v0.8.0-alpha';
    await update.check();
    expect(github.asked).toBe(1);
    clock.now += DAY;
    await Promise.all([update.check(), update.check()]);
    expect(github.asked).toBe(2);
    expect(update.getState()).toEqual({ version: '0.8.0', told: false });
  });

  it('tells each version once, and knows it at the next start with no request', async () => {
    const a = make('v0.8.0-alpha');
    await a.update.check();
    a.update.told();
    expect(a.update.getState().told).toBe(true);
    const b = make('v0.9.0-alpha', '0.7.0', a.kv);
    await b.update.check();
    expect(b.github.asked).toBe(0);
    expect(b.update.getState()).toEqual({ version: '0.8.0', told: true });
    b.clock.now += DAY;
    await b.update.check();
    expect(b.update.getState()).toEqual({ version: '0.9.0', told: false });
    // Updated: nothing left to say.
    const c = make('v0.9.0-alpha', '0.9.0', a.kv);
    await c.update.check();
    expect(c.update.getState().version).toBeUndefined();
  });

  it('asks again when there was no network, or no release', async () => {
    const { github, update } = make('nightly');
    github.up = false;
    await update.check();
    github.up = true;
    await update.check();
    github.tag = 'v0.8.0-alpha';
    await update.check();
    expect(github.asked).toBe(3);
    expect(update.getState().version).toBe('0.8.0');
  });
});
