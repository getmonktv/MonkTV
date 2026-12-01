// @vitest-environment jsdom
// Player controls: the buttons of the HUD and of the error screen with the remote, and what re-renders during playback.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { makeError } from '@monktv/player-core';
import { RowFlag, type RowView } from '../../contracts';
import { lockNow } from '../../data/access';
import { itemKeyOf } from '../../data/item-key';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { fmtTime, setTimeLocale } from '../../lib/time';
import { notePlayed, resolveRow } from '../../features/live/session';
import { harness, installLayout, press as keydown, renderWith, webKeys, type Harness } from '../live/testkit';
import { HUD_HIDE_MS, Screen } from './index';
import { strings } from './strings';

const flush = async (ms = 10) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const keyup = (key: string) => { document.body.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })); };
/** One press and its release. */
const tap = async (...names: string[]) => { for (const key of names) { act(() => keydown(key)); keyup(key); await flush(); } };
/** The button with remote focus. */
const focused = () => Array.from(document.querySelectorAll('[data-focused="1"]')).map((e) => e.getAttribute('data-testid'));
const full = makeError('NETWORK_RATE_LIMITED', { params: { reason: 'account-full', active: 1, max: 1 } });
const retries = (h: Harness) => h.playback.callsOf('retry').map((c) => c.args[0]);

beforeAll(() => installLayout());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); lockNow(); setTimeLocale('en'); vi.useRealTimers(); });

function setup() {
  const h: Harness = harness();
  h.services.keys = { ...h.services.keys, action: (e) => (e.key === 'MediaStop' ? 'stop' : webKeys.action(e)) };
  const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
  const list: number[] = [];
  for (let i = 0; i < 40; i++) if (!(s.flags[i]! & RowFlag.separator)) list.push(i);
  return { h, s, list };
}
/** A live channel with EPG, opened the way Live does. */
async function live(o: { archive?: boolean } = {}) {
  const { h, s, list } = setup();
  const i = list.find((x) => !!(s.flags[x]! & RowFlag.archive) === !!o.archive && h.data.hasEpg(x))!;
  const row = await resolveRow(h.data, FAKE_SOURCE_ID, i);
  notePlayed(FAKE_SOURCE_ID, i, list);
  await h.playback.play({ ref: row.ref, row, idx: i });
  renderWith(h, <Screen nav={h.nav} params={{ idx: i }} />);
  await flush();
  return { h, s, i, row, list };
}
async function movie() {
  const { h } = setup();
  const row: RowView = { ref: { source: FAKE_SOURCE_ID, kind: 'movie', rid: 1 }, name: 'A movie', ext: 3, containerExt: 3 };
  await h.playback.play({ ref: row.ref, row });
  await act(async () => { h.playback.setState({ currentTime: 65, duration: 5400 }); });
  return { h, row };
}

