// UI-thread plugin registry of the tizen build ('#app-plugins/ui', DESIGN §1.4, §5.2): source descriptors (m3u, xtream and
// the Stalker descriptor, which only explains that Stalker needs the Android/iOS app), the m3u and xtream PlayResolvers
// (lazy chunks), and the metadata entries (their clients load lazily through `load()`). No source root entry here.
import { m3uDescriptor } from '@tuo/source-m3u/descriptor';
import { xtreamDescriptor } from '@tuo/source-xtream/descriptor';
import { stalkerDescriptor } from '@tuo/source-stalker/descriptor';
import { cinemetaEntry } from '@tuo/meta-cinemeta';
import { tmdbEntry } from '@tuo/meta-tmdb';
import type { PlayResolver, SourceDescriptor } from '@tuo/source-core';
import type { AppPluginsUi } from '@tuo-app/iptv/src/contracts';
import { target } from './target';

export default {
  target,
  sources: [m3uDescriptor, xtreamDescriptor, stalkerDescriptor] as readonly SourceDescriptor[],
  resolvers: {
    m3u: () => import('@tuo/source-m3u/resolver').then((m) => m.m3uResolver as PlayResolver),
    xtream: () => import('@tuo/source-xtream/resolver').then((m) => m.xtreamResolver as PlayResolver),
  },
  meta: [cinemetaEntry, tmdbEntry],
} satisfies AppPluginsUi;
