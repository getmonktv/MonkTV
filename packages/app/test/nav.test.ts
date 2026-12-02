import { describe, expect, it } from 'vitest';
import { createNav } from '../src/nav/store';

describe('nav stack', () => {
  it('pushes, replaces, resets and pops with unique keys', () => {
    const nav = createNav('home');
    nav.push('title', { id: 'tmdb:movie:1' });
    nav.push('player');
    const keys = nav.getState().stack.map((e) => e.key);
    expect(new Set(keys).size).toBe(3);
    nav.replace('title', { id: 'tmdb:movie:2' });
    expect(nav.top()).toMatchObject({ screen: 'title', params: { id: 'tmdb:movie:2' } });
    expect(nav.back()).toBe('popped');
    expect(nav.top()).toMatchObject({ screen: 'title', params: { id: 'tmdb:movie:1' } });
    nav.push('settings');
    nav.reset('browse', { type: 'movie' });
    expect(nav.getState().stack).toHaveLength(1);
    expect(nav.top()).toMatchObject({ screen: 'browse', params: { type: 'movie' } });
  });

  it('keeps restore state in the entry and gives it back after Back', () => {
    const nav = createNav('home');
    const home = nav.top().key;
    nav.save(home, { focus: 'home-trending-4', row: 'trending', pos: 4 });
    nav.push('title', { id: 'x' });
    nav.back();
    expect(nav.top().state).toEqual({ focus: 'home-trending-4', row: 'trending', pos: 4 });
  });

  it('runs the Back ladder at the root: menu, then exit prompt, then leave', () => {
    const nav = createNav('home');
    let inMenu = false;
    nav.setRootBack(() => {
      if (inMenu) return false;
      inMenu = true;
      return true;
    });
    expect(nav.back()).toBe('menu');
    expect(nav.getState().exitPrompt).toBe(false);
    expect(nav.back()).toBe('prompt');
    expect(nav.getState().exitPrompt).toBe(true);
    expect(nav.back()).toBe('leave');
    expect(nav.getState().exitPrompt).toBe(false);
  });

  it('hides the exit prompt when the user navigates', () => {
    const nav = createNav('home');
    expect(nav.back()).toBe('prompt');
    nav.push('search');
    expect(nav.getState().exitPrompt).toBe(false);
    expect(nav.back()).toBe('popped');
    expect(nav.back()).toBe('prompt');
    nav.dismissExit();
    expect(nav.getState().exitPrompt).toBe(false);
  });

  it('says how the top entry came to be on top (the way it enters)', () => {
    const nav = createNav('home');
    expect(nav.getState().last).toBe('reset');
    nav.push('title', { id: 'x' });
    expect(nav.getState().last).toBe('push');
    nav.replace('title', { id: 'y' });
    expect(nav.getState().last).toBe('replace');
    nav.back();
    expect(nav.getState().last).toBe('pop');
    nav.reset('search');
    expect(nav.getState().last).toBe('reset');
  });
});
