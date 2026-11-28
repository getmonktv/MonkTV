import { describe, expect, it } from 'vitest';
import { createAccountMeter, createConnectionGuard, LeaseSupersededError, MeterAbortError, NoSpareSlotError } from '../src/index';

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const settled = <T>(p: Promise<T>): { done: boolean; value?: T } => {
  const s: { done: boolean; value?: T } = { done: false };
  p.then((v) => { s.done = true; s.value = v; }, () => { s.done = true; });
  return s;
};

describe('AccountMeter: combined ceiling', () => {
  it('max 3 (this user): 1 stream + 1 foreground + 1 background', async () => {
    const m = createAccountMeter(3);
    const g = createConnectionGuard(m);
    await g.acquire('acc', 'main');
    const bg = await m.acquireApi('background');
    const fg = await m.acquireApi('foreground');
    expect(m.streams + m.api).toBe(3);
    const bg2 = settled(m.acquireApi('background'));
    const fg2 = settled(m.acquireApi('foreground'));
    await flush();
    expect(bg2.done || fg2.done).toBe(false);
    bg();
    await flush();
    expect(fg2.done).toBe(true); // foreground is served before the waiting background
    expect(bg2.done).toBe(false);
    fg();
    await flush();
    expect(m.streams + m.api).toBeLessThanOrEqual(3);
  });

  it('max 2: background keeps one slot free for foreground', async () => {
    const m = createAccountMeter(2);
    const bg = await m.acquireApi('background');
    const bg2 = settled(m.acquireApi('background'));
    const fg = settled(m.acquireApi('foreground'));
    await flush();
    expect(fg.done).toBe(true);
    expect(bg2.done).toBe(false);
    expect(m.api).toBe(2);
    // A stream waits for API slots under the ceiling (streams + api ≤ 2).
    const g = createConnectionGuard(m);
    const lease = settled(g.acquire('acc', 'main'));
    await flush();
    expect(lease.done).toBe(false);
    bg();
    await flush();
    expect(lease.done).toBe(true);
    expect(m.streams + m.api).toBe(2);
  });

  it('max 1: lanes merge into one slot; foreground may run beside the single stream; background may not', async () => {
    const m = createAccountMeter(1);
    const g = createConnectionGuard(m);
    await g.acquire('acc', 'main');
    const fg = settled(m.acquireApi('foreground'));
    const bg = settled(m.acquireApi('background'));
    await flush();
    expect(fg.done).toBe(true);
    expect(bg.done).toBe(false);
    expect(m.streams).toBe(1);
    expect(m.api).toBe(1);
  });

  it('unknown max defaults to 1; setMaxConnections re-checks waiters', async () => {
    const m = createAccountMeter(undefined);
    expect(m.maxConnections).toBe(1);
    await m.acquireApi('foreground');
    const second = settled(m.acquireApi('foreground'));
    await flush();
    expect(second.done).toBe(false);
    m.setMaxConnections(3);
    await flush();
    expect(second.done).toBe(true);
  });
});

