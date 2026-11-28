// Builds AppServices for a web/TV target (DESIGN §5.18): DataClient over the data worker (or the in-thread fallback),
// PlaybackController with the build's preset, key map, keep-awake, lessons, perf marks.
import { createLessonStore } from '@tuo/source-core';
import type { AppPluginsUi, AppServices, PerfMark } from '../contracts';
import { bootDataPort, createDataClient, type AppDataClient } from '../data/client';
import { createPlaybackController, type AppPlaybackController } from '../player/controller';
import { createWebPlayer } from '../player/web-player';
import { deviceLocale, perfMark } from '../platform/dom';
import { keepAwakeFor } from '../platform/keepAwake';
import { keyMapFor } from '../platform/keys';
import { createPrefs, pageProtocol, wantsMuted } from '../platform/storage';
import { idbHotReader, spawnDataWorker, startInThreadHost } from '../platform/worker';
import { localeOf } from './strings';

export interface WebAppServices extends AppServices { data: AppDataClient; playback: AppPlaybackController; muted: boolean }

export function createAppServices(plugins: AppPluginsUi): WebAppServices {
  const target = plugins.target;
  const prefs = createPrefs();
  const boot = bootDataPort({ makeWorker: () => spawnDataWorker(), inThread: () => startInThreadHost() });
  const proto = pageProtocol();
  const base = { boot, prefs, readHot: idbHotReader(), descriptors: plugins.sources };
  const data = createDataClient(proto ? Object.assign(base, { pageProtocol: proto }) : base);
  const seen = new Set<PerfMark>();
  const marks = (m: PerfMark): void => {
    // One-shot marks are recorded once; repeating ones (zap, back, category) every time.
    if (m === 'app:first-focus' || m === 'catalog:live-ready' || m === 'catalog:all-ready') { if (seen.has(m)) return; seen.add(m); }
    perfMark(m);
  };
  const muted = wantsMuted();
  const playback = createPlaybackController({
    createPlayer: () => createWebPlayer({ muted }),
    resolvers: plugins.resolvers,
    target,
    data,
    lessons: createLessonStore(prefs),
    marks,
    keepAwake: keepAwakeFor(target),
  });
  let log: readonly string[] = [];
  const refreshLog = (): void => { void data.diagnostics().then((l) => { log = l; }, () => undefined); };
  data.sync.on(() => refreshLog());
  return {
    data, playback, muted, target, keys: keyMapFor(target), marks,
    plugins: { sources: plugins.sources, meta: plugins.meta },
    diagnostics: { log: () => log },
    locale: localeOf(deviceLocale()),
  };
}
