// The native data host's dependencies: storage, Expo's streaming fetch and the EPG code (a module here, not a script).
import plugins, { descriptors, inBuild } from '#app-plugins/worker';
import { createMemoryBackend } from '@monktv/catalog-store/memory';
import { createSecureStoreSecrets, createSqliteBackend } from '@monktv/catalog-store/sqlite';
import { CryptoDigestAlgorithm, digest, getRandomValues } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync } from 'expo-sqlite';
import { breathe } from '../platform/breathe.native';
import { appFetch } from '../platform/fetch';
import { shareRouter } from '../platform/router.native';
import { slicedReader } from '../platform/slices';
import { localPortPair, type PortLike } from './rpc';
import { createDataHost } from './worker-main';

/** Only this backend opens this file (the preferences have their own). Credentials are in the OS keystore. */
const DB_NAME = 'tuo-catalog.db';

export function startNativeHost(): PortLike {
  const [ui, host] = localPortPair();
  createDataHost({
    plugins, descriptors, inBuild,
    openBackend: async () => createSqliteBackend(await openDatabaseAsync(DB_NAME), { secrets: createSecureStoreSecrets(SecureStore) }),
    memoryBackend: () => createMemoryBackend(),
    fetch: appFetch,
    loadEpgAddon: async () => {
      const [xmltv, gunzip] = await Promise.all([import('@monktv/epg-xmltv'), import('@monktv/epg-xmltv/gunzip')]);
      return {
        ingestXmltv: xmltv.ingestXmltv,
        // A small compressed piece can be a large piece of XML: what comes out is sliced again.
        pickGunzip: async () => { const g = await gunzip.pickGunzip(); return (c) => slicedReader(g(c), breathe); },
      };
    },
    pinCrypto: {
      sha256: (d) => digest(CryptoDigestAlgorithm.SHA256, d as Uint8Array<ArrayBuffer>),
      randomBytes: (n) => getRandomValues(new Uint8Array(n)),
    },
    thread: 'ui',
    breathe,
    shareRouter,
  }).serve(host);
  return ui;
}
