// @vitest-environment jsdom
// The newest action wins (real Shell, screens, nav and controller): the limits that round 4 of docs/decisions.md left open, and
// coming back to the app after an error or the end of a film. The controller's own tests are in data/playback.test.ts.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { makeError } from '@monktv/player-core';
import { lockNow, unlock } from '../data/access';
import { FAKE_SOURCE_ID } from '../testing/fake-data';
import { setFocus } from '../focus';
import { press } from '../screens/live/testkit';
import { flush, loadScreens, startApp, type App } from './start-play.testkit';

beforeAll(loadScreens);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); });

const ok = async (pos: number) => { await act(async () => { await setFocus(`live-ch-${pos}`); }); press('Enter'); await flush(0); };
const playing = (a: App, rid: number, layout: string, top: string) => {
  expect(a.playback.state()).toMatchObject({ status: 'playing', layout, ref: { rid } });
  expect([a.top(), a.x.leases, a.player.open, a.player.now]).toEqual([top, 1, 1, rid]);
};
const silent = (a: App) => { expect([a.x.leases, a.player.open, a.playback.state().status, a.playback.state().layout]).toEqual([0, 0, 'idle', 'hidden']); };
const pick = async (a: App, i: number) => {
  press('ArrowLeft');
  await flush(10);
  const options = Array.from(document.querySelectorAll('[data-testid^="player-opt-"]'));
  fireEvent.click(options.find((e) => e.textContent!.includes(a.section().name(i)))!);
  await flush(0);
};

describe('a. an OK newer than a waiting CH± (T5)', () => {
  it('CH+ twice in 100 ms, OK 300 ms later, a 400 ms row: the burst opens nothing', async () => {
    const a = await startApp({ previews: true });
    await ok(3);
    await flush(15_000);
    press('PageUp');
    await flush(100);
    press('PageUp');
    await flush(300);
    a.t.row = () => 400;
    await ok(8);
    await flush(10_000);
    expect(a.player.opened).toEqual([1003, 1004, 1008]);
    playing(a, 1008, 'preview', 'live');
  });

  it('nothing opens while a newer OK still reads its row: not the channel that waits for the panel', async () => {
    const a = await startApp({ previews: true, admit: 200, others: 5 });
    await ok(3);
    await flush(15_000);
    expect(a.playback.state().error?.params?.reason).toBe('account-full');
    a.t.others = 0;
    const answered = vi.fn();
    a.t.onAnswer = answered;
    press('PageUp');                                      // asks the panel, which was full
    await flush(50);
    a.t.row = () => 1_000;
    await ok(8);
    await flush(500);
    expect([answered.mock.calls.length, a.player.opened]).toEqual([1, []]);
    await flush(10_000);
    expect(a.player.opened).toEqual([1008]);
    playing(a, 1008, 'preview', 'live');
  });
});

describe('b. OK on the channel that plays', () => {
  it.each([['preview first', true], ['full screen', false]])('%s: it cancels a waiting CH± and reloads nothing', async (_n, previews) => {
    for (const delay of [0, 100, 300]) {
      const a = await startApp({ previews });
      await ok(3);
      await flush(1_000);
      if (!previews) { await act(async () => { a.playback.layout('preview'); a.nav.back(); }); await flush(10); }
      press('PageUp');                                    // rests for 500 ms
      await flush(delay);
      await ok(3);
      await flush(10_000);
      expect(a.player.opened).toEqual([1003]);
      expect(a.playback.state().row!.name).toBe(a.section().name(3));
      playing(a, 1003, 'full', 'player');
      a.close();
    }
  });

  it('also while CH± reads its row: the channel shown is the one that plays', async () => {
    const a = await startApp({ previews: true });
    await ok(3);
    await flush(15_000);
    a.t.tuneRow = () => 500;
    press('PageUp');
    await flush(50);
    expect(a.playback.state().row!.name).toBe(a.section().name(4));
    await ok(3);
    await flush(10_000);
    expect(a.player.opened).toEqual([1003]);
    expect(a.playback.state().row!.name).toBe(a.section().name(3));
  });

  it.each([['preview first', true], ['full screen', false]])('%s: a second OK while it opens keeps that one stream, full screen', async (_n, previews) => {
    const a = await startApp({ previews, load: 500 });
    await ok(3);
    await flush(700);                                     // its stream is open and loads
    expect(a.player.opened).toEqual([1003]);
    await ok(3);
    await flush(10_000);
    expect(a.player.opened).toEqual([1003]);
    playing(a, 1003, 'full', 'player');                   // from the preview pane too: its second OK
  });
});

