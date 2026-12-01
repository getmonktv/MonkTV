// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { makeError } from '@monktv/player-core';
import { RowFlag, type RowView } from '../../contracts';
import { lockNow, unlock } from '../../data/access';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { fmtTime } from '../../lib/time';
import { notePlayed, resolveRow, useLiveSession } from '../../features/live/session';
import { harness, installLayout, press, renderWith, webKeys, type Harness } from '../live/testkit';
import { errorMessage, HUD_HIDE_MS, Screen } from './index';
import { strings } from './strings';

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeAll(() => installLayout());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); });

/** Plays channel `i` the way Live does (row resolved, session list set) and opens the Player screen. */
async function open(o: { archive?: boolean; params?: Record<string, string | number> } = {}) {
  const h: Harness = harness();
  h.services.keys = { ...h.services.keys, action: (e) => (e.key === 'MediaStop' ? 'stop' : webKeys.action(e)) };
  const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
  const list: number[] = [];
  for (let i = 0; i < 40; i++) if (!(s.flags[i]! & RowFlag.separator)) list.push(i);
  // an archive channel that has EPG, or a plain one
  const i = list.find((x) => (o.archive ? !!(s.flags[x]! & RowFlag.archive) : !(s.flags[x]! & RowFlag.archive)) && h.data.hasEpg(x))
    ?? list.find((x) => (o.archive ? !!(s.flags[x]! & RowFlag.archive) : true))!;
  const row = await resolveRow(h.data, FAKE_SOURCE_ID, i);
  const prev = list.find((x) => x !== i)!;
  notePlayed(FAKE_SOURCE_ID, prev, list);
  notePlayed(FAKE_SOURCE_ID, i, list);
  await h.playback.play({ ref: row.ref, row });
  const r = renderWith(h, <Screen nav={h.nav} params={{ idx: i, ...o.params }} />);
  await flush(10);
  return { h, s, i, row, list, prev, r };
}

