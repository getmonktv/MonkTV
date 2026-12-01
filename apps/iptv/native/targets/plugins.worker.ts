// Sync-side plugins of the native builds ('#app-plugins/worker'): they run on the JS thread.
import { jellyfinSource } from '@monktv/source-jellyfin';
import { m3uSource } from '@monktv/source-m3u';
import { xtreamSource } from '@monktv/source-xtream';
import { stalkerSource } from '@monktv/source-stalker';
import type { AppPluginsWorker, SourceDescriptor, SourcePlugin } from '@monktv/source-core';
import { target } from './target';

const roots: Readonly<Record<string, SourcePlugin>> = {
  m3u: m3uSource as SourcePlugin, xtream: xtreamSource as SourcePlugin, jellyfin: jellyfinSource as SourcePlugin,
  stalker: stalkerSource as SourcePlugin,
};
export const descriptors: readonly SourceDescriptor[] = [roots.m3u!, roots.xtream!, roots.stalker!, roots.jellyfin!];
export const inBuild: ReadonlySet<string> = new Set(Object.keys(roots));
export default {
  target,
  loadSource: (id) => (roots[id] ? Promise.resolve(roots[id]!)
    : Promise.reject(Object.assign(new Error(`source plugin ${id} is not in this build`), { code: 'plugin-not-in-build' }))),
} satisfies AppPluginsWorker;
