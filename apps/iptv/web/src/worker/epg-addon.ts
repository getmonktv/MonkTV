// EPG addon entry: epg-xmltv + ./gunzip as one classic iife (epg-addon.js, global `MonkTVEpgAddon`),
// loaded by the data worker with importScripts('./epg-addon.js') on the first EPG ingest.
export { ingestXmltv } from '@monktv/epg-xmltv';
export { pickGunzip } from '@monktv/epg-xmltv/gunzip';
