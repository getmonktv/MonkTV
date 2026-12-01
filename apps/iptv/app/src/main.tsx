// Entry of the web/TV builds: services for this target ('#app-plugins/ui' is aliased per target), then the RNW app
// registry renders <App> into #root (DESIGN §5.8).
import plugins from '#app-plugins/ui';
import type { ComponentType } from 'react';
import { AppRegistry } from 'react-native';
import { App } from './App';
import { getCurrentFocusKey } from './focus';
import { applyListProbe } from './listProbe';
import { exposeDebug, rootTag } from './platform/dom';
import { listProbeParam } from './platform/storage';
import { initPlatform } from './shell/Shell';
import { createAppServices } from './shell/services';

/** Everything before the first render; native builds register the component themselves (apps/iptv/native/index.ts). */
export function createRoot(): ComponentType {
  applyListProbe(listProbeParam());
  const services = createAppServices(plugins);
  initPlatform(services.target);
  // Test/diagnostics handle (the e2e and perf tests read worker/sync state and the norigin focus key through it).
  exposeDebug('__monktv', { data: services.data, playback: services.playback, target: services.target, focus: { current: getCurrentFocusKey } });
  return () => <App services={services} />;
}

export function start(): void {
  const Root = createRoot();
  AppRegistry.registerComponent('monktv', () => Root);
  AppRegistry.runApplication('monktv', { rootTag: rootTag() });
}
