// Builds AppServices for a web/TV target (DESIGN §5.18): DataClient over the data worker (or the in-thread fallback),
// PlaybackController with the build's preset, key map, keep-awake, lessons, perf marks, and the content runtime.
import { createLessonStore } from '@monktv/source-core';
import { createAddons } from '../addons';
import { savedAddons } from '../addons/saved';
import { createContent, metaBaseParam } from '../content';
import type { AppPluginsUi, AppServices, PerfMark } from '../contracts';
import { isBlocked } from '../data/access';
import { bootDataPort, createDataClient, type AppDataClient } from '../data/client';
import { createPlaybackController, type AppPlaybackController } from '../player/controller';
import { createAppPlayer } from '../player/create';
import { deviceLocale, perfMark } from '../platform/dom';
import { appFetch } from '../platform/fetch';
import { keepAwakeFor } from '../platform/keepAwake';
import { keyMapFor } from '../platform/keys';
import { sharedRouter } from '../platform/router';
import { createStreamLock } from '../platform/streamLock';
import { createPrefs, metaBase, pageProtocol, wantsMuted } from '../platform/storage';
import { idbHotReader, spawnDataWorker, startInThreadHost } from '../platform/worker';
import { PREF, type LoadedDiagnostics } from '../settings/prefs';
import { createSettingsBackend, type ShellSettings } from '../settings/backend';
import { localeOf } from './strings';

export interface WebAppServices extends AppServices { diagnostics: LoadedDiagnostics; data: AppDataClient; playback: AppPlaybackController; muted: boolean; settings: ShellSettings }

export function createAppServices(plugins: AppPluginsUi): WebAppServices {
  const target = plugins.target;
  const prefs = createPrefs();
  const boot = bootDataPort({ makeWorker: () => spawnDataWorker(), inThread: () => startInThreadHost() });
  const proto = pageProtocol();
  const readHot = idbHotReader();
  const base = { boot, prefs, descriptors: plugins.sources, deviceClass: target.deviceClass, ...(readHot ? { readHot } : {}) };
  const data = createDataClient(proto ? Object.assign(base, { pageProtocol: proto }) : base);
  const settings = createSettingsBackend(prefs, { read: (keys) => data.uiSecrets(keys), write: (k, v) => data.setUiSecret(k, v) });
  // The secrets store cannot list its keys: the plugins and the list of add-ons name them.
  const secretKeys = plugins.meta.reduce<string[]>((l, e) => l.concat(e.descriptor.secrets.map((k) => PREF.metaSecret(e.id, k))), [])
    .concat(savedAddons(settings).map((a) => PREF.addonUrl(a.id)));
  const hydrated = settings.hydrate(secretKeys);
  const locale = localeOf(deviceLocale());
  const testBase = metaBaseParam(metaBase());
  const { content, meta } = createContent({
    entries: plugins.meta, ...(plugins.lists ? { lists: plugins.lists } : {}), settings, hydrated, deviceLocale: locale, target, fetch: appFetch,
    ...(proto ? { pageProtocol: proto } : {}), ...(testBase ? { testBase } : {}),
  });
  const seen = new Set<PerfMark>();
  const marks = (m: PerfMark): void => {
    // One-shot marks are recorded once; repeating ones (zap, back, category) every time.
    if (m === 'app:first-focus' || m === 'catalog:live-ready' || m === 'catalog:all-ready') { if (seen.has(m)) return; seen.add(m); }
    perfMark(m);
  };
  const muted = wantsMuted();
  const exclusive = createStreamLock();
  const playback = createPlaybackController({
    createPlayer: () => createAppPlayer({ muted }),
    resolvers: plugins.resolvers,
    http: sharedRouter,
    ...(exclusive ? { exclusive } : {}),
    target,
    data,
    blocked: (source, idx) => isBlocked(data, source, 'live', idx),
    lessons: createLessonStore(prefs),
    marks,
    keepAwake: keepAwakeFor(target),
    // Settings → Sources (descriptor `settings`: format preference, User-Agent) reach the resolver cfg.
    sourceSettings: (source) => settings.get<Record<string, unknown>>(PREF.sourceSettings(source)),
    // Settings → Player default languages, applied once per session when the tracks are known.
    languages: () => {
      const audio = settings.get<string>(PREF.audioLang), text = settings.get<string>(PREF.subLang);
      return { ...(audio ? { audio } : {}), ...(text ? { text } : {}) };
    },
  });
  // EPG URLs and offsets from Settings go to the data host (it ingests XMLTV); re-sent whenever they change.
  const pushEpgPrefs = (): void => {
    const list = data.sources().map((r) => ({
      source: r.id,
      urls: (settings.get<string[]>(PREF.epgUrls) ?? []).filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u)),
      epgUrl: (settings.get<Record<string, string>>(PREF.sourceSettings(r.id)) ?? {}).epgUrl,
      offsetMin: Number(settings.get<number>(PREF.epgOffsetSource(r.id))) || 0,
      channels: settings.get<Record<string, number>>(PREF.epgOffsetChannels(r.id)) ?? {},
    }));
    data.setEpgPrefs(list);
  };
  void data.ready.then(pushEpgPrefs, () => undefined);
  let knownSources = -1;
  data.sync.on(() => { const n = data.sources().length; if (n !== knownSources) { knownSources = n; pushEpgPrefs(); } });
  settings.on((k) => { if (k === PREF.epgUrls || k.startsWith('epg:offset:') || /^source:.*:settings$/.test(k)) pushEpgPrefs(); });
  let log: readonly string[] = [];
  const chosen = settings.get<string>(PREF.locale);
  const services: WebAppServices = {
    data, playback, muted, settings, content, meta, target,
    addons: createAddons({ services: () => services, settings, hydrated, fetch: appFetch, ...(proto ? { pageProtocol: proto } : {}) }), keys: keyMapFor(target), marks,
    plugins: { sources: plugins.sources, meta: plugins.meta, ...(plugins.lists ? { lists: plugins.lists } : {}) },
    // The worker's log is read when Diagnostics opens; `log()` is the last one read.
    diagnostics: { log: () => log, load: () => data.diagnostics().then((l) => (log = l)) },
    // The language picked in onboarding (`app:locale`) wins over the device locale.
    locale: chosen === 'it' || chosen === 'en' ? chosen : locale,
  };
  return services;
}
