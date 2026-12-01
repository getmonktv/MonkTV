// Test helpers for the Live, Player and Guide screen tests (jsdom). Not imported by app code.
// jsdom has no layout: Legend List renders nothing at height 0, so tests give every element a fixed box.
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createLessonStore, createMemoryKv, type PlayResolver } from '@monktv/source-core';
import type { AppServices, KeyAction, KeyMap, Nav, PerfMark, RowView, ScreenId } from '../../contracts';
import { createPlaybackController, type PlayerLike } from '../../player/controller';
import { ServicesContext } from '../../services';
import { FakeDataClient, type FakeDataOptions } from '../../testing/fake-data';
import { FakePlaybackController } from '../../testing/fake-playback';
import { init } from '../../focus';
import { resetLiveSession } from '../../features/live/session';

let installed = false;
/** Gives every HTMLElement an 800×600 box (getBoundingClientRect, clientWidth/Height). */
export function installLayout(width = 800, height = 600): void {
  if (installed) return;
  installed = true;
  const rect = { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON() { return this; } };
  HTMLElement.prototype.getBoundingClientRect = function () { return rect as DOMRect; };
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  // Legend List scrolls by the size that rows above the viewport gain.
  HTMLElement.prototype.scrollBy = () => undefined;
  init({});
}

/** The web key map of §5.14 (keys by `key`). */
const WEB: Record<string, KeyAction> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back', Backspace: 'back',
  PageUp: 'chUp', PageDown: 'chDown', i: 'info', g: 'guide', F1: 'red', F2: 'green', F3: 'yellow', F4: 'blue', ' ': 'playPause',
  MediaFastForward: 'ff', MediaRewind: 'rw',
};
export const webKeys: KeyMap = {
  action: (e) => (e.key ? WEB[e.key] ?? (/^[0-9]$/.test(e.key) ? 'digit' : undefined) : undefined),
  digit: (e) => (e.key && /^[0-9]$/.test(e.key) ? Number(e.key) : undefined),
  codes: {},
};

export interface Harness {
  data: FakeDataClient; playback: FakePlaybackController; services: AppServices; marks: PerfMark[];
  navCalls: { method: 'push' | 'back' | 'replace'; screen?: ScreenId; params?: Record<string, string | number> }[];
  nav: Nav;
}

export function harness(o: FakeDataOptions = {}): Harness {
  resetLiveSession();
  const data = new FakeDataClient(o);
  const playback = new FakePlaybackController();
  const marks: PerfMark[] = [];
  const navCalls: Harness['navCalls'] = [];
  const nav: Nav = {
    push: (screen, params) => { navCalls.push({ method: 'push', screen, ...(params ? { params } : {}) }); },
    back: () => { navCalls.push({ method: 'back' }); return true; },
    replace: (screen, params) => { navCalls.push({ method: 'replace', screen, ...(params ? { params } : {}) }); },
  };
  const services: AppServices = {
    data, playback, keys: webKeys,
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
    plugins: { sources: [], meta: [] }, diagnostics: { log: () => [] }, locale: 'en', marks: (m) => { marks.push(m); },
  };
  return { data, playback, services, marks, navCalls, nav };
}

/** Puts the real controller behind the screen: loads by rid, leases held (revoke() takes the newest), panel requests
 *  (they wait for `hold`). `active`, `hold` and `stopMs` are read at each use. CH± starts from the index the screen
 *  passed: `lookups` counts the index lookups, which only a refresh needs. */
export function realPlayback(h: Harness, o: { active: number; max: number; hold?: Promise<void>; stopMs?: number }) {
  const on = new Map<string, (p: unknown) => void>();
  const status = (s: string) => on.get('statusChange')!({ status: s, previous: 'idle' });
  const player = {
    attach() {}, on: (e: string, cb: (p: unknown) => void) => { on.set(e, cb); return () => undefined; },
    getState: () => ({ status: 'idle', currentTime: 0, duration: NaN }),
    load: async (src: { url: string }) => { x.loads.push(Number(src.url.replace(/\D/g, ''))); status('playing'); },
    stop: async () => { if (o.stopMs) await new Promise((r) => { setTimeout(r, o.stopMs); }); },
  } as unknown as PlayerLike;
  const row = h.data.row.bind(h.data);                    // the controller's own reads are never held
  const x = { loads: [] as number[], asks: 0, lookups: 0, leases: 0, revoke: (): void => undefined, playback: createPlaybackController({
    createPlayer: async () => player,
    resolvers: { fake: async () => ({ plugin: 'fake', resolve: async (q: { row: RowView }) => ({ url: `https://h.example/${q.row.ref.rid}.ts`, live: true }) }) as unknown as PlayResolver },
    target: h.services.target,
    data: {
      section: (s, k) => h.data.section(s, k), row, user: h.data.user, setActivity: () => undefined,
      indexOf: async (ref) => { x.lookups++; return h.data.indexOf(ref); },
      accountIds: async () => [],
      playCfg: async () => ({ plugin: 'fake', cfg: {}, account: 'acc', maxConnections: o.max, canAdmit: true }),
      admit: async () => { x.asks++; await o.hold; return { active: o.active, max: o.max }; },
    },
    guard: { get inUse() { return x.leases; }, leases: () => [], acquire: async () => {
      x.leases++;
      return { release: () => { x.leases--; }, onRevoke: (cb: () => void) => { x.revoke = () => { x.leases--; cb(); }; } };
    } } as never,
    lessons: createLessonStore(createMemoryKv()), marks: () => undefined, keepAwake: { on() {}, off() {} },
  }) };
  h.services = { ...h.services, playback: x.playback };
  return x;
}

let lastContainer: HTMLElement | undefined;
export function renderWith(h: Harness, el: ReactElement): RenderResult {
  const r = render(<ServicesContext.Provider value={h.services}>{el}</ServicesContext.Provider>);
  lastContainer = r.container;
  return r;
}

/** Dispatches a keydown on the document (bubbles to the screens' listener and to norigin). */
export function press(key: string, o: { repeat?: boolean } = {}): void {
  const doc = lastContainer?.ownerDocument;
  if (!doc) throw new Error('press(): render a screen first');
  const KE = doc.defaultView!.KeyboardEvent;
  doc.body.dispatchEvent(new KE('keydown', { key, bubbles: true, cancelable: true, repeat: !!o.repeat }));
}
