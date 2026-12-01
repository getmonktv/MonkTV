// Worker-side plugin registry of the webos build ('#app-plugins/worker').
import type { AppPluginsWorker } from '@monktv/source-core';
import { loadSource } from '../browser.worker';
import { target } from './target';

export { descriptors, inBuild } from '../browser.worker';
export default { target, loadSource } satisfies AppPluginsWorker;
