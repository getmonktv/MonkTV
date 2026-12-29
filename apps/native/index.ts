// Android and iOS (phones, tablets, TVs): configure the app with what this build knows, then register it.
import { registerRootComponent } from 'expo';
import { App, configure } from '@monktv/app';
import { version } from './package.json';

// EXPO_PUBLIC_TMDB_KEY is inlined at build time (metro.config.ts); empty without one. Allo's four faces are embedded at
// build (app.config.ts, expo-font): each is drawn by its own name, which is its file's and its PostScript name, so one
// string works on iOS and Android, with no fontWeight (docs/design.md › Type).
const FACES = { '400': 'Allo-Regular', '500': 'Allo-Medium', '600': 'Allo-SemiBold', '700': 'Allo-Bold' } as const;
configure({
  tmdbKey: process.env.EXPO_PUBLIC_TMDB_KEY || '',
  version,
  // Not a store build: a store updates its own.
  updates: process.env.EXPO_PUBLIC_TRAILER_EMBED !== '1',
  font: (weight) => ({ fontFamily: FACES[weight] }),
});
registerRootComponent(App);
