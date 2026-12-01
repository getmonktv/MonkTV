// EPG addon: a second iife library build (DESIGN §2.7): epg-xmltv (htmlparser2 behind its SAX adapter) + ./gunzip
// (fflate or native DecompressionStream) → dist/<mode>/epg-addon.js, global `MonkTVEpgAddon`. The data worker loads it with
// importScripts('./epg-addon.js') on the first EPG ingest, so it is not part of the worker's start cost.
import { iifeBuild } from './vite.shared';

export default iifeBuild('src/worker/epg-addon.ts', 'MonkTVEpgAddon', 'epg-addon.js');
