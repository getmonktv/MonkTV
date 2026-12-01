// UI-thread plugin registry of the tizen build ('#app-plugins/ui', DESIGN §1.4, §5.2).
import { mdblistEntry } from '@monktv/meta-mdblist/descriptor';
import type { AppPluginsUi } from '@monktv-app/iptv/src/contracts';
import { browserPlugins } from '../browser.ui';
import { target } from './target';

// Not in the web build: a browser may not read its answers. Whether an installed TV app may is not known for every
// model: if not, one request fails and the TMDB lists are used.
export default { target, ...browserPlugins, lists: [mdblistEntry] } satisfies AppPluginsUi;
