// UI-thread plugins shared by the web, tizen and webos builds (DESIGN §1.4, §5.2): source descriptors (m3u, xtream and
// the Stalker descriptor, which only explains that Stalker needs the Android/iOS app), the m3u and xtream PlayResolvers
// (lazy chunks), and the metadata entries (their ./descriptor subpaths: the clients load lazily through `load()`). No source root entry here.
// Only plugins DESIGN §1.4 gives to all three browser targets may be listed; a plugin for one target goes in that target's plugins.ui.ts.
import { jellyfinDescriptor } from '@tuo/source-jellyfin/descriptor';
import { m3uDescriptor } from '@tuo/source-m3u/descriptor';
import { xtreamDescriptor } from '@tuo/source-xtream/descriptor';
import { stalkerDescriptor } from '@tuo/source-stalker/descriptor';
import { cinemetaEntry } from '@tuo/meta-cinemeta/descriptor';
import { tmdbEntry } from '@tuo/meta-tmdb/descriptor';
import type { PlayResolver, SourceDescriptor } from '@tuo/source-core';
import type { AppPluginsUi } from '@tuo-app/iptv/src/contracts';

export const browserPlugins = {
  sources: [m3uDescriptor, xtreamDescriptor, stalkerDescriptor, jellyfinDescriptor] as readonly SourceDescriptor[],
  resolvers: {
    m3u: () => import('@tuo/source-m3u/resolver').then((m) => m.m3uResolver as PlayResolver),
    xtream: () => import('@tuo/source-xtream/resolver').then((m) => m.xtreamResolver as PlayResolver),
    jellyfin: () => import('@tuo/source-jellyfin/resolver').then((m) => m.jellyfinResolver as PlayResolver),
  },
  meta: [cinemetaEntry, tmdbEntry],
} satisfies Omit<AppPluginsUi, 'target'>;
