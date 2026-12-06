// Vega OS (Fire TV): configure the app with what this build knows, then register it under app.json's name.
import { AppRegistry } from 'react-native';
import { App, configure } from '@monktv/app';
import { version } from './package.json';
import { name } from './app.json';

// Inlined at build time (metro.config.ts, babel.config.ts); empty without them.
configure({
  tmdbKey: process.env.MONKTV_TMDB_KEY || '',
  trakt: {
    clientId: process.env.MONKTV_TRAKT_CLIENT_ID || '',
    clientSecret: process.env.MONKTV_TRAKT_CLIENT_SECRET || '',
  },
  simklClientId: process.env.MONKTV_SIMKL_CLIENT_ID || '',
  version,
});
AppRegistry.registerComponent(name, () => App);
