// Locking again stops what is playing when it is hidden (or when its source's rows are not loaded on this thread, so that
// cannot be told): otherwise it would stay on screen, and Retry, a reconnect or coming back to the app could open it again.
import type { DataClient, ItemRef, PlaybackController } from '../contracts';
import { isBlocked, isUnlocked, useAccess } from './access';
import { itemKeyOf } from './item-key';

export function stopHiddenOnLock(data: Pick<DataClient, 'user' | 'section'> & { indexOf(ref: ItemRef): Promise<number> },
  playback: Pick<PlaybackController, 'state' | 'stop'>, stopped: () => void): () => void {
  const playing = (): ItemRef | undefined => { const p = playback.state(); return p.ref ?? p.row?.ref; };
  return useAccess.subscribe((a, prev) => {
    const ref = playing();
    if (a.unlocked || !prev.unlocked || !ref) return;
    const key = itemKeyOf(ref);
    void data.indexOf(ref).catch(() => -1).then((i) => {
      const now = playing();
      if (isUnlocked() || !now || itemKeyOf(now) !== key) return;
      if (i >= 0 && data.section(ref.source, ref.kind) && !isBlocked(data, ref.source, ref.kind, i)) return;
      void playback.stop({ keepPress: true });
      stopped();
    });
  });
}
