/** Inlined at build time (babel.config.ts). */
declare const process: {
  env: { MONKTV_TMDB_KEY?: string };
};
declare module '@sinonjs/text-encoding' {
  export const TextDecoder: typeof globalThis.TextDecoder;
}
/** A bundled image (the profile avatars, the grain): Metro's asset id. */
declare module '*.webp' {
  const asset: number;
  export default asset;
}
declare module '*.png' {
  const asset: number;
  export default asset;
}
