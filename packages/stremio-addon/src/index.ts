// @monktv/stremio-addon: a client of the documented Stremio add-on protocol (github.com/Stremio/stremio-addon-sdk/docs) for
// add-ons that users install themselves by URL. It knows no add-on. It keeps only direct http(s) streams: no torrents,
// no proxy, no scraping. Pure: no DOM and nothing at import time, so it runs on the UI thread or in a worker.
export { configureUrl, installSecrets, parseInstallUrl, resourceUrl } from './install';
export type { AddonInstall, Extra, InstallResult, InstallUrlProblem } from './install';
export { parseManifest, streamId, supportsResource } from './manifest';
export type { AddonCatalog, AddonExtra, AddonManifest, AddonResource, ManifestResult, StreamRequest } from './manifest';
export { isForbiddenHeader, MAX_STREAMS, parseStreams, streamVerdict, toPlayerSource } from './streams';
export type { AddonStream, AddonSubtitle, SkipReason, StreamIssue, StreamList, StreamTarget, StreamVerdict } from './streams';
export { ADDON_TIMEOUT_MS, CATALOG_PAGE, catalogRequest, createAddonClient, MAX_ANSWER_BYTES, MAX_MANIFEST_BYTES } from './client';
export type {
  AddonCard, AddonClient, AddonClientOptions, AddonError, AddonErrorReason, AddonManifestResult, AddonStreams, CatalogPage, InstalledAddon, TitleStreams,
} from './client';
