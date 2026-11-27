import type { Capabilities, CapsTable, PlatformId, RuntimeProbe } from './types';

/**
 * Builds Capabilities from a caps table and a runtime probe. Runtime answers always win over static cells:
 * evaluate() consults runtime.answers first and the static table only for what was not probed.
 * A table for a packaged target (tizen, webos) pins the platform; the web table is keyed by the probed browser.
 */
export function capabilitiesFromTable(table: CapsTable | undefined, runtime: RuntimeProbe): Capabilities {
  const platform: PlatformId = table && table.id !== 'web' ? table.id : runtime.platform;
  return {
    platform,
    static: table?.table[platform] ?? {},
    runtime: { ...runtime, platform },
    ...(table ? { engineOrder: table.engineOrder, mixedContent: table.origin.mixedContent } : {}),
  };
}