describe('c. leaving Live while the app is hidden', () => {
  it.each([['home', 0], ['home', 500], ['guide', 80]] as const)('to %s, a close of %d ms: show plays nothing behind it', async (to, stop) => {
    const a = await startApp({ previews: true, stop });
    await ok(3);
    await flush(15_000);
    playing(a, 1003, 'preview', 'live');
    await a.hide(true);
    await a.go(() => a.nav.push(to));
    await flush(2_000);
    await a.hide(false);
    await flush(25_000);
    expect(a.player.opened).toEqual([1003]);
    silent(a);
  });

  it('also a play chosen while hidden', async () => {
    const a = await startApp({ previews: true });
    await a.hide(true);
    await ok(3);
    await a.go(() => a.nav.push('home'));
    await a.hide(false);
    await flush(25_000);
    expect(a.player.opened).toEqual([]);
    silent(a);
  });
});

describe('leaving Live right after its preview shows', () => {
  it.each([0, 500])('while the box is still measured (close of %d ms): stopped, and no layout comes back', async (stop) => {
    const a = await startApp({ previews: true, stop });
    await ok(3);
    for (let k = 0; k < 30; k++) await act(async () => { await Promise.resolve(); }); // no timer
    expect(a.playback.state()).toMatchObject({ status: 'playing', layout: 'preview' });
    await act(async () => { a.nav.push('home'); });
    expect(a.playback.state()).toMatchObject({ layout: 'hidden', ref: undefined });
    await flush(5_000);
    expect(a.player.opened).toEqual([1003]);
    silent(a);
  });
});

describe('d. Player: CH± with nothing live to step from', () => {
  it.each([0, 80, 500])('after a revoke (close of %d ms) it leaves a pick that reads its row', async (stop) => {
    const a = await startApp({ stop });
    await ok(3);
    await flush(15_000);
    playing(a, 1003, 'full', 'player');
    await act(async () => { a.x.revoke(); });
    a.t.row = () => 400;
    await pick(a, 6);
    press('PageUp');
    await flush(25_000);
    expect(a.player.opened).toEqual([1003, 1006]);
    playing(a, 1006, 'full', 'player');
  });

  it('while the app is hidden: show plays the pick', async () => {
    const a = await startApp();
    await ok(3);
    await flush(15_000);
    a.t.row = () => 400;
    await a.hide(true);
    await pick(a, 6);
    press('PageUp');
    await flush(5_000);
    expect(a.player.opened).toEqual([1003]);
    await a.hide(false);
    await flush(10_000);
    expect(a.player.opened).toEqual([1003, 1006]);
    playing(a, 1006, 'full', 'player');
  });
});

describe("e. the Shell's CH±", () => {
  it('Home: Player is there while the stream opens, and CH± steps from it', async () => {
    const a = await startApp({ screen: 'home', load: 3_000 });
    fireEvent.click(screen.getByTestId('fav-open-3'));
    await flush(3_100);                                    // its stream is open and loads
    expect([a.top(), a.playback.state().status, a.playback.state().layout, a.player.opened]).toEqual(['player', 'loading', 'full', [1003]]);
    press('PageUp');
    await flush(25_000);
    expect(a.player.opened).toEqual([1003, 1004]);
    playing(a, 1004, 'full', 'player');
  });

  it('Search and Home: CH± while the press opens steps from it, and Player shows that channel', async () => {
    const a = await startApp({ screen: 'home', admit: 300 });
    fireEvent.click(screen.getByTestId('fav-open-3'));
    await flush(50);
    press('PageUp');
    await flush(25_000);
    expect(a.player.opened).toEqual([1004]);
    playing(a, 1004, 'full', 'player');
  });
});

describe('f. CH± after a catalogue refresh', () => {
  it.each([['CH+', 'PageUp', 1004], ['CH-', 'PageDown', 1002]])('%s starts from the channel that plays, wherever it is now', async (_n, key, next) => {
    for (const index of [0, 200]) {
      const a = await startApp({ previews: true, index: () => index });
      await ok(3);
      await flush(15_000);
      await a.refresh(5);
      await flush(1_000);
      press(key);
      await flush(10_000);
      expect(a.player.opened).toEqual([1003, next]);
      expect(a.playback.state().row!.name).toBe(a.section().name(a.indexOfRid(next)));
      a.close();
    }
  });

  it('presses during the lookup add up and are still one open', async () => {
    const a = await startApp({ previews: true, index: () => 300 });
    await ok(3);
    await flush(15_000);
    await a.refresh(5);
    await flush(1_000);
    press('PageUp');
    await flush(100);
    press('PageUp');
    await flush(10_000);
    expect(a.player.opened).toEqual([1003, 1005]);
  });

  it('a refresh while the row of a CH± is read: the neighbour still plays, never the row that took its place', async () => {
    const a = await startApp({ previews: true });
    await ok(3);
    await flush(15_000);
    a.t.tuneRow = () => 200;
    press('PageUp');
    await flush(50);
    await a.refresh(5);
    await flush(10_000);
    expect(a.player.opened).toEqual([1003, 1004]);
  });

  it.each<[string, (a: App) => Promise<void>, number[]]>([
    ['leaving', async (a) => { await a.go(() => a.nav.push('home')); }, []],
    ['hide', async (a) => { await a.hide(true); }, []],
    ['OK on another channel', async (a) => { await act(async () => { await setFocus(`live-ch-${a.indexOfRid(1008)}`); }); press('Enter'); }, [1008]],
  ])('%s during the lookup cancels it', async (_n, act2, opens) => {
    const a = await startApp({ previews: true, index: () => 0 });
    await ok(3);
    await flush(15_000);
    await a.refresh(1);
    await flush(1_000);
    a.t.index = () => 400;
    press('PageUp');
    await flush(100);
    await act2(a);
    await flush(10_000);
    expect(a.player.opened).toEqual([1003, ...opens]);
  });
});

