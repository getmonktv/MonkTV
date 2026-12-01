// Preset for Samsung Tizen 2020+ (.wgt). Exactly { caps, engineOrder, engines }; engineOrder puts native HLS first (Q8).
// Shaka is not included until the user decides on DASH/DRM for TV (GIUDICI-02 question 1, option A):
// an app that needs it uses the subset path (caps from @monktv/player-core/caps/tizen + the adapter subpaths it wants).
// Features (pip, airplay, ...) and @monktv/player-subs-ass are never referenced on TV.
// Peers to install: hls.js, mpegts.js.
import { caps } from '@monktv/player-core/caps/tizen';
import { htmlVideoEngine } from '../engines/html-video';
import { hlsjsEngine } from '../engines/hlsjs';
import { mpegtsEngine } from '../engines/mpegts';

export { caps };
export const engineOrder = caps.engineOrder;
export const engines = [htmlVideoEngine, hlsjsEngine, mpegtsEngine];
