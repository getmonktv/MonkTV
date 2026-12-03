// Metro picks clip.ios.ts or clip.android.ts; TypeScript sees this declaration of what both export.
import type { ReactElement } from 'react';
import type { DriverEvent } from '../trailer';

/** A trailer's stream in the device's own player. */
export interface Clip {
  play(): void;
  mute(on: boolean): void;
  /** Removes the view and ends the player's requests; resolves once they are gone. Never rejects. */
  close(): Promise<void>;
}
/** Creates the player, cued and paused; `show` puts its view in the trailer's box (null: none). Its errors are -1. */
export type MakeClip = (
  src: { url: string; hls: boolean },
  muted: boolean,
  on: (e: DriverEvent) => void,
  show: (view: ReactElement | null) => void,
) => Clip;
export declare const clip: MakeClip;