describe('Player screen', () => {
  it('switches the player layer to full screen and shows the HUD, which hides after 5 s', async () => {
    const { h, row } = await open();
    expect(h.playback.callsOf('layout').map((c) => c.args[0])).toContain('full');
    expect(screen.getByTestId('player-hud').textContent).toContain(row.name);
    expect(screen.getByTestId('player-hud').textContent).toContain(String(row.num));
    expect(screen.getByTestId('player-clock').textContent).toMatch(/\d/);
    await flush(HUD_HIDE_MS + 10);
    expect(screen.queryByTestId('player-hud')).toBeNull();
    press('F4'.replace('F4', 'x')); // an unmapped key does nothing
    expect(screen.queryByTestId('player-hud')).toBeNull();
    press('Enter');
    await flush(10);
    expect(screen.getByTestId('player-hud')).toBeTruthy();
  });

  it('shows now/next from data.epg.nowNext for the current channel', async () => {
    const { h, i } = await open();
    const asked = h.data.calls.filter((c) => c.method === 'epg.nowNext').map((c) => c.args[1]);
    expect(asked).toContainEqual([i]);
    expect(h.data.hasEpg(i)).toBe(true);
    const w = await h.data.epg.nowNext(FAKE_SOURCE_ID, [i]);
    expect(screen.getByTestId('player-title').textContent).toBe(w.title[0]);
    expect(screen.getByTestId('player-start').textContent).toBe(fmtTime(w.start[0]!));
    expect(screen.getByTestId('player-end').textContent).toBe(fmtTime(w.stop[0]!));
    expect(screen.getByTestId('player-left').textContent).toMatch(/^\d+ min left$/);
    expect(screen.getByTestId('player-next').textContent).toBe(`${strings.en.next} · ${fmtTime(w.start[1]!)} ${w.title[1]}`);
  });

  it('now/next is empty while it loads, then shows both programmes or "No information"', async () => {
    const { h, s, list, i } = await open();
    const real = h.data.epg.nowNext;
    const without = list.find((x) => !h.data.hasEpg(x))!;
    const row = await resolveRow(h.data, FAKE_SOURCE_ID, without);
    let answer!: () => void;
    const answered = new Promise<void>((r) => { answer = r; });
    h.data.epg.nowNext = async (source, idx) => { await answered; return real(source, idx); };
    await act(async () => { h.playback.setState({ ref: row.ref, row }); });  // a zap to a channel without EPG
    const programme = () => screen.getByTestId('player-programme').textContent!;
    expect(programme()).toBe(strings.en.live);
    press('g');
    await flush(10);
    const p = list.indexOf(without);
    const rows = list.slice(Math.max(0, p - 2), p + 3);
    const lines = () => Array.from(screen.getByTestId('player-guide').children).slice(1).map((e) => e.textContent);
    expect(lines()).toEqual(rows.map((x) => s.name(x)));
    answer();
    await flush(10);
    expect(programme()).toBe(`${strings.en.live}${strings.en.noInfo}`);
    const w = await real(FAKE_SOURCE_ID, rows);
    expect(rows.some((x) => h.data.hasEpg(x))).toBe(true);
    expect(lines()).toEqual(rows.map((x, k) => {
      const a = w.offsets[k]!;
      return s.name(x) + (h.data.hasEpg(x) ? `${fmtTime(w.start[a]!)} ${w.title[a]}  ·  ${fmtTime(w.start[a + 1]!)} ${w.title[a + 1]}` : strings.en.noInfo);
    }));
    expect(i).not.toBe(without);
  });

  it('Up/Down and CH± zap', async () => {
    const { h } = await open();
    press('ArrowUp'); press('ArrowDown'); press('PageUp'); press('PageDown');
    expect(h.playback.callsOf('zap').map((c) => c.args[0])).toEqual([1, -1, 1, -1]);
  });

  it('Left opens the channel list, Right the last channels, Guide the mini-guide; Back closes', async () => {
    const { h, s, list, prev } = await open();
    press('ArrowLeft');
    await flush(10);
    expect(screen.getByTestId('player-channels').textContent).toContain(s.name(list[0]!));
    press('Escape');
    await flush(10);
    expect(screen.queryByTestId('player-channels')).toBeNull();
    press('ArrowRight');
    await flush(10);
    const recent = screen.getByTestId('player-recent');
    expect(recent.querySelectorAll('[data-testid^="player-opt-"]').length).toBe(useLiveSession.getState().recent.length);
    // picking a recent channel plays it
    fireEvent.click(screen.getByTestId('player-opt-1'));
    await flush(10);
    expect(h.playback.callsOf('play').map((c) => c.args[0].ref.rid)).toContain(1000 + prev);
    press('g');
    await flush(10);
    expect(screen.getByTestId('player-guide')).toBeTruthy();
    press('Escape');
    await flush(10);
    expect(screen.queryByTestId('player-guide')).toBeNull();
    expect(h.navCalls).toHaveLength(0);
  });

  it('audio and subtitle pickers list PlaybackState tracks and call the selectors', async () => {
    const { h } = await open();
    await act(async () => {
      h.playback.setState({
        tracks: { video: [], audio: [{ id: 'a1', language: 'it', label: 'Italiano', supported: true }, { id: 'a2', language: 'en', label: 'English', supported: true }],
          text: [{ id: 't1', language: 'it', origin: 'embedded', supported: true }] },
        selection: { video: 'auto', audio: 'a1', text: null },
      });
    });
    press('F3');
    await flush(10);
    expect(screen.getByTestId('player-audio').textContent).toContain('✓ Italiano');
    fireEvent.click(screen.getByTestId('player-opt-1'));
    expect(h.playback.callsOf('selectAudio').map((c) => c.args)).toEqual([['a2']]);
    press('F4');
    await flush(10);
    expect(screen.getByTestId('player-text').textContent).toContain(strings.en.off);
    fireEvent.click(screen.getByTestId('player-opt-1'));
    expect(h.playback.callsOf('selectText').map((c) => c.args)).toEqual([['t1']]);
  });

  it("offers catch-up 'watch from start' only for archive channels", async () => {
    const plain = await open();
    expect(screen.queryByTestId('player-catchup')).toBeNull();
    press('F1');
    expect(plain.h.playback.callsOf('play')).toHaveLength(1);
    cleanup();
    const { h, i } = await open({ archive: true });
    if (!h.data.hasEpg(i)) return; // no programme → nothing to start from
    expect(screen.getByTestId('player-catchup')).toBeTruthy();
    press('F1');
    const last = h.playback.callsOf('play').pop()!.args[0];
    expect(last.catchup).toBeDefined();
    expect(last.catchup!.durationSec).toBeGreaterThan(0);
    expect(last).not.toHaveProperty('idx');             // its index may come from the session cache
  });

  it('while the next stream opens, the HUD says Loading', async () => {
    const { h } = await open();
    await act(async () => { h.playback.setState({ status: 'loading' }); });
    expect(screen.getByTestId('player-hud').textContent).toContain(strings.en.loading);
  });

  it('shows the connections of the last account answer, only when both numbers are known, and asks nothing', async () => {
    const { h } = await open();
    const line = () => screen.queryByTestId('player-connections')?.textContent;
    const checkedAt = Date.now(), before = h.data.calls.length;
    const answer = async (info: { activeConnections?: number; maxConnections?: number } | undefined) => {
      await act(async () => {
        if (info) h.data.accounts.set(FAKE_SOURCE_ID, { info, checkedAt }); else h.data.accounts.delete(FAKE_SOURCE_ID);
        h.data.emitSync(h.data.sync.status());
      });
    };
    expect(line()).toBeUndefined();
    await answer({ maxConnections: 3 });
    expect(line()).toBeUndefined();
    await answer({ activeConnections: 1 });
    expect(line()).toBeUndefined();
    await answer({ activeConnections: 0, maxConnections: 3 });
    expect(line()).toBe(`Connections 0 of 3 (last known, ${fmtTime(Math.floor(checkedAt / 1000))})`);
    await answer(undefined);
    expect(line()).toBeUndefined();
    expect(h.data.calls.length).toBe(before);
    expect(strings.it.connections).toContain('Connessioni {active} di {max}');
  });

  it('an add-on stream has the film controls and no favourite', async () => {
    const h: Harness = harness();
    const row = { ref: { source: 'addons', kind: 'movie' as const, rid: 'tt0000001' }, name: 'A film', ext: 0 };
    await h.playback.play({ ref: row.ref, row, direct: { url: 'https://media.example.net/a.mp4' } });
    renderWith(h, <Screen nav={h.nav} />);
    await flush(10);
    expect(screen.getByTestId('player-playpause')).toBeTruthy();
    expect(screen.queryByTestId('player-btn-favorite')).toBeNull();
  });

  it('a film that ended offers Play', async () => {
    const h: Harness = harness();
    const row = { ref: { source: FAKE_SOURCE_ID, kind: 'movie' as const, rid: 1 }, name: 'A movie', ext: 3, containerExt: 3 };
    await h.playback.play({ ref: row.ref, row });
    renderWith(h, <Screen nav={h.nav} />);
    await flush(10);
    expect(screen.getByTestId('player-playpause').getAttribute('aria-label')).toBe(strings.en.pause);
    await act(async () => { h.playback.setState({ status: 'ended' }); });
    expect(screen.getByTestId('player-playpause').getAttribute('aria-label')).toBe(strings.en.play);
  });

  it('shows typed error messages', async () => {
    const { h } = await open();
    await act(async () => { h.playback.setState({ status: 'error', error: makeError('NETWORK_CORS') }); });
    const box = screen.getByTestId('player-error');
    expect(box.textContent).toContain(strings.en.errorTitle);
    expect(box.textContent).toContain('NETWORK_CORS');
    expect(errorMessage(makeError('NETWORK_CORS'), strings.en)).toBe(strings.en[`err_${makeError('NETWORK_CORS').category}` as keyof typeof strings.en]);
  });

  it('a full account is told with its numbers, or as rate-limited without them', () => {
    const msg = (params: Record<string, unknown>, t: Parameters<typeof errorMessage>[1]) =>
      errorMessage(makeError('NETWORK_RATE_LIMITED', { params: { reason: 'account-full', ...params } }), t);
    expect(msg({ active: 2, max: 3 }, strings.en)).toBe('This account is full: 2 of 3 connections are in use on the provider. Retry when one is free.');
    expect(msg({ active: 0, max: 1 }, strings.it)).toBe('Questo account è pieno: 0 connessioni su 1 sono in uso presso il provider. Riprova quando se ne libera una.');
    expect(msg({ max: 1 }, strings.en)).toContain('full: 1 of 1 connections');
    expect(msg({ active: null, max: 1 }, strings.en)).toContain('full: 1 of 1 connections');
    for (const params of [{}, { active: 1 }, { active: 1, max: '1' }]) expect(msg(params, strings.en)).toBe(strings.en['err_rate-limit']);
  });

  it('account full: Play anyway shows the warning first; only the explicit confirm forces one attempt (R2)', async () => {
    const { h } = await open();
    const retries = () => h.playback.callsOf('retry').map((c) => c.args[0]);
    const full = makeError('NETWORK_RATE_LIMITED', { params: { reason: 'account-full', active: 1, max: 1 } });
    await act(async () => { h.playback.setState({ status: 'error', error: full }); });
    expect(screen.getByTestId('player-error').textContent).toContain(errorMessage(full, strings.en));
    await flush(HUD_HIDE_MS + 10);
    expect(screen.queryByTestId('player-tap')).toBeNull(); // no full-screen tap layer over the buttons (pointer, touch)
    fireEvent.click(screen.getByTestId('player-play-anyway'));
    await flush(10);
    expect(retries()).toEqual([]);                      // nothing is played by the first press
    expect(screen.getByTestId('player-play-anyway-warning').textContent).toContain(strings.en.playAnywayWarning);
    expect(strings.en.playAnywayWarning).toMatch(/may disconnect another viewer on this account/);
    fireEvent.click(screen.getByTestId('player-play-anyway-cancel'));
    await flush(10);
    expect(screen.queryByTestId('player-play-anyway-warning')).toBeNull();
    expect(retries()).toEqual([]);
    press('Enter');                                     // OK on the error screen is Retry, never Play anyway
    await flush(10);
    expect(retries()).toEqual([undefined]);
    fireEvent.click(screen.getByTestId('player-play-anyway'));
    await flush(10);
    fireEvent.click(screen.getByTestId('player-play-anyway-confirm'));
    await flush(10);
    expect(retries()).toEqual([undefined, { force: true }]);
    // A refusal (stream-limit) offers Retry only.
    await act(async () => { h.playback.setState({ status: 'error', error: makeError('NETWORK_HTTP_STATUS', { params: { httpStatus: 458, reason: 'stream-limit' } }) }); });
    expect(screen.getByTestId('player-retry')).toBeTruthy();
    expect(screen.queryByTestId('player-play-anyway')).toBeNull();
  });

  it('another tab plays: its own error, with Retry and never Play anyway', async () => {
    const { h } = await open();
    const error = makeError('NETWORK_RATE_LIMITED', { params: { reason: 'other-tab' } });
    await act(async () => { h.playback.setState({ status: 'error', error }); });
    expect(screen.getByTestId('player-error').textContent).toContain('This app is already playing in another tab.');
    expect(errorMessage(error, strings.it)).toContain('un’altra scheda');
    expect(screen.getByTestId('player-retry')).toBeTruthy();
    expect(screen.queryByTestId('player-play-anyway')).toBeNull();
  });

  it('Back stops playback, marks returning for nav:back-focused and pops through nav', async () => {
    const { h } = await open();
    press('Escape');
    expect(useLiveSession.getState().returning).toBe(true);
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    expect(h.navCalls).toEqual([{ method: 'back' }]);
  });

  it('Back hides the player layer, so no black full-screen video stays over Live', async () => {
    const { h } = await open();
    press('Escape');
    const modes = h.playback.callsOf('layout').map((c) => c.args[0]);
    expect(modes[modes.length - 1]).toBe('hidden');
    expect(h.playback.state().layout).toBe('hidden');
  });

  it('VOD: OK pauses/resumes, Left/Right and RW/FF seek, the HUD shows position/duration; no live overlays', async () => {
    const h: Harness = harness();
    const row = { ref: { source: FAKE_SOURCE_ID, kind: 'movie' as const, rid: 1 }, name: 'A movie', ext: 3, containerExt: 3 };
    await h.playback.play({ ref: row.ref, row });
    await act(async () => { h.playback.setState({ currentTime: 65, duration: 5400 }); });
    renderWith(h, <Screen nav={h.nav} />);
    await flush(10);
    expect(screen.getByTestId('player-position').textContent).toContain('1:05 / 1:30:00');
    press('Enter');
    expect(h.playback.callsOf('togglePause')).toHaveLength(1);
    press(' ');
    expect(h.playback.callsOf('togglePause')).toHaveLength(2);
    press('ArrowRight'); press('ArrowLeft'); press('MediaFastForward'); press('MediaRewind');
    expect(h.playback.callsOf('seekBy').map((c) => c.args[0])).toEqual([10, -10, 30, -30]);
    press('ArrowUp');
    expect(h.playback.callsOf('zap')).toHaveLength(0);
    expect(screen.queryByTestId('player-channels')).toBeNull();
    // pointer controls
    fireEvent.click(screen.getByTestId('player-playpause'));
    expect(h.playback.callsOf('togglePause')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('player-back'));
    expect(h.navCalls).toEqual([{ method: 'back' }]);
  });

  it('Back returns to the preview pane when Live previews first', async () => {
    const { h } = await open({ params: { preview: 1 } });
    press('Escape');
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.playback.callsOf('layout').pop()!.args[0]).toBe('preview');
  });
});

