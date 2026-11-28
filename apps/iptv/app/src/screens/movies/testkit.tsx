/* eslint-disable compat/compat */
// Test-only helpers for the VOD screen tests (jsdom + Testing Library + the w0 fakes). Never imported by screen code.
// jsdom has no layout: LegendList (web) measures with ResizeObserver + getBoundingClientRect, so both are stubbed with a
// fixed viewport; react-native-web's onLayout uses the same APIs.
import { act, render, type RenderResult } from '@testing-library/react';
import type { JSX } from 'react';
import { ServicesContext } from '../../services';
import { init } from '../../focus';
import type { AppServices, DeviceClass, Nav, PerfMark, ScreenId, ScreenProps } from '../../contracts';
import { FakeDataClient, type FakeDataOptions } from '../../testing/fake-data';
import { FakePlaybackController, type FakePlaybackOptions } from '../../testing/fake-playback';

let installed = false;
export function installLayout(width = 1280, height = 720): void {
  if (installed) return;
  installed = true;
  // The shell initialises norigin once at start; screen tests do the same.
  init({});
  class RO {
    constructor(private readonly cb: (entries: unknown[], o: unknown) => void) {}
    observe(el: Element) {
      // Like a browser: the first notification arrives asynchronously after observe().
      setTimeout(() => {
        const r = el.getBoundingClientRect();
        this.cb([{ target: el, contentRect: r, borderBoxSize: [{ inlineSize: r.width, blockSize: r.height }] }], this);
      }, 0);
    }
    unobserve() {}
    disconnect() {}
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO;
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, top: 0, left: 0, width, height, right: width, bottom: height, toJSON() { return {}; } } as DOMRect;
  };
}

export interface Harness {
  services: AppServices;
  data: FakeDataClient;
  playback: FakePlaybackController;
  marks: PerfMark[];
  pushes: { screen: ScreenId; params?: ScreenProps['params'] }[];
  nav: Nav;
}

export function harness(o: { deviceClass?: DeviceClass; locale?: 'it' | 'en'; data?: FakeDataOptions; playback?: FakePlaybackOptions;
  meta?: AppServices['meta']; dataClient?: FakeDataClient } = {}): Harness {
  const data = o.dataClient ?? new FakeDataClient({ now: () => 1_800_000_000_000, ...o.data });
  const playback = new FakePlaybackController(o.playback);
  const marks: PerfMark[] = [];
  const pushes: Harness['pushes'] = [];
  const services: AppServices = {
    data, playback,
    keys: { action: () => undefined, digit: () => undefined, codes: {} },
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: o.deviceClass ?? 'desktop' },
    plugins: { sources: [], meta: [] }, diagnostics: { log: () => [] }, locale: o.locale ?? 'en', marks: (m) => { marks.push(m); },
    ...(o.meta ? { meta: o.meta } : {}),
  };
  const nav: Nav = { push: (screen, params) => { pushes.push({ screen, ...(params ? { params } : {}) }); }, back: () => false, replace() {} };
  return { services, data, playback, marks, pushes, nav };
}

export function renderScreen(C: (p: ScreenProps) => JSX.Element, h: Harness, params?: ScreenProps['params']): RenderResult {
  installLayout();
  return render(<ServicesContext.Provider value={h.services}><C nav={h.nav} {...(params ? { params } : {})} /></ServicesContext.Provider>);
}

/** Lets promises, timers (real) and LegendList's layout passes settle. */
export async function settle(ms = 20): Promise<void> {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
}

/** Row indices rendered as posters (data-testid="poster-<idx>"). */
export function renderedPosters(root: HTMLElement): number[] {
  return Array.from(root.querySelectorAll('[data-testid^="poster-"]'))
    .map((e) => e.getAttribute('data-testid')!)
    .filter((id) => /^poster-\d+$/.test(id))
    .map((id) => Number(id.slice(7)));
}
