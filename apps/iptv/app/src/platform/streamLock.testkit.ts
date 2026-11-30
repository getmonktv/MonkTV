// A Web Locks manager of one origin, shared by its tabs. As in browsers nothing happens in the call itself: a request is
// answered later, and a lock is free only some time (`freeMs`) after its callback ended; only then does request() settle.
// Not imported by app code.
type Options = { ifAvailable?: boolean; signal?: AbortSignal };
type Callback = (lock: unknown) => Promise<void> | undefined;

const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

export function fakeLocks(freeMs = 0) {
  let held = false;
  const queue: (() => void)[] = [];
  const m = {
    /** Locks granted so far, and whether one is held now. */
    grants: 0,
    get held() { return held; },
    async request(_name: string, o: Options, cb: Callback): Promise<unknown> {
      await wait(0);
      if (held && o.ifAvailable) return cb(null);
      while (held) {
        if (o.signal?.aborted) throw new Error('AbortError');
        await new Promise<void>((r) => { queue.push(r); o.signal?.addEventListener('abort', () => { r(); }, { once: true }); });
      }
      held = true;
      m.grants++;
      try { return await cb({ name: _name }); } finally {
        await wait(freeMs);
        held = false;
        queue.splice(0).forEach((next) => { next(); });
      }
    },
  };
  return m;
}
