// BuildTarget of the webos build: LG webOS 5+ (best effort, packaged .ipk from file://). A per-build constant (DESIGN §5.9), so liveFormats, canSetForbiddenHeaders
// and deviceClass are tree-shaken constants, not runtime sniffing.
import type { BuildTarget } from '@tuo/source-core';

export const target: BuildTarget = { id: 'webos', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'tv' };
