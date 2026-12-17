// A source's sync, off the page (docs/architecture.md › Sync worker): the whole worker. Bundled on its own with the
// platform a worker can have (vite.config.ts workerPlatform), so it carries no window, React or player. A call, not a
// bare import: packages are side-effect free.
import { serveSync, type SyncWorker } from '@monktv/sources/thread';

serveSync(self as unknown as SyncWorker);