describe('ConnectionGuard', () => {
  it("'main' closes this device's oldest main lease and calls its onRevoke callbacks", async () => {
    const m = createAccountMeter(1);
    const g = createConnectionGuard(m);
    const a = await g.acquire('acc', 'main');
    const revoked: string[] = [];
    a.onRevoke(() => revoked.push('a1'));
    a.onRevoke(() => revoked.push('a2'));
    const b = await g.acquire('acc', 'main');
    expect(revoked).toEqual(['a1', 'a2']);
    expect(g.inUse).toBe(1);
    expect(m.streams).toBe(1);
    let late = false;
    a.onRevoke(() => { late = true; });
    expect(late).toBe(true); // subscribing after the revoke fires at once
    a.release(); // no-op
    expect(m.streams).toBe(1);
    b.release();
    expect(g.inUse).toBe(0);
    expect(m.streams).toBe(0);
  });

  it('max 2: two mains coexist, the third revokes the oldest', async () => {
    const g = createConnectionGuard(createAccountMeter(2));
    const out: string[] = [];
    const a = await g.acquire('acc', 'main'); a.onRevoke(() => out.push('a'));
    const b = await g.acquire('acc', 'main'); b.onRevoke(() => out.push('b'));
    expect(out).toEqual([]);
    await g.acquire('acc', 'main');
    expect(out).toEqual(['a']);
    expect(g.inUse).toBe(2);
  });

  it("'preview' only with a spare slot and never closes another stream; main revokes previews first", async () => {
    const g = createConnectionGuard(createAccountMeter(2));
    const main = await g.acquire('acc', 'main');
    const p = await g.acquire('acc', 'preview');
    const out: string[] = [];
    main.onRevoke(() => out.push('main'));
    p.onRevoke(() => out.push('preview'));
    await expect(g.acquire('acc', 'preview')).rejects.toBeInstanceOf(NoSpareSlotError);
    await g.acquire('acc', 'main');
    expect(out).toEqual(['preview']);
    const g1 = createConnectionGuard(createAccountMeter(1));
    await g1.acquire('acc', 'main');
    await expect(g1.acquire('acc', 'preview')).rejects.toMatchObject({ code: 'no-spare-slot' });
  });

  it('overlapping mains at max 1 (same tick): the first is superseded, the second is granted', async () => {
    const m = createAccountMeter(1);
    const g = createConnectionGuard(m);
    const p1 = g.acquire('acc', 'main');
    const p2 = g.acquire('acc', 'main');
    const r1 = p1.then(() => 'granted', (e) => e);
    const zap2 = settled(p2);
    await flush();
    expect(await r1).toBeInstanceOf(LeaseSupersededError);
    expect(zap2.done).toBe(true);
    expect(m.streams).toBe(1);
    expect(g.inUse).toBe(1);
    expect(g.leases('acc')).toEqual([{ purpose: 'main' }]);
    (zap2.value as { release(): void }).release();
    expect(m.streams).toBe(0);
    expect(g.inUse).toBe(0);
  });

  it('a main waiting in the meter is superseded by a newer main and its wait is cancelled', async () => {
    const m = createAccountMeter(2);
    const g = createConnectionGuard(m);
    const holdFg = await m.acquireApi('foreground');
    const holdBg = await m.acquireApi('foreground'); // ceiling reached: mains must wait
    const p1 = g.acquire('acc', 'main').then(() => 'granted', (e) => e);
    await flush();
    const p2 = g.acquire('acc', 'main').then(() => 'granted', (e) => e);
    const p3 = g.acquire('acc', 'main').then(() => 'granted', (e) => e); // limit 2: revokes the oldest pending (p1)
    expect(await p1).toBeInstanceOf(LeaseSupersededError);
    holdFg(); holdBg();
    expect(await p2).toBe('granted');
    expect(await p3).toBe('granted');
    expect(m.streams).toBe(2);
    expect(g.inUse).toBe(2);
  });

  it('meter waits are abortable', async () => {
    const m = createAccountMeter(1);
    await m.acquireApi('foreground');
    const ac = new AbortController();
    const w = m.acquireApi('foreground', ac.signal);
    ac.abort();
    await expect(w).rejects.toBeInstanceOf(MeterAbortError);
    await expect(m.acquireStream(ac.signal)).rejects.toMatchObject({ code: 'aborted' });
    expect(m.api).toBe(1);
  });

  it('accounts are independent with a meter per account', async () => {
    const meters = new Map<string, ReturnType<typeof createAccountMeter>>();
    const g = createConnectionGuard((acc) => { let m = meters.get(acc); if (!m) { m = createAccountMeter(1); meters.set(acc, m); } return m; });
    const revoked: string[] = [];
    (await g.acquire('a', 'main')).onRevoke(() => revoked.push('a'));
    (await g.acquire('b', 'main')).onRevoke(() => revoked.push('b'));
    expect(revoked).toEqual([]);
    expect(g.inUse).toBe(2);
  });
  it('No limit (Infinity): streams are never revoked or queued by the ceiling', async () => {
    const m = createAccountMeter(Infinity);
    expect(m.maxConnections).toBe(Infinity);
    const g = createConnectionGuard(m);
    const a = await g.acquire('acc', 'main'), b = await g.acquire('acc', 'main');
    expect(g.leases('acc').length).toBe(2);
    a.release(); b.release();
    expect(m.streams).toBe(0);
  });
});
