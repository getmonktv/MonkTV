// Back ladder of the app-owned stack (DESIGN §5.3): overlay/pane handlers → pop → section menu → exit prompt → platform exit.
import { describe, expect, it } from 'vitest';
import { createNavStore } from './store';

describe('nav store Back ladder', () => {
  it('pops, then focuses the section menu, then asks to exit, then exits', () => {
    const nav = createNavStore('live');
    let menu = 0, exits = 0, menuFocused = false;
    nav.setRootBack(() => { if (menuFocused) return false; menu++; menuFocused = true; return true; });
    nav.setExit(() => { exits++; });
    nav.push('player');
    expect(nav.back()).toBe(true);                   // pops the player
    expect(nav.getState().stack.map((e) => e.screen)).toEqual(['live']);
    expect(nav.back()).toBe(true);                   // root: focus the menu first
    expect(menu).toBe(1);
    expect(nav.getState().exitPrompt).toBe(false);
    expect(nav.back()).toBe(true);                   // menu focused: the exit prompt
    expect(nav.getState().exitPrompt).toBe(true);
    expect(nav.back()).toBe(false);                  // second Back on the prompt: the platform exits
    expect(exits).toBe(1);
    expect(nav.getState().exitPrompt).toBe(false);
  });

  it('overlay and pane handlers run before any pop; dismissExit hides the prompt', () => {
    const nav = createNavStore('movies');
    let closed = false;
    const off = nav.registerBack('overlay', () => { if (closed) return false; closed = true; return true; });
    expect(nav.back()).toBe(true);
    expect(closed).toBe(true);
    off();
    expect(nav.back()).toBe(true);
    expect(nav.getState().exitPrompt).toBe(true);
    nav.dismissExit();
    expect(nav.getState().exitPrompt).toBe(false);
  });
});
