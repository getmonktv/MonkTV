// Entry of the web/TV builds: services for this target ('#app-plugins/ui' is aliased per target), then the RNW app
// registry renders <App> into #root (DESIGN §5.8).
import plugins from '#app-plugins/ui';
import { AppRegistry } from 'react-native';
import { App } from './App';
import { getCurrentFocusKey } from './focus';
import { applyListProbe } from './listProbe';
import { exposeDebug, rootTag } from './platform/dom';
import { listProbeParam } from './platform/storage';
import { initPlatform } from './shell/Shell';
import { createAppServices } from './shell/services';

export function start(): void {
  applyListProbe(listProbeParam());
  const services = createAppServices(plugins);
  initPlatform(services.target);
  // Test/diagnostics handle (the smoke and perf tests read worker/sync state and the norigin focus key through it).
  exposeDebug('__tuo', { data: services.data, playback: services.playback, target: services.target, focus: { current: getCurrentFocusKey } });
  AppRegistry.registerComponent('tuo', () => () => <App services={services} />);
  AppRegistry.runApplication('tuo', { rootTag: rootTag() });
}
