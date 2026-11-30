const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

// Expo's defaults already watch the pnpm workspace.
const config = getDefaultConfig(__dirname);

// The plugin registries of this build, as Vite aliases them on the web (DESIGN §5.2).
const ALIAS = {
  '#app-plugins/ui': path.join(__dirname, 'targets/plugins.ui.ts'),
  '#app-plugins/worker': path.join(__dirname, 'targets/plugins.worker.ts'),
};
config.resolver.resolveRequest = (context, name, platform) =>
  (name === '#native-engine' ? { type: 'sourceFile', filePath: path.join(__dirname, `targets/engine.${platform}.ts`) } : ALIAS[name] ? { type: 'sourceFile', filePath: ALIAS[name] } : context.resolveRequest(context, name, platform));

// The shared app and its libraries import modules that only this app installs (react-native, expo-*): Metro falls back
// to this app's node_modules for them (documented extraNodeModules).
config.resolver.extraNodeModules = new Proxy({}, { get: (_t, name) => path.join(__dirname, 'node_modules', String(name)) });

// Fewer parallel transforms on a small or hot machine.
if (process.env.METRO_MAX_WORKERS) config.maxWorkers = Number(process.env.METRO_MAX_WORKERS);
module.exports = config;
