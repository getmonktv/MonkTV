// A gamepad (the Gamepad API's standard mapping) as the keyboard: the D-pad or the left stick moves, A is OK, B is
// Back, Start plays or pauses, the shoulders change channel. Each press becomes the key's keydown/keyup, so the app and
// the focus system see one input; a held direction repeats as a held key does. Polled only while a pad is connected.
const BUTTONS: Record<number, [key: string, code: number]> = {
  0: ['Enter', 13],
  1: ['Escape', 27],
  9: [' ', 32],
  4: ['PageDown', 34],
  5: ['PageUp', 33],
  12: ['ArrowUp', 38],
  13: ['ArrowDown', 40],
  14: ['ArrowLeft', 37],
  15: ['ArrowRight', 39],
};
const STICK = 0.6;
const REPEAT_AFTER_MS = 400;
const REPEAT_EVERY_MS = 100;

function send(type: 'keydown' | 'keyup', [key, code]: [string, number], repeat: boolean): void {
  const e = new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true, repeat });
  Object.defineProperty(e, 'keyCode', { get: () => code });
  Object.defineProperty(e, 'which', { get: () => code });
  (document.activeElement ?? document.body).dispatchEvent(e);
}

/** Starts listening for pads (once). */
export function gamepadKeys(): void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
  const held = new Map<number, number>(); // button → when it repeats next
  let polling = false;
  const poll = (): void => {
    const pads = navigator.getGamepads().filter((p): p is Gamepad => !!p && p.mapping === 'standard');
    const now = performance.now();
    const down = new Set<number>();
    for (const p of pads) {
      for (const b of Object.keys(BUTTONS).map(Number)) if (p.buttons[b]?.pressed) down.add(b);
      const [x = 0, y = 0] = p.axes;
      if (y < -STICK) down.add(12);
      if (y > STICK) down.add(13);
      if (x < -STICK) down.add(14);
      if (x > STICK) down.add(15);
    }
    for (const b of down) {
      const at = held.get(b);
      if (at === undefined) {
        send('keydown', BUTTONS[b]!, false);
        held.set(b, now + REPEAT_AFTER_MS);
      } else if (b >= 12 && now >= at) {
        send('keydown', BUTTONS[b]!, true);
        held.set(b, now + REPEAT_EVERY_MS);
      }
    }
    for (const b of [...held.keys()])
      if (!down.has(b)) {
        held.delete(b);
        send('keyup', BUTTONS[b]!, false);
      }
    polling = pads.length > 0;
    if (polling) requestAnimationFrame(poll);
  };
  window.addEventListener('gamepadconnected', () => {
    if (!polling) {
      polling = true;
      requestAnimationFrame(poll);
    }
  });
}
