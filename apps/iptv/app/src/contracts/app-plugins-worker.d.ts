// Types of '#app-plugins/worker' (package.json "imports"). The worker build aliases the specifier to
// targets/<target>/plugins.worker.ts, whose default export ends in `satisfies AppPluginsWorker` (DESIGN §5.2, §5.9).
import type { AppPluginsWorker } from './index';

declare const plugins: AppPluginsWorker;
export default plugins;
