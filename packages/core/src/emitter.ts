import type { Unsubscribe } from './types';

export class Emitter<Events extends { [K in keyof Events]: unknown }> {
  private map = new Map<keyof Events, Set<(p: never) => void>>();
  on<E extends keyof Events>(event: E, cb: (payload: Events[E]) => void): Unsubscribe {
    let set = this.map.get(event);
    if (!set) this.map.set(event, (set = new Set()));
    set.add(cb as (p: never) => void);
    return () => { set!.delete(cb as (p: never) => void); };
  }
  emit<E extends keyof Events>(event: E, payload: Events[E]): void {
    const set = this.map.get(event);
    if (!set) return;
    for (const cb of Array.from(set)) {
      try { (cb as (p: Events[E]) => void)(payload); } catch (e) { setTimeout(() => { throw e; }, 0); }
    }
  }
  clear(): void { this.map.clear(); }
}
