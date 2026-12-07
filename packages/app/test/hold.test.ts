import { describe, expect, it } from 'vitest';
import { heldTo } from '../src/ui/motion';
import { motion } from '../src/ui/theme';

describe('a held press', () => {
  it('presses in at once where nothing sinks (TVs, the web; Android shows its ripple instead)', () => {
    expect(heldTo('press', true, true)).toEqual({ scale: 0.97, opacity: 1, ms: motion.pressMs });
    expect(heldTo('press', false, true)).toEqual({ scale: 1, opacity: 1, ms: motion.fastMs });
  });

  it('sinks to 0.95 over the rest of the hold on iOS, ending as the long press fires', () => {
    const h = heldTo('sink', true, true);
    expect(h).toMatchObject({ scale: 0.95, opacity: 1 });
    // "Pressed" shows pressDelayMs after the touch: pressed + sink = the long press.
    expect(motion.pressDelayMs + h.ms).toBe(motion.longPressMs);
  });

  it('springs back quickly when released early or once the menu opened', () => {
    expect(heldTo('sink', false, true)).toEqual({ scale: 1, opacity: 1, ms: motion.fastMs });
  });

  it('does not move with animations off or reduced motion (the haptic still plays)', () => {
    expect(heldTo('sink', true, false).scale).toBe(1);
  });
});
