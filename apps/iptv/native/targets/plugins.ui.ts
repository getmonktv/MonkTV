// UI-side plugins of the native builds ('#app-plugins/ui').
import { jellyfinDescriptor } from '@tuo/source-jellyfin/descriptor';
import { m3uDescriptor } from '@tuo/source-m3u/descriptor';
import { xtreamDescriptor } from '@tuo/source-xtream/descriptor';
import { stalkerDescriptor } from '@tuo/source-stalker/descriptor';
import { cinemetaEntry } from '@tuo/meta-cinemeta/descriptor';
import { mdblistEntry } from '@tuo/meta-mdblist/descriptor';
import { tmdbEntry } from '@tuo/meta-tmdb/descriptor';
import type { PlayResolver, SourceDescriptor } from '@tuo/source-core';
import type { AppPluginsUi } from '@tuo-app/iptv/src/contracts';
import { target } from './target';

export default {
  target,
  sources: [m3uDescriptor, xtreamDescriptor, stalkerDescriptor, jellyfinDescriptor] as readonly SourceDescriptor[],
  resolvers: {
    m3u: () => import('@tuo/source-m3u/resolver').then((m) => m.m3uResolver as PlayResolver),
    xtream: () => import('@tuo/source-xtream/resolver').then((m) => m.xtreamResolver as PlayResolver),
    stalker: () => import('@tuo/source-stalker/resolver').then((m) => m.stalkerResolver as PlayResolver),
    jellyfin: () => import('@tuo/source-jellyfin/resolver').then((m) => m.jellyfinResolver as PlayResolver),
  },
  meta: [cinemetaEntry, tmdbEntry],
  lists: [mdblistEntry], // not in the browser builds: its answers allow no other origin
} satisfies AppPluginsUi;
