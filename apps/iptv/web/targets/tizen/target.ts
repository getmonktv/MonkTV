// BuildTarget of the tizen build: Samsung Tizen 2020+ (best effort, packaged .wgt from file://). A per-build constant (DESIGN §5.9), so liveFormats, canSetForbiddenHeaders
// and deviceClass are tree-shaken constants, not runtime sniffing.
import type { BuildTarget } from '@tuo/source-core';

export const target: BuildTarget = { id: 'tizen', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'tv' };
