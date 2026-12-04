/// <reference types="vite/client" />
/** The TMDB key bundled at build time; empty without one. */
declare const __MONKTV_TMDB_KEY__: string;
/** Trakt and SIMKL app keys bundled at build time; empty without them. */
declare const __MONKTV_TRAKT_CLIENT_ID__: string;
declare const __MONKTV_TRAKT_CLIENT_SECRET__: string;
declare const __MONKTV_SIMKL_CLIENT_ID__: string;
/** This package's version. */
declare const __MONKTV_VERSION__: string;
/** True under the dev server only: `?look=` picks a touch idiom (packages/platform/src/web.ts). */
declare const __MONKTV_DEV_LOOK__: boolean;
declare module '@fontsource-variable/onest';
