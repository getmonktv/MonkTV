// The PIN's crypto: the host's own, else Web Crypto, else the documented weak fallback.
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryBackend } from '../src/memory';
import { KvUserState, type PinCrypto } from '../src/user';

afterEach(() => { vi.unstubAllGlobals(); });

const native = (): PinCrypto & { hashed: number } => ({
  hashed: 0,
  async sha256(d) { this.hashed++; return new Uint8Array(createHash('sha256').update(d).digest()).buffer as ArrayBuffer; },
  randomBytes: (n) => new Uint8Array(n).fill(7),
});
const noWebCrypto = (): void => { vi.stubGlobal('crypto', undefined); vi.stubGlobal('self', undefined); };

describe('PIN', () => {
  it('uses the crypto of the host where there is no Web Crypto, and never the weak hash', async () => {
    noWebCrypto();
    const c = native(), { kv } = createMemoryBackend();
    const u = new KvUserState(kv, c);
    await u.load();
    await u.pin.set('1234');
    expect(u.rec.pin).toEqual({
      algo: 'sha256', salt: '07'.repeat(16), hash: createHash('sha256').update(`${'07'.repeat(16)}:1234`).digest('hex'),
    });
    expect([await u.pin.verify('1234'), await u.pin.verify('4321'), c.hashed]).toEqual([true, false, 3]);
  });

  it('the same record verifies with Web Crypto, and without any SHA-256 it stays locked', async () => {
    const { kv } = createMemoryBackend();
    const a = new KvUserState(kv, native());
    await a.load();
    await a.pin.set('1234');
    const b = new KvUserState(kv);
    await b.load();
    expect([await b.pin.verify('1234'), await b.pin.verify('0000')]).toEqual([true, false]);
    noWebCrypto();
    expect(await b.pin.verify('1234')).toBe(false);
  });

  it('without any crypto it is the weak fallback', async () => {
    noWebCrypto();
    const u = new KvUserState(createMemoryBackend().kv);
    await u.load();
    await u.pin.set('1234');
    expect([u.rec.pin?.algo, await u.pin.verify('1234'), await u.pin.verify('1235')]).toEqual(['fnv-weak', true, false]);
  });
});
