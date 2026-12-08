import { describe, expect, it } from 'vitest';
import { createNav, shownStack } from '../src/nav/store';

describe('nav stack', () => {
  it('pushes, replaces, resets and pops with unique keys', () => {
    const nav = createNav('home');
    nav.push('title', { id: 'tmdb:movie:1' });
    nav.push('player');
    const keys = shownStack(nav.getState()).map((e) => e.key);
    expect(new Set(keys).size).toBe(3);
    nav.replace('title', { id: 'tmdb:movie:2' });
    expect(nav.top()).toMatchObject({ screen: 'title', params: { id: 'tmdb:movie:2' } });
    expect(nav.back()).toBe('popped');
    expect(nav.top()).toMatchObject({ screen: 'title', params: { id: 'tmdb:movie:1' } });
    nav.push('settings');
    nav.reset('browse', { type: 'movie' });
    expect(shownStack(nav.getState())).toHaveLength(1);
    expect(nav.top()).toMatchObject({ screen: 'browse', params: { type: 'movie' } });
  });

  it('keeps one stack per section: a section comes back as it was left, Back stays inside it', () => {
    const nav = createNav('home');
    nav.push('title', { id: 'a' });
    nav.select('browse', { type: 'movie' });
    expect(nav.getState().section).toBe('browse:movie');
    nav.push('title', { id: 'b' });
    // Series is another section of the same screen.
    nav.select('browse', { type: 'series' });
    expect(shownStack(nav.getState()).map((e) => e.screen)).toEqual(['browse']);
    nav.select('home');
    expect(nav.top()).toMatchObject({ screen: 'title', params: { id: 'a' } });
    expect(nav.getState().last).toBe('reset');
    expect(nav.back()).toBe('popped');
    expect(nav.top().screen).toBe('home');
    // Back at a section's root does not go to another section.
    expect(nav.back()).toBe('prompt');
    nav.select('browse', { type: 'movie' });
    expect(nav.top()).toMatchObject({ screen: 'title', params: { id: 'b' } });
  });

  it('choosing the section shown goes back to its root; reset starts a section again', () => {
    const nav = createNav('home');
    const root = nav.top().key;
    nav.push('title', { id: 'a' });
    nav.push('title', { id: 'b' });
    nav.select('home');
    expect(shownStack(nav.getState()).map((e) => e.key)).toEqual([root]);
    nav.select('home');
    expect(shownStack(nav.getState()).map((e) => e.key)).toEqual([root]);
    nav.select('search');
    nav.push('title', { id: 'c' });
    nav.select('home');
    // A search with its text: the section starts again from it.
    nav.reset('search', { q: 'x' });
    expect(shownStack(nav.getState())).toEqual([expect.objectContaining({ screen: 'search', params: { q: 'x' } })]);
    expect(nav.getState().section).toBe('search');
  });

  it('saves restore state in the entry of any section', () => {
    const nav = createNav('home');
    const home = nav.top().key;
    nav.select('tv');
    nav.save(home, { pos: 3 });
    expect(shownStack(nav.getState())[0]!.screen).toBe('tv');
    nav.select('home');
    expect(nav.top().state).toEqual({ pos: 3 });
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

  it("the root Back by device: 'leave' arms once the menu has the focus and leaves next; 'stay' never leaves", () => {
    const ladder = (mode: 'leave' | 'stay') => {
      const nav = createNav('home');
      nav.setExitMode(mode);
      let inMenu = false;
      nav.setRootBack(() => {
        if (inMenu) return false;
        inMenu = true;
        return true;
      });
      return nav;
    };
    const leave = ladder('leave');
    expect(leave.back()).toBe('menu');
    expect(leave.getState().exitPrompt).toBe(true); // armed, nothing shown
    expect(leave.back()).toBe('leave');
    const fresh = ladder('leave');
    fresh.back();
    fresh.dismissExit();
    expect(fresh.back()).toBe('leave'); // the menu already had the focus: at once
    const stay = ladder('stay');
    expect(stay.back()).toBe('menu');
    expect(stay.back()).toBe('stay');
    expect(stay.back()).toBe('stay');
    expect(stay.getState().exitPrompt).toBe(false);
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

  it('restart: every section back to its root with new keys, Home shown, the sections kept in their order', () => {
    const nav = createNav('home');
    nav.push('title', { id: 'tmdb:movie:1' });
    nav.select('tv');
    nav.push('player');
    const before = nav.getState();
    nav.restart();
    const s = nav.getState();
    expect(s.section).toBe('home');
    expect(Object.keys(s.stacks).sort()).toEqual(['home', 'tv']);
    expect(s.stacks.home!.map((e) => e.screen)).toEqual(['home']);
    expect(s.stacks.tv!.map((e) => e.screen)).toEqual(['tv']);
    expect(s.stacks.home![0]!.key).not.toBe(before.stacks.home![0]!.key);
  });

  it("restart: a root keeps its section's type but not the rest (the other profile's search text)", () => {
    const nav = createNav('home');
    nav.reset('search', { q: 'matrix' });
    nav.select('browse', { type: 'movie', genre: 28 });
    nav.restart();
    const s = nav.getState();
    expect(s.stacks.search![0]!.params).toEqual({});
    expect(s.stacks['browse:movie']![0]!.params).toEqual({ type: 'movie' });
  });

  it('restart: Home starts from Home even where a first run was its root (Settings a page of Home)', () => {
    const nav = createNav('home');
    nav.replace('settings', { page: 'setup' });
    // The first run is the root: Back there is the root's, not a pop to Home.
    expect(nav.back()).toBe('prompt');
    nav.dismissExit();
    nav.restart();
    expect(nav.getState().stacks.home!.map((e) => [e.screen, e.params])).toEqual([['home', {}]]);
  });
});
