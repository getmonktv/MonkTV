# @tuo/player (phase 1: core + web)

Packages:

- `@tuo/player-core`: types, `classifySource`, `detectSignature`, `selectEngine`, `evaluate` (canPlay), the error table, redaction, the static web capability table (`@tuo/player-core/caps/web`). No runtime dependencies. Nothing reads browser globals at import time.
- `@tuo/player-web`: `createPlayer` for one `<video>` element, `probeCapabilities`, `sniff`, and one subpath per engine adapter.

## Scope

The package is a player. It plays one source at a time and reports typed errors. It does not pick another source.

- **Same-source recovery (in the player):** `source.refresh()` once on 401/403/404/410, a live reconnect with backoff 1 s / 2 s / 4 s up to `maxReconnects`, and an optional one-hop engine fallback (`engineFallback`).
- **Cross-source recovery (in the app or a sources plugin):** when `error.recovery` is `other-source`, the app chooses the next stream and calls `load(next, { keepSelection: true })`.

IPTV, addon, debrid and subtitle providers are plugins (`PlayerPlugin`, `apiVersion: 1`). The player gives them `source.refresh`, `source.meta` (open for declaration merging), `hints` and `requestFilter`.

## Engine registration

Only the engines you register can be chosen. Each library is loaded with a dynamic `import()` inside `create()`, so it is fetched on first use.

```ts
import { createPlayer } from '@tuo/player-web';
import { htmlVideoEngine } from '@tuo/player-web/engines/html-video';
import { hlsjsEngine } from '@tuo/player-web/engines/hlsjs';       // or engines/hlsjs-light
import { shakaEngine } from '@tuo/player-web/engines/shaka';       // or engines/shaka-dash (DASH only)
import { mpegtsEngine } from '@tuo/player-web/engines/mpegts';

const player = createPlayer({ engines: [htmlVideoEngine, hlsjsEngine, shakaEngine, mpegtsEngine] });
player.attach(document.querySelector('video')!);
await player.load({ url, hints: { filename: 'movie.mkv' } });
```

Optional peers, pinned in dev: `hls.js@1.7.4`, `shaka-player@5.3.6`, `mpegts.js@1.8.2`.

Default web order: DRM → Shaka. HLS → hls.js, except WebKit with native HLS and ManagedMediaSource → `<video>`, then hls.js. Headers or `requestFilter` → hls.js. DASH → Shaka. Live TS/FLV and TS/M2TS/FLV files → mpegts.js. Other files → `<video>`.

## requestFilter support

| Engine | `headers` | `requestFilter` |
|---|---|---|
| `<video src>` | no (`NETWORK_HEADERS_UNSUPPORTED`) | no |
| hls.js | yes (`xhrSetup`) | yes, async, per request. Type is inferred from the URL (manifest = playlists, segment otherwise), as `xhrSetup(xhr, url)` documents. License requests use `licenseXhrSetup` |
| Shaka | yes (`registerRequestFilter`) | yes, async, per request. MANIFEST/PLAYLIST/SEGMENT/LICENSE/KEY/TIMING |
| mpegts.js | yes (`config.headers`) | **once only**: called with `type: 'media'` before `createPlayer`, and the result becomes static headers and URL. canPlay lists this under `degraded` |

`userAgent` is never possible in a browser. canPlay answers `no` (`NETWORK_HEADERS_UNSUPPORTED`).

## Errors

Every `PlayerError` has `code` (an open set, check it with `isKnownCode`), `category`, `recovery`, `phase` (`preflight` | `startup` | `playback`), `confidence`, `everPlayed`, `position`, `sourceId`, and `retryAfterMs` where it applies.

| Category | Codes | Recovery |
|---|---|---|
| container / codec / protocol | UNSUPPORTED_*, NETWORK_HEADERS_UNSUPPORTED | `other-engine` if another candidate exists, else `other-source` |
| network-blocked | NETWORK_CORS (likely), NETWORK_MIXED_CONTENT (certain) | `other-source` |
| auth | NETWORK_UNAUTHORIZED, NETWORK_FORBIDDEN | `refresh-source` (the player calls it once), then `other-source` |
| source-gone | NETWORK_GONE (404/410) | `refresh-source`, then `other-source` |
| rate-limit | NETWORK_RATE_LIMITED | `retry-same` + `retryAfterMs` (needs `Access-Control-Expose-Headers: Retry-After` cross-origin) |
| timeout | NETWORK_TIMEOUT, STARTUP_TIMEOUT, STALL_TIMEOUT | `retry-same` for live playback, otherwise `other-source` |
| network | NETWORK_UNREACHABLE, NETWORK_OFFLINE, NETWORK_HTTP_STATUS 5xx | `retry-same` |
| not-media | SOURCE_NOT_MEDIA | `other-source` |
| drm | DRM_* | `none`, except DRM_LICENSE_REQUEST_FAILED → `retry-same` |
| manifest / media / resource / aborted / unknown | MANIFEST_PARSE / MEDIA_CORRUPT / DECODER_INIT_FAILED, RESOURCE_CONSTRAINED / ABORTED / UNKNOWN (likely) | other-source / other-engine / retry-same / none / other-source |

A status-0 response is reported as `NETWORK_CORS` with `confidence: 'likely'` on a cross-origin URL. The browser hides the real cause.

## Privacy

There is no telemetry. The package sends nothing anywhere. Headers, license headers and query parameters matching `token|key|sig|signature|auth|session|password|pass|user` are masked in every event, error and log payload.

## Remote keys

The app owns key handling (D-pad, media keys, TV remotes). The player exposes methods only.

## WebKit is not Safari

The Playwright project `webkit-engine-not-safari` runs WebKit's open-source build. It does not have Safari's codecs, FairPlay, or the AVFoundation HLS stack. Safari results must come from real Safari or devices. In this build `webkitAudioDecodedByteCount` stays 0, so the audio check is informational there.

## Pending user decisions (defaults in use)

1. Build baseline: ES2020 (TV runtimes may require lower).
2. Shaka text-track offset: not supported in phase 1 (warning). `<track>` sidecars shift.
3. ClearKey DASH fixture: not generated (needs a packager, e.g. Shaka Packager; ffmpeg's dash muxer does not write CENC).
4. Budget overruns (see below): accept, or split `VideoInstanceBase` into a shared chunk counted once.

## Commands

```
pnpm install && pnpm build
pnpm test                  # vitest unit + expect-type
pnpm test:node-import      # every entry point in plain Node
pnpm check:publish         # publint + attw
pnpm size                  # size-limit
bash fixtures/gen.sh       # streams into ../../test-streams
pnpm demo:build && pnpm e2e
```
