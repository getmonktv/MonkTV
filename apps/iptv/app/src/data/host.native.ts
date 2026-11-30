// The native data host's dependencies: storage, Expo's streaming fetch and the EPG code (a module here, not a script).
import plugins, { descriptors, inBuild } from '#app-plugins/worker';
import { createMemoryBackend } from '@tuo/catalog-store/memory';
import { appFetch } from '../platform/fetch';
import { localPortPair, type PortLike } from './rpc';
import { createDataHost } from './worker-main';

export function startNativeHost(): PortLike {
  const [ui, host] = localPortPair();
  createDataHost({
    plugins, descriptors, inBuild,
    openBackend: () => Promise.resolve(createMemoryBackend()),
    memoryBackend: () => createMemoryBackend(),
    fetch: appFetch,
    loadEpgAddon: async () => {
      const [xmltv, gunzip] = await Promise.all([import('@tuo/epg-xmltv'), import('@tuo/epg-xmltv/gunzip')]);
      return { ingestXmltv: xmltv.ingestXmltv, pickGunzip: gunzip.pickGunzip };
    },
    thread: 'ui',
  }).serve(host);
  return ui;
}
