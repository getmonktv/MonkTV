// Data worker entry (DESIGN §2.7). Built as a classic iife (vite.worker.config.ts) → data-worker.js, global
// `MonkTVDataWorker`. Two ways to run:
// - as a dedicated worker (`new Worker('./data-worker.js')`): serves the RPC protocol on `self`;
// - as a classic <script> on the UI thread (the no-worker fallback): `MonkTVDataWorker.startInThread()` returns the UI
//   side of a local port pair. Same modules, so the UI bundle never contains a sync client.
// plugin-legacy does not inject polyfills into workers: the core-js modules this code relies on are imported here.
import 'core-js/actual/array/flat';
import 'core-js/actual/global-this';
import 'core-js/actual/object/from-entries';
import 'core-js/actual/promise/all-settled';
import 'core-js/actual/string/match-all';
import plugins, { descriptors, inBuild } from '#app-plugins/worker';
import { createIdbBackend } from '@monktv/catalog-store/idb';
import { createMemoryBackend } from '@monktv/catalog-store/memory';
import type { FetchLike } from '@monktv/source-core';
import { createDataHost, type EpgAddon, type HostDeps } from '@monktv-app/iptv/src/data/worker-main';
import { localPortPair, type PortLike } from '@monktv-app/iptv/src/data/rpc';
import { loadClassicScript } from '@monktv-app/iptv/src/platform/dom';

declare const importScripts: ((...urls: string[]) => void) | undefined;
const EPG_ADDON_URL = './epg-addon.js';
const g = globalThis as unknown as { MonkTVEpgAddon?: EpgAddon; document?: unknown };
const isWorker = typeof importScripts === 'function' && typeof g.document === 'undefined';

const fetchLike: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;

async function loadEpgAddon(): Promise<EpgAddon> {
  if (!g.MonkTVEpgAddon) { if (isWorker) importScripts!(EPG_ADDON_URL); else await loadClassicScript(EPG_ADDON_URL); }
  if (!g.MonkTVEpgAddon) throw new Error('epg-addon.js did not define MonkTVEpgAddon');
  return g.MonkTVEpgAddon;
}

function hostDeps(): HostDeps {
  return {
    plugins,
    descriptors,
    inBuild,
    openBackend: () => createIdbBackend(),
    memoryBackend: () => createMemoryBackend(),
    fetch: fetchLike,
    loadEpgAddon,
    thread: isWorker ? 'worker' : 'ui',
  };
}

if (isWorker) createDataHost(hostDeps()).serve(globalThis as unknown as PortLike);

/** No-worker fallback: runs the host on the UI thread. */
export function startInThread(): PortLike {
  const [ui, host] = localPortPair();
  createDataHost(hostDeps()).serve(host);
  return ui;
}
