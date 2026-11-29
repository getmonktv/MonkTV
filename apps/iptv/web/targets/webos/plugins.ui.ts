// UI-thread plugin registry of the webos build ('#app-plugins/ui', DESIGN §1.4, §5.2).
import type { AppPluginsUi } from '@tuo-app/iptv/src/contracts';
import { browserPlugins } from '../browser.ui';
import { target } from './target';

export default { target, ...browserPlugins } satisfies AppPluginsUi;
