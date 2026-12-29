// What a shell knows at build time and hands to the app before the first render (configure in main.tsx). The app never
// reads import.meta.env or process.env itself, so the same code runs under Vite and Metro.
import type { TextStyle } from 'react-native';

export interface AppConfig {
  /** The app's version, as the shell's package.json says (Settings › About). */
  version?: string;
  /** The user updates this build by hand, so it says when a newer release is out. Not where someone else does: a store, a
   *  web server. */
  updates?: boolean;
  /** TMDB key bundled at build time (web: MONKTV_TMDB_KEY in .env.local, native: EXPO_PUBLIC_TMDB_KEY). Never logged. */
  tmdbKey?: string;
  /** In a browser only: where this device gets the MonkTV app (the desktop app on a computer, the iPhone or Android app
   *  on a phone), offered when the browser cannot play or reach something the app can. Absent: no link. */
  appLink?: () => string | undefined;
  /** The style that draws Allo at a weight (docs/design.md › Type): web builds `{ fontFamily: 'Allo', fontWeight }`,
   *  native builds the face's own name (`Allo-SemiBold`) with no weight. Absent: the system font. */
  font?: (weight: '400' | '500' | '600' | '700') => TextStyle;
  /** Resolves when the shell's font can draw (or will not come); the first screen waits for it. */
  fontsReady?: Promise<unknown>;
}

export const config: AppConfig = {};

export function configure(c: AppConfig): void {
  Object.assign(config, c);
}
