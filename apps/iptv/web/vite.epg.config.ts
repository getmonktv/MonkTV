// EPG addon: a second iife library build (DESIGN §2.7): epg-xmltv (htmlparser2 behind its SAX adapter) + ./gunzip
// (fflate or native DecompressionStream) → dist/<mode>/epg-addon.js, global `TuoEpgAddon`. The data worker loads it with
// importScripts('./epg-addon.js') on the first EPG ingest, so it is not part of the worker's start cost.
import { iifeBuild } from './vite.shared';

export default iifeBuild('src/worker/epg-addon.ts', 'TuoEpgAddon', 'epg-addon.js');
