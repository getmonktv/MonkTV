// Fixture: the webos packaged target imports only its preset (P5). CI inspects what the bundle contains.
import { createPlayer } from '@monktv/player-web';
import * as preset from '@monktv/player-web/presets/webos';

const player = createPlayer({ caps: preset.caps, engineOrder: preset.engineOrder, engines: preset.engines, muted: true });
player.attach(document.getElementById('v') as HTMLVideoElement);
const src = new URLSearchParams(location.search).get('src');
if (src) void player.load({ url: src }).catch((e: unknown) => console.error(e));
(window as unknown as { player: unknown }).player = player;
