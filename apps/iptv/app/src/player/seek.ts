// Where a film is going. Until a seek lands, the native players still report the old time, so a press that started from it
// would lose the ones before. As ARVIO and Jellyfin do, each press adds to the target; here each seeks at once.
// The target is forgotten once the film gets near it. For a seek that lands beside it: after SEEK_CHAIN_MS without a press
// once a seek has landed, at the latest after SEEK_LOST_MS.
import { SEEK_CHAIN_MS, SEEK_LOST_MS, SEEK_NEAR_S } from './limits';

export interface SeekTarget {
  /** Where the next press starts: the target, or `currentTime` when the film is not on its way. */
  from(currentTime: number): number;
  /** A seek to `to` starts now. */
  go(to: number): void;
  /** The film is at `at`; `landed`: the player said that a seek has landed. */
  at(at: number, landed?: boolean): void;
  forget(): void;
}

export function createSeekTarget(now: () => number = () => Date.now()): SeekTarget {
  let aim: { to: number; since: number; landed?: boolean } | undefined;
  return {
    from: (currentTime) => (aim && now() - aim.since <= (aim.landed ? SEEK_CHAIN_MS : SEEK_LOST_MS) ? aim.to : currentTime),
    go(to) { aim = { to, since: now() }; },
    at(at, landed) {
      if (aim && landed) aim.landed = true;
      if (aim && Math.abs(at - aim.to) <= SEEK_NEAR_S) aim = undefined;
    },
    forget() { aim = undefined; },
  };
}