describe('Player without a ref (its stream closes or the app is hidden)', () => {
  const close = (h: Harness) => act(async () => { h.playback.setState({ status: 'playing', layout: 'hidden', ref: undefined }); });

  it('keeps the channel: a pick plays from its source, not from the active one', async () => {
    const { h } = await open();
    await close(h);
    h.data.activeSource = () => 'src_b';
    await act(async () => { h.playback.setState({}); });
    press('ArrowLeft');
    await flush(10);
    fireEvent.click(screen.getByTestId('player-channels').querySelector('[data-testid^="player-opt-"]')!);
    await flush(10);
    const plays = h.playback.callsOf('play').map((c) => c.args[0].ref.source);
    expect(plays).toEqual([FAKE_SOURCE_ID, FAKE_SOURCE_ID]);
  });

  it('VOD stays VOD: no zap and no channel list', async () => {
    const h: Harness = harness();
    const row = { ref: { source: FAKE_SOURCE_ID, kind: 'movie' as const, rid: 1 }, name: 'A movie', ext: 3, containerExt: 3 };
    await h.playback.play({ ref: row.ref, row });
    renderWith(h, <Screen nav={h.nav} />);
    await flush(10);
    await close(h);
    press('ArrowUp'); press('ArrowLeft');
    await flush(10);
    expect(h.playback.callsOf('zap')).toHaveLength(0);
    expect(screen.queryByTestId('player-channels')).toBeNull();
    expect(screen.getByTestId('player-position')).toBeTruthy();
    press('Escape');
    expect(h.playback.callsOf('stop')).toHaveLength(1);
    expect(h.playback.state().layout).toBe('hidden');
  });

  it('Watch from start shows its stream full screen', async () => {
    const { h } = await open({ archive: true });
    expect(screen.getByTestId('player-catchup')).toBeTruthy();
    await close(h);
    press('F1');
    expect(h.playback.callsOf('play').pop()!.args[0].catchup).toBeDefined();
    expect(h.playback.state().layout).toBe('full');
  });

  it('Back to the preview pane keeps the play saved for show', async () => {
    const { h } = await open({ params: { preview: 1 } });
    await close(h);
    press('Escape');
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.playback.state().layout).toBe('preview');
  });
});

