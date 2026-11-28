// The build's player: @tuo/player-web with the target preset ('#tuo-preset' → @tuo/player-web/presets/<target>).
// Both are dynamic imports, so the engines and the preset are a lazy chunk, loaded on the first play (§6 budget).
import type { PlayerLike } from './controller';

export async function createWebPlayer(o: { muted: boolean }): Promise<PlayerLike> {
  const [web, preset] = await Promise.all([import('@tuo/player-web'), import('#tuo-preset')]);
  return web.createPlayer({ caps: preset.caps, engineOrder: preset.engineOrder, engines: preset.engines, muted: o.muted, autoplay: true });
}
