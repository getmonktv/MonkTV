import { describe, expect, it } from 'vitest';
import { createSecureStoreSecrets } from '../src/sqlite';
import { FakeSecureStore } from './secure-store-fake';

const K = 'secrets:src_a';
/** Synthetic values: `n` characters that differ along the value and between marks. */
const value = (mark: string, n: number): string => Array.from({ length: Math.ceil(n / 8) }, (_x, i) => `${mark}${String(i).padStart(7, '0')}`).join('').slice(0, n);
const SIZES: Record<string, string> = { small: value('s', 300), big: value('b', 9_000), bigger: value('c', 15_000), 'less big': value('d', 5_000) };
const none = undefined;
/** Another start of the app, over what is stored. */
function restart(s: FakeSecureStore): FakeSecureStore {
  const next = new FakeSecureStore();
  next.entries = new Map(s.entries);
  return next;
}
const noValue = (e: unknown): void => {
  const text = `${String(e)} ${(e as Error).stack ?? ''} ${JSON.stringify(e)} ${String((e as { cause?: unknown }).cause)}`;
  for (const v of Object.values(SIZES)) expect(text.includes(v.slice(0, 8)) || text.includes(v.slice(-8))).toBe(false);
};

describe('secrets in the keystore', () => {
  it('any string comes back the same, in entries that are valid for SecureStore', async () => {
    const s = new FakeSecureStore();
    const a = createSecureStoreSecrets(s);
    expect(await a.get(K)).toBeUndefined();
    const odd = '"\\\u0000\u007f\u2028é😀\ud800';
    for (const v of ['', odd, '=:|.', ...[1900, 1930, 1940, 2000, 2048, 4000, 8001].map((n) => value('x', n)), odd.repeat(700), '😀'.repeat(1500)]) {
      await a.set(K, v);
      expect(await createSecureStoreSecrets(restart(s)).get(K)).toBe(v);
      for (const e of s.entries.values()) expect(/^[\x20-\x7e]*$/.test(e) && e.length <= 2000).toBe(true);
    }
    await a.del(K);
    expect(s.entries.size).toBe(0);
    await a.del(K);
    expect(await a.get(K)).toBeUndefined();
  });

  it('a small value is one write; a smaller new value leaves nothing of a larger old one', async () => {
    const s = new FakeSecureStore();
    const a = createSecureStoreSecrets(s);
    await a.set(K, SIZES.small!);
    await a.set(K, SIZES.small!);
    expect([s.changes, s.entries.size]).toEqual([2, 1]);
    for (const [k, n] of [['bigger', 9], ['less big', 4], ['big', 6], ['small', 1]] as const) {
      await a.set(K, SIZES[k]!);
      expect([await a.get(K), s.entries.size]).toEqual([SIZES[k], n]);
    }
  });

  it('keys with other characters never share an entry, with each other or with the parts of a value', async () => {
    const s = new FakeSecureStore();
    const a = createSecureStoreSecrets(s);
    const keys = ['a:b', 'a.b', 'a.003ab', 'a_b', 'a-b', 'a b', 'A:b', 'é', '', '\ud800', '0.a:b', 'h.a:b', '1.0.a:b', 'ui:addons:url:x/y?z=1'];
    for (const [i, k] of keys.entries()) await a.set(k, value(String.fromCharCode(97 + i), 5_000));
    for (const [i, k] of keys.entries()) expect(await a.get(k)).toBe(value(String.fromCharCode(97 + i), 5_000));
    for (const k of keys.slice(1)) await a.del(k);
    expect(await a.get('a:b')).toBe(value('a', 5_000));
    await a.del('a:b');
    expect(s.entries.size).toBe(0);
  });

  it('a crash at any write leaves the whole old or the whole new value, and the next change cleans up', async () => {
    const names = [none, 'small', 'big', 'bigger', 'less big'] as const;
    let crashes = 0;
    for (const from of names) for (const to of names) {
      if (from === to) continue;
      const base = new FakeSecureStore();
      if (from) await createSecureStoreSecrets(base).set(K, SIZES[from]!);
      const change = (s: FakeSecureStore): Promise<void> => {
        const a = createSecureStoreSecrets(s);
        return to ? a.set(K, SIZES[to]!) : a.del(K);
      };
      const whole = restart(base);
      await change(whole);
      let wasNew = false;
      for (let at = 1; at <= whole.changes; at++) {
        const dying = restart(base);
        dying.dieAt = at;
        await change(dying).catch(noValue);
        const after = restart(dying);
        const got = await createSecureStoreSecrets(after).get(K);
        const old = from && SIZES[from], now = to && SIZES[to];
        expect(got === old || got === now, `${from} → ${to}, crash ${at}`).toBe(true);
        expect(wasNew && got !== now).toBe(false); // once it is there, the new value stays
        wasNew = got === now;
        // A second crash during the next change, then a change that ends: nothing of any value is left over.
        const again = restart(after);
        again.dieAt = 4;
        await createSecureStoreSecrets(again).set(K, SIZES.bigger!).catch(noValue);
        for (const last of [none, 'small', 'less big'] as const) {
          const end = restart(again);
          const a = createSecureStoreSecrets(end);
          if (last) await a.set(K, SIZES[last]!); else await a.del(K);
          expect([await a.get(K), end.entries.size], `${from} → ${to}, crash ${at}, then ${last}`)
            .toEqual([last && SIZES[last], last === 'less big' ? 4 : last ? 1 : 0]);
        }
        crashes++;
      }
    }
    expect(crashes).toBeGreaterThan(100);
  });

  it('a missing, swapped or changed entry is an error without the value; a new value repairs it', async () => {
    const s = new FakeSecureStore();
    await createSecureStoreSecrets(s).set(K, SIZES.big!);
    const parts = [...s.entries.keys()].filter((k) => !k.startsWith('tuo-secret.h.'));
    const head = [...s.entries.keys()].find((k) => k.startsWith('tuo-secret.h.'))!;
    expect(parts.length).toBe(5);
    const damage: ((x: FakeSecureStore) => void)[] = [
      (x) => x.entries.delete(parts[4]!), (x) => x.entries.delete(parts[0]!),
      (x) => { x.entries.set(parts[0]!, s.entries.get(parts[1]!)!); x.entries.set(parts[1]!, s.entries.get(parts[0]!)!); },
      (x) => x.entries.set(parts[2]!, s.entries.get(parts[2]!)!.replace('b', 'x')),
      (x) => x.entries.set(head, '2|0.0="new format"'), (x) => x.entries.set(head, `1|0.0=${SIZES.small}`), (x) => x.entries.set(head, '1|0.0=1'),
    ];
    for (const d of damage) {
      const x = restart(s);
      d(x);
      const a = createSecureStoreSecrets(x);
      const e = await a.get(K).then(() => undefined, (y: unknown) => y);
      expect(e).toMatchObject({ name: 'StoreError', code: 'STORAGE_FAILED' });
      noValue(e);
      await a.set(K, SIZES['less big']!);
      expect(await a.get(K)).toBe(SIZES['less big']);
    }
  });

  it('a keystore that fails is an error, never "no secret", and a failed write keeps the old value', async () => {
    const s = new FakeSecureStore();
    const a = createSecureStoreSecrets(s);
    await a.set(K, SIZES.big!);
    s.dieAt = 0;
    await expect(a.get(K)).rejects.toThrow('the process died');
    await expect(a.set(K, 'x')).rejects.toThrow('the process died');
    await expect(a.del(K)).rejects.toThrow('the process died');
    s.dieAt = Infinity;
    expect(await a.get(K)).toBe(SIZES.big); // and the next calls work
  });

  it('calls made at the same time run in order, with the same options', async () => {
    const s = new FakeSecureStore(), o = { keychainService: 'tuo' };
    const a = createSecureStoreSecrets(s, o);
    const got = await Promise.all([
      a.set(K, SIZES.big!), a.get(K), a.set(K, SIZES.bigger!), a.get(K), a.set(K, SIZES['less big']!), a.get(K), a.del(K), a.get(K),
    ]);
    expect([got[1], got[3], got[5], got[7]]).toEqual([SIZES.big, SIZES.bigger, SIZES['less big'], undefined]);
    expect(s.entries.size).toBe(0);
    expect(s.options.length > 20 && s.options.every((x) => x === o)).toBe(true);
  });
});