describe('error screen with the remote', () => {
  const fail = (h: Harness, error = full) => act(async () => { h.playback.setState({ status: 'error', error }); });

  it('focus starts on Retry; Play anyway is reached with the arrows and needs its warning and a separate confirm', async () => {
    const { h } = await live();
    await fail(h);
    expect(focused()).toEqual(['player-retry']);
    await tap('ArrowRight');
    expect(focused()).toEqual(['player-play-anyway']);
    expect(screen.queryByTestId('player-recent')).toBeNull();
    await tap('Enter');
    expect(screen.getByTestId('player-play-anyway-warning').textContent).toContain(strings.en.playAnywayWarning);
    expect(focused()).toEqual(['player-play-anyway-cancel']);
    expect(retries(h)).toEqual([]);
    await tap('Enter');                                 // Cancel
    expect(screen.queryByTestId('player-play-anyway-warning')).toBeNull();
    expect(focused()).toEqual(['player-retry']);
    expect(retries(h)).toEqual([]);
    await tap('ArrowRight', 'Enter', 'ArrowRight');
    expect(focused()).toEqual(['player-play-anyway-confirm']);
    expect(retries(h)).toEqual([]);
    await tap('Enter');
    expect(retries(h)).toEqual([{ force: true }]);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(h.playback.callsOf('zap')).toEqual([]);
  });

  it.each([['with the repeat flag', { repeat: true }], ['without it', {}]])('a held OK counts once (%s)', async (_n, o) => {
    const { h } = await live();
    await fail(h);
    await tap('ArrowRight');
    act(() => keydown('Enter'));
    await flush(500);
    for (let k = 0; k < 20; k++) { act(() => keydown('Enter', o)); await flush(100); }
    expect(screen.getByTestId('player-play-anyway-warning')).toBeTruthy();
    expect(focused()).toEqual(['player-play-anyway-cancel']);
    keyup('Enter');
    await tap('ArrowRight');
    act(() => keydown('Enter'));
    await flush(500);
    for (let k = 0; k < 20; k++) { act(() => keydown('Enter', o)); await flush(100); }
    expect(retries(h)).toEqual([{ force: true }]);
  });

  it('a missed release of OK does not block the next press', async () => {
    const { h } = await live();
    await fail(h);
    act(() => keydown('Enter'));
    await flush(2000);
    act(() => keydown('Enter'));
    expect(retries(h)).toEqual([undefined, undefined]);
  });

  it('Up/Down and CH± still zap; Left and Right past the buttons still open the lists', async () => {
    const { h } = await live();
    await fail(h);
    await tap('ArrowUp', 'ArrowDown', 'PageUp', 'PageDown');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1, -1, 1, -1]);
    await tap('ArrowLeft');
    expect(screen.getByTestId('player-channels')).toBeTruthy();
    await tap('Escape', 'ArrowRight', 'ArrowRight');
    expect(screen.getByTestId('player-recent')).toBeTruthy();
    await tap('Escape');
    expect(h.navCalls).toEqual([]);
    expect(retries(h)).toEqual([]);
  });

  it('only Retry without a full account: Right opens the last channels; Back leaves', async () => {
    const { h } = await live();
    await fail(h, makeError('NETWORK_TIMEOUT'));
    expect(focused()).toEqual(['player-retry']);
    await tap('ArrowRight');
    expect(screen.getByTestId('player-recent')).toBeTruthy();
    await tap('Escape', 'Enter');
    expect(retries(h)).toEqual([undefined]);
    await tap('Escape');
    expect(h.navCalls).toEqual([{ method: 'back' }]);
  });

  it('the warning keeps Left and Right, and Back only closes it', async () => {
    const { h } = await live();
    await fail(h);
    await tap('ArrowRight', 'Enter', 'ArrowLeft');
    expect(focused()).toEqual(['player-play-anyway-cancel']);
    expect(screen.queryByTestId('player-channels')).toBeNull();
    await tap('ArrowRight', 'ArrowRight');
    expect(focused()).toEqual(['player-play-anyway-confirm']);
    await tap('Escape');
    expect(screen.queryByTestId('player-play-anyway-warning')).toBeNull();
    expect(focused()).toEqual(['player-retry']);
    expect(h.navCalls).toEqual([]);
    expect(retries(h)).toEqual([]);
  });

  it('reading the warning for longer than the HUD stays moves no focus', async () => {
    const { h } = await live();
    await fail(h);
    await tap('ArrowRight');
    await flush(HUD_HIDE_MS * 2);
    expect(focused()).toEqual(['player-play-anyway']);
    await tap('Enter', 'ArrowRight');
    await flush(HUD_HIDE_MS * 2);
    expect(focused()).toEqual(['player-play-anyway-confirm']);
    expect(retries(h)).toEqual([]);
    await fail(h, makeError('NETWORK_TIMEOUT'));        // another error starts again
    expect(focused()).toEqual(['player-retry']);
    expect(screen.queryByTestId('player-play-anyway-warning')).toBeNull();
  });

  it('the on-screen Back stays after the HUD hides', async () => {
    const { h } = await live();
    await fail(h);
    await flush(HUD_HIDE_MS + 10);
    fireEvent.click(screen.getByTestId('player-back'));
    expect(h.navCalls).toEqual([{ method: 'back' }]);
  });
});

