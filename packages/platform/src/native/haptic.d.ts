// Metro picks haptic.ios.ts or haptic.android.ts, and only in phone and tablet builds (index.ts); TypeScript sees this.
import type { Haptic } from '../types';
export declare function haptic(kind: Haptic): void;
