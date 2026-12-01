// The build's player: @monktv/player-web with the target preset ('#monktv-preset' → @monktv/player-web/presets/<target>).
// Both are dynamic imports, so the engines and the preset are a lazy chunk, loaded on the first play (§6 budget).
// maxReconnects 0: live recovery after a drop belongs to the PlaybackController (§5.11, ARVIO #866 point 1), which
// releases the stream lease before every reconnect, keeps one budget per channel and asks the panel when the account may
// be full. The player still does its one-hop engine fallback (native HLS → hls.js), always after tearing down.
import type { PlayerLike } from './controller';

export async function createAppPlayer(o: { muted: boolean }): Promise<PlayerLike> {
  const [web, preset] = await Promise.all([import('@monktv/player-web'), import('#monktv-preset')]);
  return web.createPlayer({ caps: preset.caps, engineOrder: preset.engineOrder, engines: preset.engines, muted: o.muted, autoplay: true, maxReconnects: 0 });
}
