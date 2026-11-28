// Data worker entry (DESIGN §2.7). Built as a classic iife (vite.worker.config.ts) → data-worker.js, global
// `TuoDataWorker`. Two ways to run:
// - as a dedicated worker (`new Worker('./data-worker.js')`): serves the RPC protocol on `self`;
// - as a classic <script> on the UI thread (the no-worker fallback): `TuoDataWorker.startInThread()` returns the UI
//   side of a local port pair. Same modules, so the UI bundle never contains a sync client.
// plugin-legacy does not inject polyfills into workers: the core-js modules this code relies on are imported here.
import 'core-js/actual/array/flat';
import 'core-js/actual/global-this';
import 'core-js/actual/object/from-entries';
import 'core-js/actual/promise/all-settled';
import 'core-js/actual/string/match-all';
import plugins, { descriptors, inBuild } from '#app-plugins/worker';
import { createIdbBackend } from '@tuo/catalog-store/idb';
import { createMemoryBackend } from '@tuo/catalog-store/memory';
import type { FetchLike } from '@tuo/source-core';
import { createDataHost, type EpgAddon, type HostDeps } from '@tuo-app/iptv/src/data/worker-main';
import { localPortPair, type PortLike } from '@tuo-app/iptv/src/data/rpc';

declare const importScripts: ((...urls: string[]) => void) | undefined;
const EPG_ADDON_URL = './epg-addon.js';
const g = globalThis as unknown as { TuoEpgAddon?: EpgAddon; document?: { createElement(t: string): HTMLScriptElement; head: HTMLElement } };
const isWorker = typeof importScripts === 'function' && typeof g.document === 'undefined';

const fetchLike: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;

function loadAddonInWorker(): Promise<EpgAddon> {
  if (!g.TuoEpgAddon) (importScripts as (...u: string[]) => void)(EPG_ADDON_URL);
  return g.TuoEpgAddon ? Promise.resolve(g.TuoEpgAddon) : Promise.reject(new Error('epg-addon.js did not define TuoEpgAddon'));
}

function loadAddonOnPage(): Promise<EpgAddon> {
  if (g.TuoEpgAddon) return Promise.resolve(g.TuoEpgAddon);
  return new Promise((resolve, reject) => {
    const doc = g.document!;
    const s = doc.createElement('script');
    s.src = EPG_ADDON_URL;
    s.onload = () => (g.TuoEpgAddon ? resolve(g.TuoEpgAddon) : reject(new Error('epg-addon.js did not define TuoEpgAddon')));
    s.onerror = () => reject(new Error('failed to load epg-addon.js'));
    doc.head.appendChild(s);
  });
}

function hostDeps(thread: 'worker' | 'ui'): HostDeps {
  return {
    plugins,
    descriptors,
    inBuild,
    openBackend: () => createIdbBackend(),
    memoryBackend: () => createMemoryBackend(),
    fetch: fetchLike,
    loadEpgAddon: thread === 'worker' ? loadAddonInWorker : loadAddonOnPage,
    thread,
  };
}

if (isWorker) createDataHost(hostDeps('worker')).serve(globalThis as unknown as PortLike);

/** No-worker fallback: runs the host on the UI thread. */
export function startInThread(): PortLike {
  const [ui, host] = localPortPair();
  createDataHost(hostDeps('ui')).serve(host);
  return ui;
}
