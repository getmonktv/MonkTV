// @vitest-environment jsdom
// The Back button of the iPhone build, which has no Back of its own.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { createNavStore } from '../nav/store';
import { harness, installLayout, renderWith } from '../screens/live/testkit';
import { Shell, type ShellProps } from './Shell';

beforeAll(async () => { installLayout(); await Promise.all([import('../screens/live/index'), import('../screens/search/index'), import('../screens/player/index')]); });
afterEach(cleanup);

async function open(id: string) {
  const h = harness();
  const playback = Object.assign(h.playback, { setZapList: () => undefined, setHidden: async () => undefined });
  const data = Object.assign(h.data, { warnings: () => [], thread: () => 'ui', setActivity: () => undefined });
  const nav = createNavStore('live');
  renderWith(h, <Shell services={{ ...h.services, data, playback, target: { ...h.services.target, id } } as unknown as ShellProps['services']} nav={nav} />);
  const go = (f: () => void) => act(async () => { f(); await new Promise((r) => setTimeout(r, 20)); });
  await go(() => undefined);
  return { nav, go, back: () => screen.queryByTestId('shell-back') };
}

it('iPhone: there when a screen was opened over another, gone at a section and over the player', async () => {
  const { nav, go, back } = await open('ios');
  expect(back()).toBeNull();
  await go(() => nav.push('search'));
  expect(back()!.getAttribute('aria-label')).toBeTruthy();
  await go(() => { fireEvent.click(back()!); });
  expect([nav.getState().stack.map((x) => x.screen), back()]).toEqual([['live'], null]);
  await go(() => nav.push('player'));
  expect(back()).toBeNull();
});

it('not on Android, which has its own Back', async () => {
  const { nav, go, back } = await open('android');
  await go(() => nav.push('search'));
  expect(back()).toBeNull();
});
