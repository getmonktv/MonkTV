// BuildTarget of the webos build: LG webOS 5+ (best effort, packaged .ipk from file://). A per-build constant (DESIGN §5.9), so liveFormats, canSetForbiddenHeaders
// are tree-shaken constants, not runtime sniffing. deviceClass (tv / tv-low) is read once at start from the platform version
// API (§5.9); inside the data worker it starts as tv-low and the UI thread sends its answer with `init`.
import type { BuildTarget } from '@monktv/source-core';
import { webosDeviceClass } from '@monktv-app/iptv/src/platform/deviceClass';

export const target: BuildTarget = { id: 'webos', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: webosDeviceClass() };