describe('button row with the remote', () => {
  it('live: OK on the visible HUD enters it, Left/Right move, OK presses, Up leaves; then the keys zap and open the lists again', async () => {
    const { h, row } = await live();
    expect(focused()).toEqual([]);
    await tap('Enter');
    expect(focused()).toEqual(['player-btn-channels']);
    await tap('ArrowLeft');
    expect(focused()).toEqual(['player-btn-channels']);
    await tap('ArrowRight');
    expect(focused()).toEqual(['player-btn-guide']);
    for (let k = 0; k < 9; k++) await tap('ArrowRight');
    expect(focused()).toEqual(['player-btn-favorite']);
    await tap('ArrowDown', 'Enter');
    expect(h.data.user.isFavorite(itemKeyOf(row.ref))).toBe(true);
    await tap('Enter');
    expect(h.data.user.isFavorite(itemKeyOf(row.ref))).toBe(false);
    expect(screen.queryByTestId('player-channels')).toBeNull();
    expect(h.playback.callsOf('zap')).toEqual([]);
    await tap('ArrowUp');
    expect(focused()).toEqual([]);
    await tap('ArrowUp', 'ArrowDown');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1, -1]);
    await tap('ArrowLeft');
    expect(screen.getByTestId('player-channels')).toBeTruthy();
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(h.navCalls).toEqual([]);
  });

  it('Back leaves the row first, then Player; CH± zaps and leaves it; hiding the HUD leaves it', async () => {
    const { h } = await live();
    await tap('Enter', 'Escape');
    expect(focused()).toEqual([]);
    expect(h.navCalls).toEqual([]);
    await tap('Enter', 'PageUp');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1]);
    expect(focused()).toEqual([]);
    await tap('Enter');
    await flush(HUD_HIDE_MS + 10);
    expect(screen.queryByTestId('player-hud')).toBeNull();
    await tap('ArrowDown');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1, -1]);
    expect(focused()).toEqual([]);
    await tap('Escape');
    expect(h.navCalls).toEqual([{ method: 'back' }]);
  });

  it('a held OK only shows the HUD: it does not enter the row, open a list or pick a channel', async () => {
    const { h } = await live();
    await flush(HUD_HIDE_MS + 10);
    for (let k = 0; k < 20; k++) { act(() => keydown('Enter')); await flush(100); }
    expect(screen.getByTestId('player-hud')).toBeTruthy();
    expect(focused()).toEqual([]);
    expect(h.playback.callsOf('play')).toHaveLength(1);
  });

  it('a list opened from the row: arrows move, OK plays the channel once and the arrows zap again', async () => {
    const { h, i, list } = await live();
    await tap('Enter');
    act(() => keydown('Enter'));
    for (let k = 0; k < 10; k++) { await flush(100); act(() => keydown('Enter')); } // held: the list opens, nothing is picked
    keyup('Enter');
    const at = list.indexOf(i);
    expect(focused()).toEqual([`player-opt-${at}`]);
    expect(h.playback.callsOf('play')).toHaveLength(1);
    await tap('ArrowDown', 'ArrowDown', 'ArrowUp');
    expect(focused()).toEqual([`player-opt-${at + 1}`]);
    expect(h.playback.callsOf('zap')).toEqual([]);
    await tap('Enter');
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid).slice(1)).toEqual([1000 + list[at + 1]!]);
    expect(screen.queryByTestId('player-channels')).toBeNull();
    expect(focused()).toEqual([]);
    await tap('ArrowUp');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1]);
  });

  it('VOD: OK keeps pausing; Down enters the row, where Left/Right do not seek', async () => {
    const { h } = await movie();
    renderWith(h, <Screen nav={h.nav} />);
    await flush();
    await tap('Enter');
    expect(h.playback.state().status).toBe('paused');
    await tap('ArrowDown');
    expect(focused()).toEqual(['player-playpause']);
    await tap('ArrowRight', 'Enter');
    expect(h.playback.callsOf('seekBy').map((c) => c.args[0])).toEqual([-10]);
    expect(screen.getByTestId('player-seek').textContent).toContain('10');
    await tap('ArrowUp', 'ArrowRight');
    expect(h.playback.callsOf('seekBy').map((c) => c.args[0])).toEqual([-10, 10]);
    expect(h.playback.callsOf('zap')).toEqual([]);
  });

  it('VOD: the bar is dragged: it follows the pointer, seeks once where it is let go, and waits there for the film', async () => {
    const { h } = await movie();
    renderWith(h, <Screen nav={h.nav} />);
    await flush();
    const bar = screen.getByTestId('player-seekbar'), position = () => screen.getByTestId('player-position').textContent;
    const seeks = () => h.playback.callsOf('seekTo').map((c) => c.args[0]);
    const drag = async (type: 'mouseDown' | 'mouseMove' | 'mouseUp', x: number) => {
      fireEvent[type](bar, { clientX: x, button: 0, buttons: type === 'mouseUp' ? 0 : 1 });
      await flush(50);
    };
    await drag('mouseDown', 100);
    await drag('mouseMove', 200);                         // a quarter of the 800 px of the bar
    expect(position()).toContain('22:30 / 1:30:00');
    await flush(HUD_HIDE_MS - 1_000);
    await drag('mouseMove', 400);
    await flush(HUD_HIDE_MS - 1_000);                     // a long drag keeps the bar on screen
    expect(position()).toContain('45:00 / 1:30:00');
    expect(seeks()).toEqual([]);
    const seek = h.playback.seekTo.bind(h.playback);
    h.playback.seekTo = (n) => { seek(n); h.playback.setState({ currentTime: 65 }); }; // not there yet
    await drag('mouseUp', 400);
    expect(seeks()).toEqual([2700]);
    expect(position()).toContain('45:00 / 1:30:00');
    await act(async () => { h.playback.setState({ currentTime: 2699 }); });
    await act(async () => { h.playback.setState({ currentTime: 2710 }); });
    expect(position()).toContain('45:10 / 1:30:00');
    expect([seeks().length, h.playback.state().status]).toEqual([1, 'playing']); // and it is no tap on the film
  });

  it('mouse and touch: the buttons open their sheets, and a tap beside a sheet closes it', async () => {
    const { h } = await live();
    for (const [btn, sheet] of [['channels', 'player-channels'], ['recent', 'player-recent'], ['guide', 'player-guide']] as const) {
      fireEvent.click(screen.getByTestId(`player-btn-${btn}`));
      await flush();
      expect(screen.getByTestId(sheet)).toBeTruthy();
      fireEvent.click(btn === 'guide' ? screen.getByTestId('player-sheet-close') : screen.getByTestId('player-tap'));
      await flush();
      expect(screen.queryByTestId(sheet)).toBeNull();
    }
    expect(h.playback.callsOf('play')).toHaveLength(1);
    expect(h.navCalls).toEqual([]);
  });

  it('a sheet opened with the pointer takes the keys: OK chooses its line, not the clicked button again', async () => {
    const { h } = await live();
    await act(async () => {
      h.playback.setState({ tracks: { video: [], audio: [{ id: 'a1', supported: true }, { id: 'a2', supported: true }], text: [] } });
    });
    const button = screen.getByTestId('player-btn-audio');
    button.focus();                                     // what a click does in a browser
    fireEvent.click(button);
    await flush();
    for (const key of ['ArrowDown', 'Enter']) {
      act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
      keyup(key);
      await flush();
    }
    expect(h.playback.callsOf('selectAudio').map((c) => c.args)).toEqual([['a2']]);
  });

  it('the audio and subtitle buttons show only when there is something to choose', async () => {
    const { h } = await live();
    expect(screen.queryByTestId('player-btn-audio')).toBeNull();
    expect(screen.queryByTestId('player-btn-text')).toBeNull();
    await act(async () => {
      h.playback.setState({ tracks: { video: [{ id: 'v', height: 1080, supported: true }],
        audio: [{ id: 'a1', label: 'Italiano', supported: true }, { id: 'a2', label: 'English', supported: true }],
        text: [{ id: 't1', language: 'it', origin: 'embedded', supported: true }] } });
    });
    expect(screen.getByTestId('player-hud').textContent).toContain('FHD');
    fireEvent.click(screen.getByTestId('player-btn-audio'));
    await flush();
    await tap('ArrowDown', 'Enter');
    expect(h.playback.callsOf('selectAudio').map((c) => c.args)).toEqual([['a2']]);
    expect(screen.queryByTestId('player-audio')).toBeNull();
    expect(screen.getByTestId('player-btn-text')).toBeTruthy();
  });
});

