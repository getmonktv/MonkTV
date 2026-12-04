// Android and iOS (phones, tablets, TVs): configure the app with what this build knows, then register it.
import { registerRootComponent } from 'expo';
import { App, configure } from '@monktv/app';
import { version } from './package.json';

// EXPO_PUBLIC_TMDB_KEY is inlined at build time (metro.config.js); empty without one. The system font: Onest ships
// only as woff2, which Android and iOS cannot load.
// The Trakt and SIMKL keys the same way (absent: no accounts in Settings).
configure({
  tmdbKey: process.env.EXPO_PUBLIC_TMDB_KEY || '',
  trakt: {
    clientId: process.env.EXPO_PUBLIC_TRAKT_CLIENT_ID || '',
    clientSecret: process.env.EXPO_PUBLIC_TRAKT_CLIENT_SECRET || '',
  },
  simklClientId: process.env.EXPO_PUBLIC_SIMKL_CLIENT_ID || '',
  version,
});
registerRootComponent(App);
