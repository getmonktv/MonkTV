// Fixture (Q9 scenario): an app that plays only what <video> plays. Subset path: caps + one adapter, no preset.
import { createPlayer } from '@monktv/player-web';
import { caps } from '@monktv/player-core/caps/web';
import { htmlVideoEngine } from '@monktv/player-web/engines/html-video';

const player = createPlayer({ caps, engines: [htmlVideoEngine], muted: true });
player.attach(document.getElementById('v') as HTMLVideoElement);
const src = new URLSearchParams(location.search).get('src');
if (src) void player.load({ url: src }).catch((e: unknown) => console.error(e));
(window as unknown as { player: unknown }).player = player;
