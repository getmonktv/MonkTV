// UI-thread plugin registry of the web build ('#app-plugins/ui', DESIGN §1.4, §5.2).
import type { AppPluginsUi } from '@monktv-app/iptv/src/contracts';
import { browserPlugins } from '../browser.ui';
import { target } from './target';

export default { target, ...browserPlugins } satisfies AppPluginsUi;
