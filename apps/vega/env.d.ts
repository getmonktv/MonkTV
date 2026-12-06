/** Inlined at build time (babel.config.js). */
declare const process: {
  env: {
    MONKTV_TMDB_KEY?: string;
    MONKTV_TRAKT_CLIENT_ID?: string;
    MONKTV_TRAKT_CLIENT_SECRET?: string;
    MONKTV_SIMKL_CLIENT_ID?: string;
  };
};
declare module '@sinonjs/text-encoding' {
  export const TextDecoder: typeof globalThis.TextDecoder;
}
/** A bundled image (the profile avatars): Metro's asset id. */
declare module '*.webp' {
  const asset: number;
  export default asset;
}
