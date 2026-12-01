// @vitest-environment jsdom
// Every live play from a screen passes the index of the row it has just read, so CH± starts there without a lookup.
// Detail and Watch from start never pass one (detail.test.tsx, player.test.tsx).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { JSX } from 'react';
import type { ScreenProps } from '../contracts';
import { setFocus } from '../focus';
import { FAKE_SOURCE_ID } from '../testing/fake-data';
import { harness, installLayout, press, realPlayback, renderWith, type Harness } from '../screens/live/testkit';
import { useLiveSession } from '../features/live/session';
import { Screen as Guide } from '../screens/guide';
import { Screen as Home } from '../screens/home';
import { Screen as Live } from '../screens/live';
import { Screen as Player } from '../screens/player';
import { Screen as Search } from '../screens/search';

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
beforeAll(() => installLayout());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

type Case = [name: string, C: (p: ScreenProps) => JSX.Element, params: ScreenProps['params'], play: (h: Harness) => Promise<void>];
const enter = async () => { await act(async () => { await setFocus('live-ch-3'); }); press('Enter'); };
const cases: Case[] = [
  ['Live', Live, undefined, enter],
  ['Live, preview first', Live, { okPreviews: 1 }, enter],
  ['Guide', Guide, undefined, async () => {
    fireEvent.click(screen.getByTestId('guide-row-3').querySelector('[data-testid^="guide-cell-"],[data-testid^="guide-noinfo-"]')!);
  }],
  ['Home', Home, undefined, async () => { fireEvent.click(screen.getByTestId('fav-open-3')); }],
  ['Search', Search, undefined, async (h) => {
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: s.name(3) } });
    await flush(500);
    fireEvent.click(screen.getByTestId('hit-live-3'));
  }],
  ["Player's channel list", Player, undefined, async () => {
    useLiveSession.setState({ source: FAKE_SOURCE_ID, list: [3] });
    press('ArrowLeft');
    await flush(10);
    fireEvent.click(screen.getByTestId('player-opt-0'));
  }],
];

it.each(cases)('%s: it plays the row it read, with its index: CH+ goes on from there without a lookup', async (_n, C, params, play) => {
  const h = harness();
  await h.data.user.setFavorite(`${FAKE_SOURCE_ID}|live|1003`, true);
  const x = realPlayback(h, { active: 0, max: 5 });
  const history = vi.spyOn(h.data.user, 'pushHistory');
  renderWith(h, <C nav={h.nav} {...(params ? { params } : {})} />);
  await flush(100);
  await play(h);
  await flush(15_000);
  expect(x.loads).toEqual([1003]);
  expect(history.mock.calls).toEqual([[`${FAKE_SOURCE_ID}|live|1003`]]); // by the controller, not by the screen
  x.playback.zap(1);
  await flush(5_000);
  expect(x.loads).toEqual([1003, 1004]);
  expect([x.lookups, x.leases]).toEqual([0, 1]);
});
