import { describe, expect, it, vi } from 'vitest';
import type { KeyEvent } from '@monktv/platform/types';

const hub = vi.hoisted(() => ({ dispatch: undefined as undefined | ((e: KeyEvent) => boolean) }));
vi.mock('../src/platform', async () => {
  const { keyHub } = await import('../../platform/src/common');
  const keys = keyHub(() => undefined);
  hub.dispatch = keys.dispatch;
  return { platform: { onKey: keys.onKey } };
});
const { addKeyHandler } = await import('../src/nav/keys');

const down = (key: KeyEvent['key']): KeyEvent => ({ key, type: 'down', repeat: false });

describe('key handlers and the overlay layer', () => {
  it("the layer's handlers stay ahead of a screen handler added after them, in their own order", () => {
    const log: string[] = [];
    const offSheet = addKeyHandler((e) => {
      log.push(`sheet ${e.key}`);
      return e.key === 'back' ? true : 'focus';
    }, true);
    const offField = addKeyHandler((e) => {
      log.push(`field ${e.key}`);
      return false;
    }, true);
    // The screen loads after its overlay opened.
    const offScreen = addKeyHandler((e) => {
      log.push(`screen ${e.key}`);
      return true;
    }, false);
    hub.dispatch!(down('back'));
    hub.dispatch!(down('up'));
    expect(log.splice(0)).toEqual(['field back', 'sheet back', 'field up', 'sheet up']);
    offField();
    offSheet();
    hub.dispatch!(down('back'));
    expect(log).toEqual(['screen back']);
    offScreen();
  });
});
