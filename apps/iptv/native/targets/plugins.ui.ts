// UI-side plugins of the native builds ('#app-plugins/ui').
import { jellyfinDescriptor } from '@monktv/source-jellyfin/descriptor';
import { m3uDescriptor } from '@monktv/source-m3u/descriptor';
import { xtreamDescriptor } from '@monktv/source-xtream/descriptor';
import { stalkerDescriptor } from '@monktv/source-stalker/descriptor';
import { cinemetaEntry } from '@monktv/meta-cinemeta/descriptor';
import { mdblistEntry } from '@monktv/meta-mdblist/descriptor';
import { tmdbEntry } from '@monktv/meta-tmdb/descriptor';
import type { PlayResolver, SourceDescriptor } from '@monktv/source-core';
import type { AppPluginsUi } from '@monktv-app/iptv/src/contracts';
import { target } from './target';

export default {
  target,
  sources: [m3uDescriptor, xtreamDescriptor, stalkerDescriptor, jellyfinDescriptor] as readonly SourceDescriptor[],
  resolvers: {
    m3u: () => import('@monktv/source-m3u/resolver').then((m) => m.m3uResolver as PlayResolver),
    xtream: () => import('@monktv/source-xtream/resolver').then((m) => m.xtreamResolver as PlayResolver),
    stalker: () => import('@monktv/source-stalker/resolver').then((m) => m.stalkerResolver as PlayResolver),
    jellyfin: () => import('@monktv/source-jellyfin/resolver').then((m) => m.jellyfinResolver as PlayResolver),
  },
  meta: [cinemetaEntry, tmdbEntry],
  lists: [mdblistEntry], // not in the web build: its answers allow no other origin
} satisfies AppPluginsUi;
