// tv vs tv-low on the packaged TV builds (DESIGN §4.5, §5.9): `tv-low` = Tizen ≤ 2021 or webOS ≤ 6. Read once at start from
// the platform version API and kept in the build's BuildTarget; it only selects ingest limits, image sizes and the norigin
// key throttle. When the version cannot be read (no platform API, e.g. inside the data worker, or webOS without the
// webOSTV.js library) the answer is `tv-low`, the safe side for memory and decode budgets.
import type { DeviceClass } from '@monktv/source-core';

interface TizenLike { systeminfo?: { getCapability?(key: string): unknown } }

/** Tizen platform version via `tizen.systeminfo.getCapability('…/platform.version')`: 2022 sets ship Tizen 6.5. */
export function tizenDeviceClass(g: { tizen?: TizenLike } = globalThis as never): DeviceClass {
  try {
    const get = g.tizen && g.tizen.systeminfo && g.tizen.systeminfo.getCapability;
    const v = get ? parseFloat(String(get.call(g.tizen!.systeminfo, 'http://tizen.org/feature/platform.version'))) : NaN;
    return v >= 6.5 ? 'tv' : 'tv-low';
  } catch (_e) {
    return 'tv-low';
  }
}

/**
 * webOS: the documented version API is `webOS.deviceInfo()` from LG's webOSTV.js, which this build does not ship, so the
 * class stays `tv-low` until the device gate verifies a version source (§7.5).
 */
export function webosDeviceClass(): DeviceClass {
  return 'tv-low';
}
