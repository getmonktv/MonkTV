// hls.js 1.7.4 exports './light' (dist/hls.light.mjs) without its own typings entry; it has the same API as the full build.
declare module 'hls.js/light' {
  import Hls from 'hls.js';
  export default Hls;
}
