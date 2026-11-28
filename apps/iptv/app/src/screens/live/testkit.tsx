// Test helpers for the Live, Player and Guide screen tests (jsdom). Not imported by app code.
// jsdom has no layout: Legend List renders nothing at height 0, so tests give every element a fixed box.
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { AppServices, KeyAction, KeyMap, Nav, PerfMark, ScreenId } from '../../contracts';
import { ServicesContext } from '../../services';
import { FakeDataClient, type FakeDataOptions } from '../../testing/fake-data';
import { FakePlaybackController } from '../../testing/fake-playback';
import { init } from '../../focus';
import { resetLiveSession } from './session';

let installed = false;
/** Gives every HTMLElement an 800×600 box (getBoundingClientRect, clientWidth/Height). */
export function installLayout(width = 800, height = 600): void {
  if (installed) return;
  installed = true;
  const rect = { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height, toJSON() { return this; } };
  HTMLElement.prototype.getBoundingClientRect = function () { return rect as DOMRect; };
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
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
