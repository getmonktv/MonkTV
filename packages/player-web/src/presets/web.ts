// Preset for the open web (evergreen browsers, Safari 17.1+, iOS 15-17.0 best effort, Electron).
// Exactly { caps, engineOrder, engines }. Adapters are static (small); each library stays a lazy import() inside its adapter.
// Peers to install: hls.js, shaka-player, mpegts.js.
import { caps } from '@monktv/player-core/caps/web';
import { htmlVideoEngine } from '../engines/html-video';
import { hlsjsEngine } from '../engines/hlsjs';
import { shakaEngine } from '../engines/shaka';
import { mpegtsEngine } from '../engines/mpegts';

export { caps };
export const engineOrder = caps.engineOrder;
export const engines = [htmlVideoEngine, hlsjsEngine, shakaEngine, mpegtsEngine];