describe('Player: a channel pick whose row is still read', () => {
  /** Opens Player and its channel list; `choose(k)` picks the k-th option on screen, whose row waits for the test. */
  async function pick(o: Parameters<typeof open>[0] = {}) {
    const x = await open(o);
    const real = x.h.data.row.bind(x.h.data);
    const rows: { i: number; open(): void }[] = [];
    x.h.data.row = (source, kind, i) => new Promise<RowView>((resolve) => { rows.push({ i, open: () => resolve(real(source, kind, i)) }); });
    press('ArrowLeft');
    await flush(10);
    const choose = async (k: number): Promise<{ i: number; open(): void }> => {
      const n = rows.length;
      fireEvent.click(x.r.container.querySelectorAll('[data-testid^="player-opt-"]')[k]!);
      await flush(0);
      expect(rows.length).toBe(n + 1);
      return rows[n]!;
    };
    return { ...x, choose };
  }
  const full = makeError('NETWORK_RATE_LIMITED', { params: { reason: 'account-full', active: 1, max: 1 } });
  const closeOverlay = async () => { press('Escape'); await flush(10); };
  const fail = async (h: Harness) => {
    await act(async () => { h.playback.setState({ status: 'error', error: full }); });
  };

  it.each<[string, (x: Awaited<ReturnType<typeof pick>>) => Promise<void> | void]>([
    ['Stop', () => press('MediaStop')],
    ['the on-screen Back', () => { fireEvent.click(screen.getByTestId('player-back')); }],
    ['Back', async () => { await closeOverlay(); press('Escape'); }],
    ['CH+ in the channel list', () => press('PageUp')],
    ['CH- in the channel list', () => press('PageDown')],
    ['CH+', async () => { await closeOverlay(); press('PageUp'); }],
    ['Down', async () => { await closeOverlay(); press('ArrowDown'); }],
    ['OK = Retry', async ({ h }) => { await closeOverlay(); await fail(h); press('Enter'); }],
    ['the Retry button', async ({ h }) => { await fail(h); fireEvent.click(screen.getByTestId('player-retry')); }],
    ['Play anyway', async ({ h }) => {
      await fail(h);
      fireEvent.click(screen.getByTestId('player-play-anyway'));
      await flush(10);
      fireEvent.click(screen.getByTestId('player-play-anyway-confirm'));
    }],
    ['leaving the screen', ({ r }) => { r.unmount(); }],
  ])('%s cancels it', async (_n, act2) => {
    const x = await pick();
    const row = await x.choose(0);
    const recent = useLiveSession.getState().recent;
    await act2(x);
    await flush(10);
    row.open();
    await flush(50);
    expect(x.h.playback.callsOf('play')).toHaveLength(1);  // only the one that opened Player
    expect(useLiveSession.getState().recent).toEqual(recent);
  });

  it('Watch from start cancels it', async () => {
    const x = await pick({ archive: true });
    expect(x.h.data.hasEpg(x.i)).toBe(true);
    const row = await x.choose(0);
    await closeOverlay();
    press('F1');
    await flush(10);
    row.open();
    await flush(50);
    const plays = x.h.playback.callsOf('play').map((c) => c.args[0]);
    expect(plays).toHaveLength(2);
    expect(plays[1]!.catchup).toBeDefined();
  });

  it.each([['in order', [0, 1]], ['the newest first', [1, 0]]])('two picks, rows answering %s: only the newest plays', async (_n, order) => {
    const x = await pick();
    const rows = [await x.choose(0), await x.choose(1)];
    for (const k of order as number[]) { rows[k]!.open(); await flush(10); }
    expect(x.h.playback.callsOf('play').map((c) => c.args[0].ref.rid).slice(1)).toEqual([1000 + rows[1]!.i]);
    expect(useLiveSession.getState().recent[0]).toBe(rows[1]!.i);
  });

  it('Back to the preview pane cancels it and keeps the stream', async () => {
    const x = await pick({ params: { preview: 1 } });
    const row = await x.choose(0);
    fireEvent.click(screen.getByTestId('player-back'));
    x.r.unmount();
    row.open();
    await flush(50);
    expect(x.h.playback.callsOf('play')).toHaveLength(1);
    expect(x.h.playback.callsOf('stop')).toHaveLength(0);
    expect(x.h.playback.callsOf('layout').pop()!.args[0]).toBe('preview');
  });
});