describe('what re-renders during playback', () => {
  /** Screen reads the language once per render. */
  function countRenders(h: Harness): () => number {
    let n = 0;
    Object.defineProperty(h.services, 'locale', { get: () => { n++; return 'en'; } });
    return () => { const was = n; n = 0; return was; };
  }
  const play = async (h: Harness, from: number) => {
    for (let k = 0; k < 8; k++) await act(async () => { h.playback.setState({ currentTime: from + k / 4 }); });
  };

  it('live: nothing, with the HUD shown or hidden', async () => {
    const { h, s, list } = setup();
    const i = list[3]!, row = await resolveRow(h.data, FAKE_SOURCE_ID, i);
    expect(s.name(i)).toBe(row.name);
    notePlayed(FAKE_SOURCE_ID, i, list);
    await h.playback.play({ ref: row.ref, row });
    const renders = countRenders(h);
    renderWith(h, <Screen nav={h.nav} params={{ idx: i }} />);
    await flush();
    expect(renders()).toBeGreaterThan(0);
    await play(h, 10);
    expect(renders()).toBe(0);
    await flush(HUD_HIDE_MS + 10);
    expect(renders()).toBeGreaterThan(0);               // the HUD hid
    await play(h, 20);
    expect(renders()).toBe(0);
  });

  it('VOD: only the position follows the time', async () => {
    const { h } = await movie();
    const renders = countRenders(h);
    renderWith(h, <Screen nav={h.nav} />);
    await flush();
    renders();
    expect(screen.getByTestId('player-position').textContent).toContain('1:05 / 1:30:00');
    await play(h, 70);
    expect(screen.getByTestId('player-position').textContent).toContain('1:11 / 1:30:00');
    expect(renders()).toBe(0);
    await act(async () => { h.playback.setState({ duration: 6000 }); });
    expect(screen.getByTestId('player-position').textContent).toContain('1:11 / 1:40:00');
  });

  it('a zap to a neighbour whose row answers late still gets its programmes', async () => {
    const { h, list } = setup();
    const i = list.find((x, k) => k > 0 && h.data.hasEpg(x))!, from = list[list.indexOf(i) - 1]!;
    const row = await resolveRow(h.data, FAKE_SOURCE_ID, from);
    const next = await h.data.row(FAKE_SOURCE_ID, 'live', i);
    notePlayed(FAKE_SOURCE_ID, from, list);
    await h.playback.play({ ref: row.ref, row });
    const real = h.data.row.bind(h.data);
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    h.data.row = (...a) => gate.then(() => real(...a));
    renderWith(h, <Screen nav={h.nav} params={{ idx: from }} />);
    await flush();
    await act(async () => { h.playback.setState({ ref: next.ref, row: next }); });
    release();
    await flush(50);
    const asked = h.data.calls.filter((c) => c.method === 'epg.nowNext').map((c) => c.args[1]);
    expect(asked).toContainEqual([i]);
    expect(screen.getByTestId('player-start').textContent).toMatch(/\d/);
  });
});

