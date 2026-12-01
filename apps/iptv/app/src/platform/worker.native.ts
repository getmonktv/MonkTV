// Native data host: there is no Worker on Hermes, so the host runs on the JS thread behind the same port. The sync
// clients are loaded with the first call (inline requires), not with the first screen.
import type { MediaKind, SourceId } from '@monktv/source-core';
import type { SectionImpl } from '@monktv/catalog-store';
import type { PortLike } from '../data/rpc';

export function spawnDataWorker(): PortLike & { terminate(): void } {
  throw Object.assign(new Error('Worker is not available'), { name: 'NoWorker' });
}

export async function startInThreadHost(): Promise<PortLike> {
  return (await import('../data/host.native')).startNativeHost();
}

/** The host is on this thread: reading its storage a second time would gain nothing. */
export function idbHotReader(): ((source: SourceId, kind: MediaKind) => Promise<SectionImpl | undefined>) | undefined { return undefined; }