describe('Player parental locks', () => {
  it('channel list, last channels and mini-guide leave hidden rows out; a relock keeps the stream but nothing hidden starts', async () => {
    const x = await open();
    act(unlock);
    const { h, s, list, i } = x;
    const cat = s.categories.findIndex((_c, c) => Array.from(s.members(c)).includes(list[list.length - 1]!));
    const hidden = new Set(s.members(cat)), hiddenRow = list.find((r) => hidden.has(r))!;
    expect(hidden.has(i)).toBe(false);
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [s.categories[cat]!.rid] });
    act(() => { notePlayed(FAKE_SOURCE_ID, hiddenRow, list); notePlayed(FAKE_SOURCE_ID, i, list); });
    // Whole labels ("✓ 12 Name", "Name"): one name can be part of another.
    const has = (id: string, row: number) => Array.from(screen.getByTestId(id).querySelectorAll('*'))
      .some((e) => [s.name(row), `${s.num![row]} ${s.name(row)}`].includes(e.textContent!.replace(/^✓ /, '')));
    press('ArrowRight');
    await flush(50);
    expect(has('player-recent', hiddenRow)).toBe(true);
    const k = screen.getAllByTestId(/^player-opt-/).findIndex((e) => e.textContent!.includes(s.name(hiddenRow)));
    // A pick whose row is still read when the lock closes.
    const real = h.data.row.bind(h.data);
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    h.data.row = (...a) => gate.then(() => real(...a));
    const before = h.playback.callsOf('play').length;
    await act(async () => { screen.getAllByTestId(/^player-opt-/)[k]!.click(); });
    act(lockNow);
    release();
    await flush(50);
    expect(h.playback.callsOf('play')).toHaveLength(before);
    expect(h.playback.callsOf('stop')).toHaveLength(0);
    expect(h.playback.state().status).toBe('playing');
    expect(has('player-recent', hiddenRow)).toBe(false);
    expect(has('player-recent', i)).toBe(true);
    for (const [key, id] of [['ArrowLeft', 'player-channels'], ['g', 'player-guide']] as const) {
      press('Escape');
      await flush(10);
      press(key);
      await flush(50);
      expect(list.some((r) => has(id, r))).toBe(true);
      expect(Array.from(hidden).some((r) => has(id, r))).toBe(false);
    }
  });
});

describe('strings', () => {
  it('exist in both locales for Player', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