describe('a live channel after Watch from start', () => {
  it('is live again once the state has no catch-up: lists, zap, OK, programme, Back to the preview', async () => {
    const { h, s, list, i } = await live({ archive: true });
    cleanup();
    renderWith(h, <Screen nav={h.nav} params={{ idx: i, preview: 1 }} />);
    await flush();
    await tap('F1');
    expect(h.playback.state().catchup).toBeDefined();
    expect(screen.getByTestId('player-position')).toBeTruthy();
    const { start, durationSec } = h.playback.state().catchup!;
    const w = await h.data.epg.window(FAKE_SOURCE_ID, [i], start, start + 1);
    expect(screen.getByTestId('player-programme').textContent).toBe(`${strings.en.catchup}${fmtTime(start)}–${fmtTime(start + durationSec)}${w.title[0]}`);
    expect(screen.queryByTestId('player-btn-channels')).toBeNull();
    await tap('ArrowLeft');
    expect(h.playback.callsOf('seekBy').map((c) => c.args[0])).toEqual([-10]);

    const other = list.find((x) => x !== i && h.data.hasEpg(x))!;
    const row = await resolveRow(h.data, FAKE_SOURCE_ID, other);
    await act(async () => { await h.playback.play({ ref: row.ref, row, idx: other }); });
    await flush();
    expect(screen.queryByTestId('player-position')).toBeNull();
    expect(screen.getByTestId('player-hud').textContent).toContain(s.name(other));
    expect(screen.getByTestId('player-start').textContent).toMatch(/\d/);
    await tap('ArrowLeft');
    expect(screen.getByTestId('player-channels')).toBeTruthy();
    await tap('Escape', 'ArrowUp', 'Enter');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1]);
    expect(h.playback.callsOf('togglePause')).toEqual([]);
    await tap('Escape', 'Escape');
    expect(h.playback.callsOf('stop')).toEqual([]);
    expect(h.playback.state().layout).toBe('preview');
  });
});

