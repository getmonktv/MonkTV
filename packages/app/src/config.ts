// What a shell knows at build time and hands to the app before the first render (configure in main.tsx). The app never
// reads import.meta.env or process.env itself, so the same code runs under Vite and Metro.
export interface AppConfig {
  /** The app's version, as the shell's package.json says (Settings › About). */
  version?: string;
  /** TMDB key bundled at build time (web: MONKTV_TMDB_KEY in .env.local, native: EXPO_PUBLIC_TMDB_KEY). Never logged. */
  tmdbKey?: string;
  /** Loaded font family; the system font when absent. */
  fontFamily?: string;
  /** The renderer animates CSS transitions (react-native-web). */
  cssTransitions?: boolean;
  /** Resolves when the shell's font can draw (or will not come); the first screen waits for it. */
  fontsReady?: Promise<unknown>;
}

export const config: AppConfig = {};

export function configure(c: AppConfig): void {
  Object.assign(config, c);
}
