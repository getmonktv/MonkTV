/** Inlined at build time (babel.config.ts). */
declare const process: {
  env: { MONKTV_TMDB_KEY?: string };
};
declare module '@sinonjs/text-encoding' {
  export const TextDecoder: typeof globalThis.TextDecoder;
}
/** A bundled image (the grain): Metro's asset id. */
declare module '*.png' {
  const asset: number;
  export default asset;
}
