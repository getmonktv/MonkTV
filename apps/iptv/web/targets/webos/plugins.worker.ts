// Worker-side plugin registry of the webos build ('#app-plugins/worker', DESIGN §1.4, §5.2): the m3u and xtream root
// entries (sync clients). The Stalker root entry is native-only; its descriptor is listed so detection can answer
// "needs the Android/iOS app" without an Xtream request (§3 step 4).
import { m3uSource } from '@tuo/source-m3u';
import { xtreamSource } from '@tuo/source-xtream';
import { stalkerDescriptor } from '@tuo/source-stalker/descriptor';
import type { AppPluginsWorker, SourceDescriptor, SourcePlugin } from '@tuo/source-core';
import { target } from './target';

const roots: Readonly<Record<string, SourcePlugin>> = { m3u: m3uSource as SourcePlugin, xtream: xtreamSource as SourcePlugin };

/** Every descriptor of the build, including ones whose root entry is not in it. */
export const descriptors: readonly SourceDescriptor[] = [roots.m3u!, roots.xtream!, stalkerDescriptor as SourceDescriptor];
/** Root entries this build contains (detectInput `inBuild`). */
export const inBuild: ReadonlySet<string> = new Set(Object.keys(roots));

export default {
  target,
  loadSource(id: string): Promise<SourcePlugin> {
    const p = roots[id];
    return p ? Promise.resolve(p) : Promise.reject(Object.assign(new Error(`source plugin ${id} is not in this build`), { code: 'plugin-not-in-build' }));
  },
} satisfies AppPluginsWorker;
