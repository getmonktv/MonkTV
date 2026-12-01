// Worker-side plugins shared by the web, tizen and webos builds (DESIGN §1.4, §5.2): the m3u and xtream root entries
// (sync clients). The Stalker root entry is native-only; its descriptor is listed so detection can answer
// "needs the Android/iOS app" without an Xtream request (§3 step 4).
// Only plugins DESIGN §1.4 gives to all three browser targets may be listed; a plugin for one target goes in that target's plugins.worker.ts.
import { jellyfinSource } from '@monktv/source-jellyfin';
import { m3uSource } from '@monktv/source-m3u';
import { xtreamSource } from '@monktv/source-xtream';
import { stalkerDescriptor } from '@monktv/source-stalker/descriptor';
import type { SourceDescriptor, SourcePlugin } from '@monktv/source-core';

const roots: Readonly<Record<string, SourcePlugin>> = {
  m3u: m3uSource as SourcePlugin, xtream: xtreamSource as SourcePlugin, jellyfin: jellyfinSource as SourcePlugin,
};

/** Every descriptor of the build, including ones whose root entry is not in it. */
export const descriptors: readonly SourceDescriptor[] = [roots.m3u!, roots.xtream!, stalkerDescriptor as SourceDescriptor, roots.jellyfin!];
/** Root entries this build contains (detectInput `inBuild`). */
export const inBuild: ReadonlySet<string> = new Set(Object.keys(roots));

export function loadSource(id: string): Promise<SourcePlugin> {
  const p = roots[id];
  return p ? Promise.resolve(p) : Promise.reject(Object.assign(new Error(`source plugin ${id} is not in this build`), { code: 'plugin-not-in-build' }));
}
