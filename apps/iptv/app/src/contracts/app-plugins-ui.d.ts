// Types of '#app-plugins/ui' (package.json "imports"). Each target's bundler aliases the specifier to
// targets/<target>/plugins.ui.ts, whose default export ends in `satisfies AppPluginsUi`.
import type { AppPluginsUi } from './index';

declare const plugins: AppPluginsUi;
export default plugins;
