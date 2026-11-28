// Parental PIN gate (DESIGN §5.3): 5 wrong tries → 5 min lockout. The PIN itself is held by UserState.pin (hashed by
// the store); this module only counts tries. The counter lives per UserState.pin object, so leaving and re-entering
// Settings does not reset a lockout.
import type { UserState } from '../../contracts';

export const PIN_MAX_TRIES = 5;
export const PIN_LOCKOUT_MS = 5 * 60 * 1000;
export const PIN_RE = /^\d{4}$/;

export type PinCheck =
  | { ok: true }
  | { ok: false; reason: 'wrong'; left: number }
  | { ok: false; reason: 'locked'; until: number }
  | { ok: false; reason: 'format' };

export interface PinGate {
  verify(pin: string): Promise<PinCheck>;
  /** Epoch ms until which verify() refuses, or 0. */
  lockedUntil(): number;
}

interface Counter { wrong: number; until: number }
const counters = new WeakMap<object, Counter>();

export function pinGate(pin: UserState['pin'], now: () => number = () => Date.now()): PinGate {
  let c = counters.get(pin);
  if (!c) { c = { wrong: 0, until: 0 }; counters.set(pin, c); }
  const state = c;
  return {
    lockedUntil: () => (state.until > now() ? state.until : 0),
    async verify(code: string): Promise<PinCheck> {
      const t = now();
      if (state.until > t) return { ok: false, reason: 'locked', until: state.until };
      if (state.until) { state.until = 0; state.wrong = 0; }
      if (!PIN_RE.test(code)) return { ok: false, reason: 'format' };
      if (await pin.verify(code)) { state.wrong = 0; return { ok: true }; }
      state.wrong++;
      if (state.wrong >= PIN_MAX_TRIES) {
        state.until = now() + PIN_LOCKOUT_MS;
        state.wrong = 0;
        return { ok: false, reason: 'locked', until: state.until };
      }
      return { ok: false, reason: 'wrong', left: PIN_MAX_TRIES - state.wrong };
    },
  };
}