describe('an index of the catalogue before a refresh never opens another channel', () => {
  it('a number typed before it plays the channel of that number', async () => {
    const a = await startApp({ previews: true });
    const rid = a.ridAt(a.section().num!.indexOf(12));
    press('1'); press('2');
    await flush(500);
    await a.refresh(2);
    await flush(5_000);
    expect(a.player.opened).toEqual([rid]);
    playing(a, rid, 'preview', 'live');
  });

  it('a pick in Player, pressed in the same step as the refresh, plays nothing else', async () => {
    const a = await startApp();
    await ok(3);
    await flush(15_000);
    press('ArrowLeft');
    await flush(10);
    const name = a.section().name(6);
    const option = Array.from(document.querySelectorAll('[data-testid^="player-opt-"]')).find((e) => e.textContent!.includes(name))!;
    await act(async () => { const go = a.refresh(5); fireEvent.click(option); await go; });
    await flush(10_000);
    expect(a.player.opened.filter((rid) => rid !== 1003 && rid !== 1006)).toEqual([]);
  });
});

describe('a relock on the channel that plays', () => {
  it.each([[0, 0], [100, 0], [100, 500]])('an OK after it, on a channel that may be shown, plays (lookup %d ms, close of %d ms)', async (index, stop) => {
    const a = await startApp({ previews: true, stop });
    await a.h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [a.section().categories[0]!.rid] });
    await act(async () => { unlock(); });
    await flush(100);
    await ok(3);
    await flush(15_000);
    playing(a, 1003, 'preview', 'live');
    a.t.index = () => index;
    a.t.row = () => 1_200;
    await act(async () => { lockNow(); });
    await flush(5);
    await ok(4);                                          // the first channels are hidden now: 1029
    await flush(20_000);
    expect(a.player.opened).toEqual([1003, 1029]);
    playing(a, 1029, 'preview', 'live');
  });
});

describe('coming back to the app', () => {
  it('after an error in Player: the error stays, and only Retry plays', async () => {
    const a = await startApp({ others: 5 });
    await ok(3);
    await flush(7_000);                                   // asked for 6 s
    expect([a.player.opened, a.playback.state().status]).toEqual([[], 'error']);
    a.t.others = 0;
    await a.hide(true);
    await flush(1_000);
    await a.hide(false);
    await flush(30_000);
    expect(a.player.opened).toEqual([]);
    expect(a.playback.state()).toMatchObject({ status: 'error', layout: 'full', error: { params: { reason: 'account-full' } } });
    fireEvent.click(screen.getByTestId('player-retry'));
    await flush(1_000);
    playing(a, 1003, 'full', 'player');
  });

  it('a film that ended: it stays ended, and Play starts it again', async () => {
    const a = await startApp({ stop: 80 });
    const row = await a.h.data.row('src_fake', 'movie', 0).catch(() => a.h.data.row(a.h.data.activeSource()!, 'movie', 0));
    await act(async () => { void a.playback.play({ ref: row.ref, row }); });
    await flush(1_000);
    await a.go(() => a.nav.push('player'));
    const rid = Number(row.ref.rid);
    playing(a, rid, 'full', 'player');
    await act(async () => { expect(a.player.end()).toBe(true); });
    await a.hide(true);
    await flush(1_000);
    expect([a.player.open, a.x.leases]).toEqual([0, 0]);
    await a.hide(false);
    await flush(30_000);
    expect(a.player.opened).toEqual([rid]);
    expect(a.playback.state()).toMatchObject({ status: 'ended', layout: 'full', ref: { rid } });
    press('Enter');
    await flush(1_000);
    expect(a.player.opened).toEqual([rid, rid]);
    playing(a, rid, 'full', 'player');
  });

  it('the automatic retry after a refusal does not run while hidden, nor at show', async () => {
    let refused = 0;
    const a = await startApp({ fails: () => (refused++ ? undefined : makeError('NETWORK_FORBIDDEN', { params: { httpStatus: 458 } })) });
    await ok(3);
    await flush(1_000);                                   // refused: one retry in 4 s
    await a.hide(true);
    await flush(30_000);
    await a.hide(false);
    await flush(30_000);
    expect(a.player.opened).toEqual([1003]);
    expect([a.playback.state().status, a.top(), a.x.leases, a.player.open]).toEqual(['error', 'player', 0, 0]);
  });
});