describe('status', () => {
  it('loading stays on screen after the HUD hides, and goes away with the first picture', async () => {
    const { h } = await live();
    await act(async () => { h.playback.setState({ status: 'loading' }); });
    await flush(HUD_HIDE_MS + 10);
    expect(screen.queryByTestId('player-hud')).toBeNull();
    expect(screen.getByTestId('screen-player').textContent).toContain(strings.en.loading);
    await act(async () => { h.playback.setState({ status: 'playing' }); });
    expect(screen.getByTestId('screen-player').textContent).toBe('');
  });

  it('a TV has no on-screen Back, and the focused button names its colour key', async () => {
    const { h, s, list } = setup();
    h.services.target = { ...h.services.target, deviceClass: 'tv-low' };
    const i = list.find((x) => !!(s.flags[x]! & RowFlag.archive) && h.data.hasEpg(x))!;
    const row = await resolveRow(h.data, FAKE_SOURCE_ID, i);
    notePlayed(FAKE_SOURCE_ID, i, list);
    await h.playback.play({ ref: row.ref, row, idx: i });
    renderWith(h, <Screen nav={h.nav} params={{ idx: i }} />);
    await flush();
    expect(screen.queryByTestId('player-back')).toBeNull();
    await tap('Enter', 'ArrowRight', 'ArrowRight');
    const button = screen.getByTestId('player-catchup');
    expect(focused()).toEqual(['player-catchup']);
    expect(button.parentElement!.textContent).toBe(`${strings.en.watchFromStart} · ${strings.en.keyRed}`);
    expect(getComputedStyle(button).transitionProperty).not.toContain('transform');
    await tap('Enter');
    expect(h.playback.callsOf('play').pop()!.args[0].catchup).toBeDefined();
    expect(h.playback.callsOf('play')).toHaveLength(2);
    expect(focused()).toEqual([]);
  });

  it('Italian: 24-hour clock and the episode', async () => {
    const { h } = await movie();
    h.services.locale = 'it';
    setTimeLocale('it');
    renderWith(h, <Screen nav={h.nav} params={{ season: 2, ep: 5 }} />);
    await flush();
    expect(screen.getByTestId('player-clock').textContent).toMatch(/^\d\d:\d\d$/);
    expect(screen.getByTestId('player-hud').textContent).toContain('A movie · S2 · E5');
  });
});
