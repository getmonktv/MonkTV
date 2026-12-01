// @vitest-environment jsdom
// Seeded random scripts over the whole app (start-play.testkit): OK, digits, CH±, picks, Back, Retry, Play anyway, leaving
// and coming back, hide and show, revokes, relocks and refreshes, with slow rows, panel answers, lookups and closes. A small
// model says which channel the newest action wants. At every load(): no stream is open or closing, it is that channel, no
// newer press still reads its row, and the panel did not say full last. At every open: one stream, one lease, the app
// shown, and no stop or leave before it. Every 20 ms and at the end: see `sample`, `end`.
// More seeds, one mode at a time (it is heavy): RANDOM_MODE=hide RANDOM_FROM=3 RANDOM_RUNS=298 nice -n 15 vitest run
// --maxWorkers=2 start-play.random (RANDOM_LOG=1 prints the scripts).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { makeError } from '@monktv/player-core';
import { RowFlag } from '../contracts';
import { isBlocked, lockNow, unlock } from '../data/access';
import { getCurrentFocusKey, setFocus } from '../focus';
import { FAKE_SOURCE_ID } from '../testing/fake-data';
import { press } from '../screens/live/testkit';
import { flush, loadScreens, startApp } from './start-play.testkit';

declare const process: { env: Record<string, string | undefined> };
const env = process.env;
const MODES = ['plain', 'hide', 'revoke', 'refresh', 'lock', 'full', 'faults', 'all'] as const;
type Mode = (typeof MODES)[number];

beforeAll(loadScreens);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); });

