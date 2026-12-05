// What a shell knows at build time and hands to the app before the first render (configure in main.tsx). The app never
// reads import.meta.env or process.env itself, so the same code runs under Vite and Metro.
export interface AppConfig {
  /** The app's version, as the shell's package.json says (Settings › About). */
  version?: string;
  /** TMDB key bundled at build time (web: MONKTV_TMDB_KEY in .env.local, native: EXPO_PUBLIC_TMDB_KEY). Never logged. */
  tmdbKey?: string;
  /** Trakt app keys bundled at build time (MONKTV_TRAKT_CLIENT_ID / _SECRET in .env.local). Absent: no Trakt. */
  trakt?: { clientId: string; clientSecret: string };
  /** SIMKL client id bundled at build time (MONKTV_SIMKL_CLIENT_ID in .env.local). Absent: no SIMKL. */
  simklClientId?: string;
  /** In a browser only: where this device gets the MonkTV app (the desktop app on a computer, the iPhone or Android app
   *  on a phone), offered when the browser cannot play or reach something the app can. Absent: no link. */
  appLink?: () => string | undefined;
  /** Loaded font family; the system font when absent. */
  fontFamily?: string;
  /** Resolves when the shell's font can draw (or will not come); the first screen waits for it. */
  fontsReady?: Promise<unknown>;
}

export const config: AppConfig = {};

export function configure(c: AppConfig): void {
  Object.assign(config, c);
}
