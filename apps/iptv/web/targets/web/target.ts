// BuildTarget of the web build: Web (browsers, https origin). A per-build constant (DESIGN §5.9), so liveFormats, canSetForbiddenHeaders
// and deviceClass are tree-shaken constants, not runtime sniffing.
import type { BuildTarget } from '@monktv/source-core';

export const target: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
