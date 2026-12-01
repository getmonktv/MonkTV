// @monktv/epg-xmltv root entry (DESIGN §2.5, §5.6). The root never imports fflate (gzip lives in './gunzip');
// the XML parser library is imported only by src/sax.ts (J2).
export * from './types';
export { ingestXmltv, XMLTV_LIMITS } from './ingest';
export { DEFAULT_FILLERS } from './dedupe';
export { parseXmltvTime } from './time';
export { buildNameIndex } from './names';
