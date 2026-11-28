// Entry of the web/TV builds: services for this target ('#app-plugins/ui' is aliased per target), then the RNW app
// registry renders <App> into #root (DESIGN §5.8).
import plugins from '#app-plugins/ui';
import { AppRegistry } from 'react-native';
import { App } from './App';
import { exposeDebug, rootTag } from './platform/dom';
import { initPlatform } from './shell/Shell';
import { createAppServices } from './shell/services';

export function start(): void {
  const services = createAppServices(plugins);
  initPlatform(services.target);
  // Test/diagnostics handle (the smoke test reads worker/sync state through it).
  exposeDebug('__tuo', { data: services.data, playback: services.playback, target: services.target });
  AppRegistry.registerComponent('tuo', () => () => <App services={services} />);
  AppRegistry.runApplication('tuo', { rootTag: rootTag() });
}
