/// <reference types="vite/client" />
/** The TMDB key bundled at build time; empty without one. */
declare const __MONKTV_TMDB_KEY__: string;
/** This package's version. */
declare const __MONKTV_VERSION__: string;
/** Download links of the MonkTV apps, by device (web target only; each may be absent). */
declare const __MONKTV_APP_LINKS__: { desktop?: string; ios?: string; android?: string };
declare module '@fontsource-variable/onest';
/** core-js's switch between its polyfills and the engine's own methods (src/legacy-natives.ts). */
declare module 'core-js/configurator' {
  export default function configurator(options: { useNative?: string[] }): void;
}
