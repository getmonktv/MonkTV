// Android and iOS (phones, tablets, TVs): configure the app with what this build knows, then register it.
import { registerRootComponent } from 'expo';
import { App, configure } from '@monktv/app';
import { version } from './package.json';

// EXPO_PUBLIC_TMDB_KEY is inlined at build time (metro.config.js); empty without one. The system font: Onest ships
// only as woff2, which Android and iOS cannot load.
configure({ tmdbKey: process.env.EXPO_PUBLIC_TMDB_KEY || '', version, cssTransitions: false });
registerRootComponent(App);
