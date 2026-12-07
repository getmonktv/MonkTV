// Vega OS (Fire TV): configure the app with what this build knows, then register it under app.json's name.
import { AppRegistry } from 'react-native';
import { App, configure } from '@monktv/app';
import { version } from './package.json';
import { name } from './app.json';

// Inlined at build time (metro.config.ts, babel.config.ts); empty without one. No font yet: the build copies Allo's OTFs
// (CFF) to assets/fonts, but until a device shows Vega draws them the system font draws the table's weights.
configure({
  tmdbKey: process.env.MONKTV_TMDB_KEY || '',
  version,
});
AppRegistry.registerComponent(name, () => App);
