// How long playback waits and how often it tries again. None of them is a wait between two streams: a new stream opens as
// soon as the old one is really closed (docs/architecture.md, "One stream").

/** A CH± within this long of the previous press is part of a burst (it waits for the key to rest). */
export const ZAP_WINDOW_MS = 1500;
/** A CH± within this long of the last tune that opened a stream is part of the same burst too, so a run of presses with a
 *  pause in it (A-real-after R1: three slow zaps, then three fast ones 3.5 s later) still costs one open per burst. */
export const ZAP_BURST_WINDOW_MS = 4000;
/** A burst tunes once the key rested this long (OwnTV ZapTuneDelay). */
export const ZAP_DELAY_MS = 500;
export const STREAM_LIMIT_RETRY_MS = 4000;
export const PROGRESS_EVERY_MS = 10_000;
/** How long an open waits for the account check. The only limit of 2.5 s: the worker's request goes on, and a later
 *  check that starts meanwhile shares it. */
export const ADMIT_CAP_MS = 2500;
/** With no stream of ours on the account for this long, the panel's count says who else is watching (ARVIO). */
export const COLD_START_MS = 30_000;
/** A full account is asked again this often, for this long (ARVIO). */
export const FULL_POLL_MS = 2000;
export const FULL_WAIT_MS = 6000;
/** Live recovery budget: 3 reconnects per channel in 5 minutes, after 2 s, 5 s and 10 s (ARVIO #867). */
export const RECONNECT_DELAYS_MS: readonly number[] = [2000, 5000, 10_000];
export const RECONNECT_WINDOW_MS = 300_000;
/** Network gone: wait this long for it to come back, then reconnect without the eviction check (ARVIO #866). */
export const OFFLINE_WAIT_MS = 30_000;
/** Reset/EOF on a healthy network (looks like an eviction): ask the panel every 3 s for up to 15 s for a free slot. */
export const EVICTION_POLL_MS = 3000;
export const EVICTION_WAIT_MS = 15_000;
export const ALTERNATE_CODES = /^(UNSUPPORTED_|MANIFEST_PARSE|NETWORK_GONE)/;
/** A live stream that already played and fails with one of these has dropped (the same URL worked a moment ago, so a
 *  status-0 failure reported as NETWORK_CORS is a connection failure, not CORS). */
export const DROP_CODES = /^(NETWORK_UNREACHABLE|NETWORK_TIMEOUT|NETWORK_OFFLINE|NETWORK_CORS|STALL_TIMEOUT|STARTUP_TIMEOUT|MANIFEST_PARSE)$/;

/** A seek has arrived this near its target. The bar in Player uses these two limits as well. */
export const SEEK_NEAR_S = 3;
/** Forget a seek that never got near its target after this long. */
export const SEEK_LOST_MS = 15_000;
/** Presses this close together are one jump (ARVIO uses 2.2 s as well). */
export const SEEK_CHAIN_MS = 2_200;