function mulberry(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runs one script and returns what went wrong, with its log. */
async function script(mode: Mode, seed: number): Promise<{ bad: string[]; log: string }> {
  const rnd = mulberry(seed * 7919 + 101);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
  const on = (m: Mode): boolean => mode === m || mode === 'all';
  const previews = rnd() < 0.5, rowMs = pick([0, 0, 30, 400, 1200]), tuneMs = pick([0, 0, 30, 400]), indexMs = pick([0, 100]);
  const bad = new Set<string>(), t0 = Date.now(), log: string[] = [];
  const say = (s: string): void => { log.push(`${Date.now() - t0}:${s}`); };
  const max = on('full') ? pick([1, 2]) : 5;
  let hidden = false, forced = false, asked = 0, revoked = false, lockedAt = -1e9, refreshedAt = -1e9;
  // ── The model ──
  /** The channel the newest action wants: null = nothing, undefined = not known (until the next press, stop or leave). */
  let want: number | null | undefined = null;
  /** What hide left in an error, so nothing may open before the user acts. */
  let parked = false;
  /** A press reads its row until then; `zap`: CH± steps from `base`, whose session has not been replaced yet. */
  let readingUntil = -1, digitsAt: number | undefined, zap: { base: number; n: number } | undefined;
  const reading = (): boolean => Date.now() < readingUntil;
  const a = await startApp({
    previews, stop: pick([0, 80, 500]), load: pick([0, 50, 700]), admit: pick([0, 400, 2000]),
    row: () => rowMs, tuneRow: () => tuneMs, index: () => indexMs, max, others: on('full') ? pick([0, 1, 2]) : 0,
    onAnswer: (count) => { asked = count; },                // a viewer who joins after the answer is not seen
    fails: () => (on('faults') && rnd() < 0.2 ? pick([makeError('UNSUPPORTED_CONTAINER', {}), makeError('NETWORK_FORBIDDEN', { params: { httpStatus: 403 } }), makeError('NETWORK_UNREACHABLE', {})]) : undefined),
    // The decision to open: the newest action, room on the account, and nothing hidden.
    onLoad: (rid) => {
      digitsDue(rid === rid12 ? Date.now() : Date.now() - 1); // in the same millisecond either may come first
      say(`load ${rid}`);
      if (a.player.open) bad.add('load with a stream open, or still closing');
      if (reading()) bad.add('load while a newer press reads its row');
      if (typeof want === 'number' && want !== rid) bad.add('load of an older action');
      if (parked) bad.add('an error started again by itself');
      if (!forced && asked + 1 > max) bad.add('open after the panel said full'); // it is not asked on a channel change
      forced = false;
      const i = a.indexOfRid(rid);
      if (isBlocked(a.h.data, FAKE_SOURCE_ID, 'live', i) && Date.now() - lockedAt > indexMs + 20) bad.add('load of a hidden channel');
    },
    onOpen: (rid) => {
      say(`OPEN ${rid}`);
      if (a.player.open !== 1) bad.add('two open streams');
      if (a.x.leases !== 1) bad.add(`open with ${a.x.leases} leases`);
      if (hidden) bad.add('open while hidden');
      if (want === null && Date.now() - lockedAt > indexMs + 20) bad.add('open after stop, leave or relock');
    },
  });
  const refNow = (): number | undefined => { const r = a.playback.state().ref; return r && r.kind === 'live' ? Number(r.rid) : undefined; };
  const blocked = (i: number): boolean => isBlocked(a.h.data, FAKE_SOURCE_ID, 'live', i);
  /** Rows of Live's list (All), and the channels CH± walks. */
  const shown = (): number[] => Array.from(a.section().order('provider')).filter((i) => !blocked(i));
  const stepped = (rid: number, n: number): number => {
    const l = shown().filter((i) => !(a.section().flags[i]! & RowFlag.separator));
    const p = l.indexOf(a.indexOfRid(rid));
    return p < 0 ? NaN : a.ridAt(l[(((p + n) % l.length) + l.length) % l.length]!);
  };
  const acted = (): void => { parked = false; revoked = false; forced = false; zap = undefined; };
  const rid12 = a.ridAt(a.section().num!.indexOf(12));
  /** A press on `rid`: from now on the newest, once its row is read. */
  const pressed = (rid: number): void => { acted(); want = rid; readingUntil = Date.now() + rowMs; };
  const stopped = (): void => { acted(); want = null; readingUntil = -1; digitsAt = undefined; };
  const commitDigits = (): void => { digitsAt = undefined; pressed(rid12); };
  /** The digits are pressed by their own timer, between two samples. */
  const digitsDue = (now = Date.now()): void => {
    const at = digitsAt === undefined ? Infinity : digitsAt + 2000;
    if (now < at) return;
    say('12 commits');
    commitDigits();
    readingUntil = at + rowMs;
  };
  const channel = (d: 1 | -1): void => {
    const zapped = vi.spyOn(a.playback, 'zap');
    const base = refNow(), was = parked;
    press(d > 0 ? 'PageUp' : 'PageDown');
    // The old controller answers nothing: it acts whenever it has a live session.
    const acts = zapped.mock.results.some((r) => r.value === true || (r.value === undefined && base !== undefined && !hidden));
    zapped.mockRestore();
    say(`ch${d}${acts ? '' : ' (nothing)'}`);
    if (!acts || base === undefined) { parked = was; return; }
    const n = zap && zap.base === base ? zap.n + d : d;
    const known = want !== undefined;
    acted();
    zap = { base, n };
    readingUntil = -1;
    digitsAt = undefined;
    const to = stepped(base, n);
    want = known && !Number.isNaN(to) ? to : undefined;
  };

  // ── Every 20 ms ──
  const since: Record<string, number> = {};
  const lasts = (name: string, is: boolean, ms: number, limit: number): void => {
    since[name] = is ? (since[name] ?? 0) + ms : 0;
    if (since[name]! > limit) bad.add(name);
  };
  const sample = (ms: number): void => {
    const s = a.playback.state(), top = a.top();
    if (zap && refNow() !== zap.base) zap = undefined;
    if (digitsAt !== undefined && top !== 'live') digitsAt = undefined;
    digitsDue();
    if (s.status === 'playing') asked = 0;                // it had room, or Play anyway overrode the answer
    if (a.player.open > 1) bad.add('two open streams');
    if (a.player.now !== undefined && a.x.leases !== 1) bad.add('a stream without a lease');
    if (a.x.leases > 1) bad.add('two leases');
    const playing = a.player.now !== undefined && s.status === 'playing' && !hidden;
    lasts('a stream with no picture', playing && s.layout === 'hidden' && !reading(), ms, 100);
    lasts('full-screen video over another screen', playing && s.layout === 'full' && top !== 'player', ms, 100);
    lasts('a stream behind another screen', playing && top !== 'player' && top !== 'live' && !reading(), ms, 100);
    lasts('Player with nothing playing', top === 'player' && s.status === 'idle' && a.player.open === 0 && !hidden && !revoked && !reading(), ms, 100);
  };
  const run = async (ms: number): Promise<void> => {
    for (let left = ms; left >= 0; left -= 20) {
      await flush(Math.min(20, Math.max(left, 0)));
      sample(20);
      if (!left) break;
    }
  };

  // ── The script ──
  const focusOk = async (pos: number): Promise<void> => {
    const i = shown()[pos];
    if (i === undefined || a.section().flags[i]! & RowFlag.separator || !document.querySelector(`[data-testid="live-row-${pos}"]`)) return;
    if (Date.now() - refreshedAt < 300) return;           // Live ignores OK until it has found the focused channel again
    await act(async () => { await setFocus(`live-ch-${pos}`); });
    if (getCurrentFocusKey() !== `live-ch-${pos}`) return;
    if (digitsAt !== undefined) { say('ok (12)'); commitDigits(); } else { say(`ok ${a.ridAt(i)}`); pressed(a.ridAt(i)); }
    press('Enter');
    await flush(0);
  };
  const lockCat = a.section().categories[0]!.rid;
  if (on('lock')) await a.h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [lockCat] });
  if (on('lock') && rnd() < 0.7) { await act(async () => { unlock(); }); await flush(20); }
  if (rnd() < 0.5) { await focusOk(pick([3, 4, 6])); await run(15_000); }
  for (let k = 0, n = 5 + Math.floor(rnd() * 12); k < n; k++) {
    const top = a.top(), x = rnd();
    if (on('full') && rnd() < 0.1) { a.t.others = pick([0, 1, 2]); say(`others ${a.t.others}`); }
    if (on('hide') && rnd() < (hidden ? 0.45 : 0.15)) {
      hidden = !hidden;
      say(hidden ? 'hide' : 'show');
      const s = a.playback.state();
      if (hidden && s.ref) {
        if (zap) { want = zap.base; zap = undefined; }    // a waiting CH± is dropped
        if (s.status === 'error') { if (!reading()) { parked = true; want = undefined; } }
      }
      await a.hide(hidden);
    } else if (on('revoke') && rnd() < 0.12) {
      let did = false;
      await act(async () => { did = a.x.revoke(); });
      if (did) { say('revoke'); zap = undefined; revoked = true; if (!reading() && !hidden && refNow() === undefined) want = null; } // else it was the lease of the stream before
    } else if (on('refresh') && rnd() < 0.12) {
      const by = pick([1, 2, 5]);
      say(`refresh ${by}`);
      if (reading()) { want = undefined; readingUntil = -1; } // that press plays nothing
      if (zap || digitsAt !== undefined) want = undefined;    // which catalogue answers first is not modelled
      zap = undefined;
      refreshedAt = Date.now();
      await a.refresh(by);
    } else if (on('lock') && rnd() < 0.12) {
      const locking = rnd() < 0.6;
      say(locking ? 'lock' : 'unlock');
      const pending = reading() || !!zap || digitsAt !== undefined;
      await act(async () => { if (locking) lockNow(); else unlock(); });
      if (locking) {
        lockedAt = Date.now();
        // The item that plays, or that waits for show, stops when it is hidden: its Player closes too.
        if (pending || want === undefined) { want = undefined; readingUntil = -1; } else if (want !== null && blocked(a.indexOfRid(want))) want = null;
        digitsAt = undefined;
        revoked = true;
      } else if (zap) want = undefined;
      zap = undefined;
    } else if (on('faults') && rnd() < 0.1) {
      if (a.player.drop(pick([makeError('NETWORK_UNREACHABLE', {}), makeError('NETWORK_FORBIDDEN', { params: { httpStatus: 403 } })]))) say('drop');
    } else if (top === 'live') {
      if (x < 0.5) await focusOk(pick([3, 4, 6]));
      else if (x < 0.62) { say('home'); stopped(); await a.go(() => a.nav.push('home')); }
      else if (x < 0.68) { say('guide'); stopped(); press('g'); await flush(1); }
      else if (x < 0.88 || on('lock') || digitsAt !== undefined) channel(pick([1, -1]));
      else { say('12'); press('1'); press('2'); digitsAt = Date.now(); }
    } else if (top === 'player') {
      const find = (id: string): Element | null => document.querySelector(`[data-testid="${id}"]`);
      const retry = find('player-retry');
      if (retry && x < 0.5) {
        const rid = refNow();
        if (x < 0.25 || !find('player-play-anyway')) { say('retry'); acted(); want = rid; readingUntil = -1; fireEvent.click(retry); } else {
          fireEvent.click(find('player-play-anyway')!);
          await flush(0);
          say('play anyway');
          acted();
          want = rid;
          readingUntil = -1;
          forced = !hidden;
          fireEvent.click(find('player-play-anyway-confirm')!);
        }
      } else if (x < 0.5) {
        const keeps = previews && a.entry().params?.preview === 1, wasReading = reading();
        press('Escape');                                  // may only close a list or a warning
        await flush(0);
        say(a.top() === 'player' ? 'close' : keeps ? 'back to the preview' : 'back');
        if (a.top() !== 'player') {
          if (!keeps) stopped(); else if (wasReading) { want = undefined; readingUntil = -1; } // only the pick is cancelled
        }
      } else if (x < 0.75) channel(pick([1, -1]));
      else {
        press('ArrowLeft');
        await flush(5);
        const i = shown()[pick([3, 4, 6])]!, name = a.section().name(i);
        const option = Array.from(document.querySelectorAll('[data-testid^="player-opt-"]')).find((e) => e.textContent!.includes(name));
        if (option) { say(`pick ${a.ridAt(i)}`); pressed(a.ridAt(i)); fireEvent.click(option); if (Date.now() - lockedAt < 2 * indexMs + 20) { want = undefined; readingUntil = -1; } } // the relock may close Player, and the pick with it
        else if (document.querySelector('[data-testid="player-channels"]')) press('Escape');
      }
    } else if (x < 0.45) { say('return'); stopped(); await a.go(() => a.nav.back()); }
    else if (top === 'home' && x < 0.85) {
      const i = a.indexOfRid(pick([1003, 1004, 1006])), card = document.querySelector(`[data-testid="fav-open-${i}"]`);
      if (card) { say(`favourite ${a.ridAt(i)}`); pressed(a.ridAt(i)); fireEvent.click(card); await flush(0); }
    } else if (top === 'guide' && x < 0.85) {
      const pos = pick([3, 4, 6]), i = shown()[pos]!, row = document.querySelector(`[data-testid="guide-row-${pos}"]`)?.querySelector('[data-testid^="guide-cell-"],[data-testid^="guide-noinfo-"]');
      if (row) { say(`guide ${a.ridAt(i)}`); pressed(a.ridAt(i)); fireEvent.click(row); await flush(0); }
    } else channel(pick([1, -1]));
    await run(pick([0, 5, 5, 20, 60, 120, 300, 700, 2500, 6000, 25_000]));
  }

  // ── The end: show, let everything settle ──
  if (hidden) { hidden = false; say('show'); await a.hide(false); }
  await run(4_000);
  await flush(70_000);
  for (const name of Object.keys(since)) since[name] = 0;
  for (let k = 0; k < 10; k++) { await flush(20); sample(20); }
  const s = a.playback.state(), rid = a.player.now, top = a.top();
  say(`END want ${want} plays ${rid} ${s.status}/${s.layout} on ${top}`);
  if (a.player.open > 1 || a.x.leases !== a.player.open) bad.add(`end: ${a.player.open} streams, ${a.x.leases} leases`);
  if ((rid !== undefined) !== (s.status === 'playing')) bad.add('end: status and stream differ');
  if (rid !== undefined && rid !== refNow()) bad.add('end: the state shows another channel');
  if (rid !== undefined && s.row?.name !== a.section().name(a.indexOfRid(rid)) && !on('refresh')) bad.add('end: the row shows another channel');
  if (rid !== undefined && blocked(a.indexOfRid(rid))) bad.add('end: a hidden channel plays');
  if (want === null && rid !== undefined) bad.add('end: plays after stop, leave or relock');
  if (typeof want === 'number' && (s.status === 'error' ? refNow() !== want : rid !== want)) bad.add('end: the newest action did not win');
  if (s.status === 'error' && !on('full') && !on('faults')) bad.add('end: an error');
  // Leaving everything leaves nothing.
  stopped();
  await a.go(() => a.nav.reset('home'));
  await flush(60_000);
  if (a.player.open || a.x.leases || a.playback.state().saved) bad.add('after leaving: something is open or saved');
  a.close();
  lockNow();
  return { bad: Array.from(bad), log: `seed ${seed} previews ${previews} row ${rowMs} tune ${tuneMs} index ${indexMs} stop ${a.t.stop} load ${a.t.load} admit ${a.t.admit} max ${max}: ${log.join(' ')}` };
}

const modes = env.RANDOM_MODE ? MODES.filter((m) => m === env.RANDOM_MODE) : MODES;
const from = Number(env.RANDOM_FROM ?? 1), runs = Number(env.RANDOM_RUNS ?? 2);
it.each(modes)('%s: random scripts keep every rule', async (mode) => {
  const failed: string[] = [], counts: Record<string, number> = {};
  for (let seed = from; seed < from + runs; seed++) {
    const r = await script(mode, seed).catch((e: unknown) => { cleanup(); vi.clearAllTimers(); lockNow(); return { bad: [`threw ${String(e)}`], log: `seed ${seed}` }; });
    for (const b of r.bad) counts[b] = (counts[b] ?? 0) + 1;
    if (r.bad.length) failed.push(`${r.bad.join('; ')} :: ${r.log}`);
    if (env.RANDOM_LOG) console.log(r.bad, r.log);
  }
  expect(failed.slice(0, 3), `${failed.length} of ${runs} scripts failed: ${JSON.stringify(counts)}`).toEqual([]);
}, 7_200_000);
